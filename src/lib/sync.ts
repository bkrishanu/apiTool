"use client";

/**
 * Workspace sync for personal accounts.
 *
 * The browser keeps a per-user copy in IndexedDB (fast, works offline). After each change the
 * workspace is uploaded (debounced) with the revision it was based on; the server rejects the save
 * with 409 if another device saved in between, and the user chooses which copy to keep.
 */
import { hardNavigate } from "./navigate";
import { get as idbGet } from "idb-keyval";
import { useSession, type SyncConflict } from "@/store/session";
import { useWorkspace, type WorkspaceState } from "@/store/workspace";

const PUSH_DELAY_MS = 1500;
const RETRY_MS = 15_000;
const POLL_MS = 60_000;
/** History is useful but heavy: only the most recent entries travel with the workspace. */
const SYNCED_HISTORY = 50;

type Payload = Record<string, unknown>;
interface Meta {
  revision: number;
  dirty: boolean;
}

const SYNCED_KEYS = [
  "collections",
  "environments",
  "activeEnvironmentId",
  "globals",
  "tabs",
  "activeTabId",
  "history",
  "tokens",
  "tokenTimers",
  "settings",
  "counters",
  "seeded",
  // not synced: `expanded` and `sidebarView` are per-device layout
] as const satisfies readonly (keyof WorkspaceState)[];

export function workspacePayload(s: WorkspaceState): Payload {
  const out: Payload = {};
  for (const k of SYNCED_KEYS) out[k] = s[k];
  out.history = s.history.slice(0, SYNCED_HISTORY);
  return out;
}

export function hasLocalWork(s: Pick<WorkspaceState, "collections" | "environments" | "seeded" | "history">): boolean {
  return s.seeded || s.collections.length > 0 || s.environments.length > 0 || s.history.length > 0;
}

/**
 * What to do when the app opens, given the server's revision and this device's sync record.
 *  - "push":     the server has nothing newer — upload local changes (if any)
 *  - "pull":     take the server copy (this device has no unsaved changes)
 *  - "conflict": both sides changed since this device last synced
 *  - "noop":     already in sync
 */
export function decideInitialSync(meta: Meta | null, server: { revision: number }, localHasWork: boolean): "push" | "pull" | "conflict" | "noop" {
  if (server.revision === 0) return localHasWork ? "push" : "noop";
  if (!meta) return localHasWork ? "conflict" : "pull";
  if (meta.revision === server.revision) return meta.dirty ? "push" : "noop";
  if (meta.revision > server.revision) return "push"; // server was reset; ours is newer
  return meta.dirty ? "conflict" : "pull";
}

/* ---------------- engine ---------------- */

let uid: string | null = null;
let meta: Meta = { revision: 0, dirty: false };
let timer: ReturnType<typeof setTimeout> | undefined;
let pushing = false;
let changesDuringPush = false;
let applying = false;
let unsubscribe: (() => void) | undefined;
let pollTimer: ReturnType<typeof setInterval> | undefined;

const metaKey = () => `ferry-sync:${uid}`;
function loadMeta(): Meta | null {
  try {
    const raw = localStorage.getItem(metaKey());
    return raw ? (JSON.parse(raw) as Meta) : null;
  } catch {
    return null;
  }
}
function saveMeta() {
  try {
    localStorage.setItem(metaKey(), JSON.stringify(meta));
  } catch {
    /* storage unavailable: sync still works for this session */
  }
}

const status = (syncStatus: ReturnType<typeof useSession.getState>["syncStatus"], syncError: string | null = null) =>
  useSession.getState().set({ syncStatus, syncError });

function apply(data: Payload) {
  applying = true;
  try {
    useWorkspace.setState(data as Partial<WorkspaceState>);
  } finally {
    applying = false;
  }
}

async function getServer(): Promise<{ revision: number; updatedAt: string | null; data: Payload | null }> {
  const res = await fetch("/api/workspace", { cache: "no-store" });
  if (res.status === 401) throw new SessionExpired();
  if (!res.ok) throw new Error(`HTTP ${res.status}`);
  return (await res.json()) as { revision: number; updatedAt: string | null; data: Payload | null };
}

class SessionExpired extends Error {}

function onSessionExpired() {
  stopSync();
  hardNavigate(`/login?next=${encodeURIComponent(location.pathname)}&expired=1`);
}

function schedulePush(delay = PUSH_DELAY_MS) {
  if (timer) clearTimeout(timer);
  timer = setTimeout(() => void push(), delay);
}

/** Upload local changes. `force` overwrites the server copy at `baseOverride` (conflict resolution). */
async function push(baseOverride?: number): Promise<void> {
  if (!uid) return;
  if (pushing) {
    changesDuringPush = true;
    return;
  }
  if (!meta.dirty && baseOverride === undefined) return;
  if (useSession.getState().conflict) return;
  pushing = true;
  changesDuringPush = false;
  status("saving");
  try {
    const res = await fetch("/api/workspace", {
      method: "PUT",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ baseRevision: baseOverride ?? meta.revision, data: workspacePayload(useWorkspace.getState()) }),
    });
    if (res.status === 401) return onSessionExpired();
    if (res.status === 409) {
      const c = (await res.json()) as SyncConflict;
      useSession.getState().set({ conflict: c, syncStatus: "conflict", syncError: null });
      return;
    }
    if (!res.ok) {
      const body = (await res.json().catch(() => ({}))) as { error?: string };
      status("error", body.error ?? `Save failed (HTTP ${res.status}).`);
      schedulePush(RETRY_MS);
      return;
    }
    const saved = (await res.json()) as { revision: number };
    meta = { revision: saved.revision, dirty: changesDuringPush };
    saveMeta();
    useSession.getState().set({ lastSavedAt: Date.now() });
    status(meta.dirty ? "pending" : "saved");
  } catch {
    status("offline", "You're offline — changes are kept on this device and saved when you're back online.");
    schedulePush(RETRY_MS);
  } finally {
    pushing = false;
    if (changesDuringPush && !useSession.getState().conflict) schedulePush();
  }
}

/** Check for changes made on another device (on focus and every minute). */
async function pull() {
  if (!uid || pushing || useSession.getState().conflict) return;
  try {
    const server = await getServer();
    if (server.revision <= meta.revision) return;
    if (meta.dirty) {
      useSession.getState().set({ conflict: { revision: server.revision, updatedAt: server.updatedAt, data: server.data ?? {} }, syncStatus: "conflict" });
      return;
    }
    apply(server.data ?? {});
    meta = { revision: server.revision, dirty: false };
    saveMeta();
    status("saved");
  } catch (e) {
    if (e instanceof SessionExpired) onSessionExpired();
  }
}

const onVisible = () => {
  if (document.visibilityState === "visible") void pull();
};
const onOnline = () => {
  if (meta.dirty) void push();
  else void pull();
};

/** Resolve a conflict: keep this device's copy (overwrite the server) or take the server's. */
export async function resolveConflict(choice: "local" | "server") {
  const c = useSession.getState().conflict;
  if (!c) return;
  useSession.getState().set({ conflict: null });
  if (choice === "server") {
    apply(c.data);
    meta = { revision: c.revision, dirty: false };
    saveMeta();
    status("saved");
  } else {
    meta = { revision: c.revision, dirty: true };
    saveMeta();
    await push(c.revision);
  }
}

/** Read the workspace kept by this browser before accounts were enabled (or before sign-in). */
export async function readLegacyWorkspace(): Promise<Payload | null> {
  try {
    const raw = await idbGet<string>("ferry-workspace");
    if (!raw) return null;
    const state = (JSON.parse(raw) as { state?: Payload }).state;
    return state && hasLocalWork(state as never) ? state : null;
  } catch {
    return null;
  }
}

/**
 * Start syncing for a signed-in user. Call after the per-user local cache has been hydrated.
 * `askMigrate` is asked once when a brand-new account could adopt this browser's earlier workspace.
 */
export async function startSync(userId: string, askMigrate: () => Promise<boolean>): Promise<void> {
  stopSync();
  uid = userId;
  meta = loadMeta() ?? { revision: 0, dirty: false };
  status("loading");

  try {
    const server = await getServer();
    const local = useWorkspace.getState();
    let localHasWork = hasLocalWork(local);

    if (server.revision === 0 && !localHasWork) {
      const legacy = await readLegacyWorkspace();
      if (legacy && (await askMigrate())) {
        apply(legacy);
        localHasWork = true;
      }
    }

    const action = decideInitialSync(loadMeta(), server, localHasWork);
    if (action === "pull") {
      apply(server.data ?? {});
      meta = { revision: server.revision, dirty: false };
      saveMeta();
      status("saved");
    } else if (action === "push") {
      meta = { revision: server.revision, dirty: true };
      saveMeta();
      void push();
    } else if (action === "conflict") {
      meta = { revision: meta.revision, dirty: true };
      useSession.getState().set({ conflict: { revision: server.revision, updatedAt: server.updatedAt, data: server.data ?? {} }, syncStatus: "conflict" });
    } else {
      status("saved");
    }
  } catch (e) {
    if (e instanceof SessionExpired) return onSessionExpired();
    status("offline", "Couldn't reach the server — working from this device's copy. Changes are saved when you're back online.");
    schedulePush(RETRY_MS);
  }

  unsubscribe = useWorkspace.subscribe((s, prev) => {
    if (applying) return;
    if (!SYNCED_KEYS.some((k) => s[k] !== prev[k])) return;
    meta.dirty = true;
    saveMeta();
    if (pushing) changesDuringPush = true;
    if (!useSession.getState().conflict) {
      status("pending");
      schedulePush();
    }
  });
  document.addEventListener("visibilitychange", onVisible);
  window.addEventListener("online", onOnline);
  pollTimer = setInterval(() => {
    if (document.visibilityState === "visible") void pull();
  }, POLL_MS);
}

/** Save immediately (sign out, page hide). */
export async function flushSync() {
  if (timer) clearTimeout(timer);
  if (meta.dirty) await push();
}

export function stopSync() {
  unsubscribe?.();
  unsubscribe = undefined;
  if (timer) clearTimeout(timer);
  if (pollTimer) clearInterval(pollTimer);
  document.removeEventListener("visibilitychange", onVisible);
  window.removeEventListener("online", onOnline);
  uid = null;
}
