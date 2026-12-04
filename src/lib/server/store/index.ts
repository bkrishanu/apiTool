import path from "node:path";
import { databaseUrl, fileStoreEnabled } from "../config";
import { fileStore } from "./file";
import { postgresStore } from "./postgres";
import type { AccountStore } from "./types";

export type { AccountStore, UserRecord, WorkspaceRecord, PutResult } from "./types";

let store: AccountStore | null = null;

/** The configured account store, or null when accounts are not enabled. */
export function getStore(): AccountStore | null {
  if (store) return store;
  const url = databaseUrl();
  if (url) store = postgresStore(url);
  // dev/test only; the ignore comment stops the bundler from tracing the whole project for this path
  else if (fileStoreEnabled()) store = fileStore(path.resolve(/*turbopackIgnore: true*/ process.env.FERRY_DATA_DIR || ".ferry-data"));
  return store;
}
