import { neon } from "@neondatabase/serverless";
import type { AccountStore, PutResult, UserRecord, WorkspaceRecord } from "./types";

type Row = Record<string, unknown>;

const toUser = (r: Row): UserRecord => ({
  id: String(r.id),
  username: String(r.username),
  passwordHash: String(r.password_hash),
  recoveryHash: String(r.recovery_hash),
  sessionVersion: Number(r.session_version),
  createdAt: new Date(r.created_at as string).toISOString(),
});

const toWorkspace = (r: Row): WorkspaceRecord => ({
  data: String(r.data),
  revision: Number(r.revision),
  updatedAt: new Date(r.updated_at as string).toISOString(),
});

/** Neon (serverless Postgres over HTTPS). Tables are created on first use. */
export function postgresStore(url: string): AccountStore {
  const sql = neon(url);
  let ready: Promise<unknown> | null = null;
  const migrate = () =>
    (ready ??= (async () => {
      await sql`create table if not exists ferry_users (
        id text primary key,
        username text not null unique,
        password_hash text not null,
        recovery_hash text not null,
        session_version integer not null default 1,
        created_at timestamptz not null default now()
      )`;
      await sql`create table if not exists ferry_workspaces (
        user_id text primary key references ferry_users(id) on delete cascade,
        data text not null,
        revision integer not null,
        updated_at timestamptz not null default now()
      )`;
    })().catch((e) => {
      ready = null;
      throw e;
    }));

  return {
    async findUserByName(username) {
      await migrate();
      const rows = (await sql`select * from ferry_users where username = ${username}`) as Row[];
      return rows[0] ? toUser(rows[0]) : null;
    },
    async findUserById(id) {
      await migrate();
      const rows = (await sql`select * from ferry_users where id = ${id}`) as Row[];
      return rows[0] ? toUser(rows[0]) : null;
    },
    async createUser(u) {
      await migrate();
      const rows = (await sql`insert into ferry_users (id, username, password_hash, recovery_hash, session_version, created_at)
        values (${u.id}, ${u.username}, ${u.passwordHash}, ${u.recoveryHash}, ${u.sessionVersion}, ${u.createdAt})
        on conflict (username) do nothing returning id`) as Row[];
      return rows.length > 0;
    },
    async updateUser(id, patch) {
      await migrate();
      const current = await this.findUserById(id);
      if (!current) return;
      const next = { ...current, ...patch };
      await sql`update ferry_users set password_hash = ${next.passwordHash}, recovery_hash = ${next.recoveryHash},
        session_version = ${next.sessionVersion} where id = ${id}`;
    },
    async deleteUser(id) {
      await migrate();
      await sql`delete from ferry_users where id = ${id}`;
    },
    async getWorkspace(userId) {
      await migrate();
      const rows = (await sql`select data, revision, updated_at from ferry_workspaces where user_id = ${userId}`) as Row[];
      return rows[0] ? toWorkspace(rows[0]) : null;
    },
    async putWorkspace(userId, baseRevision, data): Promise<PutResult> {
      await migrate();
      let rows: Row[];
      if (baseRevision === 0) {
        rows = (await sql`insert into ferry_workspaces (user_id, data, revision, updated_at) values (${userId}, ${data}, 1, now())
          on conflict (user_id) do nothing returning revision, updated_at`) as Row[];
      } else {
        rows = (await sql`update ferry_workspaces set data = ${data}, revision = revision + 1, updated_at = now()
          where user_id = ${userId} and revision = ${baseRevision} returning revision, updated_at`) as Row[];
      }
      if (rows[0]) return { ok: true, revision: Number(rows[0].revision), updatedAt: new Date(rows[0].updated_at as string).toISOString() };
      return { ok: false, current: await this.getWorkspace(userId) };
    },
  };
}
