import fs from "node:fs";
import path from "node:path";
import type { AccountStore, PutResult, UserRecord, WorkspaceRecord } from "./types";

/**
 * JSON-file store for local development and tests (FERRY_LOCAL_DB=file). Not for production:
 * serverless file systems are read-only / ephemeral.
 */
export function fileStore(dir: string): AccountStore {
  const usersFile = path.join(dir, "users.json");
  const wsDir = path.join(dir, "workspaces");
  fs.mkdirSync(wsDir, { recursive: true });

  // serialise writes in this process
  let chain: Promise<unknown> = Promise.resolve();
  const locked = <T>(fn: () => T | Promise<T>): Promise<T> => {
    const next = chain.then(fn, fn);
    chain = next.catch(() => undefined);
    return next;
  };

  const readUsers = (): UserRecord[] => {
    try {
      return JSON.parse(fs.readFileSync(usersFile, "utf8")) as UserRecord[];
    } catch {
      return [];
    }
  };
  const writeUsers = (users: UserRecord[]) => {
    fs.mkdirSync(wsDir, { recursive: true });
    fs.writeFileSync(usersFile, JSON.stringify(users, null, 2));
  };
  const wsFile = (userId: string) => path.join(wsDir, `${userId.replace(/[^a-z0-9_-]/gi, "")}.json`);
  const readWs = (userId: string): WorkspaceRecord | null => {
    try {
      return JSON.parse(fs.readFileSync(wsFile(userId), "utf8")) as WorkspaceRecord;
    } catch {
      return null;
    }
  };

  return {
    findUserByName: async (username) => readUsers().find((u) => u.username === username) ?? null,
    findUserById: async (id) => readUsers().find((u) => u.id === id) ?? null,
    createUser: (user) =>
      locked(() => {
        const users = readUsers();
        if (users.some((u) => u.username === user.username)) return false;
        writeUsers([...users, user]);
        return true;
      }),
    updateUser: (id, patch) =>
      locked(() => {
        writeUsers(readUsers().map((u) => (u.id === id ? { ...u, ...patch } : u)));
      }),
    deleteUser: (id) =>
      locked(() => {
        writeUsers(readUsers().filter((u) => u.id !== id));
        fs.rmSync(wsFile(id), { force: true });
      }),
    getWorkspace: async (userId) => readWs(userId),
    putWorkspace: (userId, baseRevision, data) =>
      locked((): PutResult => {
        const current = readWs(userId);
        if ((current?.revision ?? 0) !== baseRevision) return { ok: false, current };
        const next: WorkspaceRecord = { data, revision: baseRevision + 1, updatedAt: new Date().toISOString() };
        fs.mkdirSync(wsDir, { recursive: true });
        fs.writeFileSync(wsFile(userId), JSON.stringify(next));
        return { ok: true, revision: next.revision, updatedAt: next.updatedAt };
      }),
  };
}
