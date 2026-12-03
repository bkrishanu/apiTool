import { del, get, set } from "idb-keyval";
import type { StateStorage } from "zustand/middleware";

/**
 * IndexedDB storage for zustand/persist with debounced writes, so typing in a request
 * does not serialise the whole workspace on every keystroke.
 */
export function createDebouncedIdbStorage(delayMs = 400): StateStorage {
  const pending = new Map<string, string>();
  let timer: ReturnType<typeof setTimeout> | undefined;

  const flush = async () => {
    timer = undefined;
    const entries = [...pending.entries()];
    pending.clear();
    for (const [k, v] of entries) {
      try {
        await set(k, v);
      } catch (e) {
        console.error("Ferry: failed to persist state", e);
      }
    }
  };

  if (typeof window !== "undefined") {
    window.addEventListener("beforeunload", () => {
      if (pending.size) void flush();
    });
    document.addEventListener("visibilitychange", () => {
      if (document.visibilityState === "hidden" && pending.size) void flush();
    });
  }

  return {
    getItem: async (name) => {
      if (pending.has(name)) return pending.get(name)!;
      try {
        return (await get<string>(name)) ?? null;
      } catch {
        return null;
      }
    },
    setItem: (name, value) => {
      pending.set(name, value);
      if (timer) clearTimeout(timer);
      timer = setTimeout(() => void flush(), delayMs);
    },
    removeItem: async (name) => {
      pending.delete(name);
      await del(name);
    },
  };
}
