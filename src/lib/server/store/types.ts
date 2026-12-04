export interface UserRecord {
  id: string;
  /** Lower-case, unique. */
  username: string;
  passwordHash: string;
  recoveryHash: string;
  /** Bumped on password change / reset to sign out existing sessions. */
  sessionVersion: number;
  createdAt: string;
}

export interface WorkspaceRecord {
  /** Encrypted envelope (see crypto.encryptJson). */
  data: string;
  revision: number;
  updatedAt: string;
}

export type PutResult = { ok: true; revision: number; updatedAt: string } | { ok: false; current: WorkspaceRecord | null };

export interface AccountStore {
  findUserByName(username: string): Promise<UserRecord | null>;
  findUserById(id: string): Promise<UserRecord | null>;
  /** Returns false when the username is taken. */
  createUser(user: UserRecord): Promise<boolean>;
  updateUser(id: string, patch: Partial<Pick<UserRecord, "passwordHash" | "recoveryHash" | "sessionVersion">>): Promise<void>;
  deleteUser(id: string): Promise<void>;
  getWorkspace(userId: string): Promise<WorkspaceRecord | null>;
  /** Optimistic concurrency: saves only when the stored revision equals `baseRevision` (0 = none yet). */
  putWorkspace(userId: string, baseRevision: number, data: string): Promise<PutResult>;
}
