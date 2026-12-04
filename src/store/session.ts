"use client";

import { create } from "zustand";

export type AuthMode = "accounts" | "password" | "open";

export interface SessionUser {
  id: string;
  username: string;
  createdAt: string;
}

export interface AuthStatus {
  mode: AuthMode;
  gated: boolean;
  user?: SessionUser | null;
  signupEnabled?: boolean;
  problems?: string[];
}

export type SyncStatus = "off" | "loading" | "saved" | "saving" | "pending" | "offline" | "conflict" | "error";

export interface SyncConflict {
  revision: number;
  updatedAt: string | null;
  data: Record<string, unknown>;
}

interface SessionState {
  mode: AuthMode;
  user: SessionUser | null;
  syncStatus: SyncStatus;
  syncError: string | null;
  lastSavedAt: number | null;
  conflict: SyncConflict | null;
  set: (patch: Partial<Omit<SessionState, "set">>) => void;
}

export const useSession = create<SessionState>()((set) => ({
  mode: "open",
  user: null,
  syncStatus: "off",
  syncError: null,
  lastSavedAt: null,
  conflict: null,
  set: (patch) => set(patch),
}));

export async function fetchAuthStatus(): Promise<AuthStatus> {
  const res = await fetch("/api/auth/status", { cache: "no-store" });
  return (await res.json()) as AuthStatus;
}
