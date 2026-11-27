import "server-only";

import fs from "node:fs";
import path from "node:path";
import { DatabaseSync } from "node:sqlite";
import { drizzle } from "drizzle-orm/better-sqlite3";
import { dataDir } from "../data-dir";
import { readRemoteDatabase, uploadDatabase, usesRemoteDb } from "./remote";
import * as schema from "./schema";

type Statement = {
  run: (...params: unknown[]) => { changes: number; lastInsertRowid: number | bigint };
  all: (...params: unknown[]) => unknown[];
  get: (...params: unknown[]) => unknown;
  raw: () => {
    get: (...params: unknown[]) => unknown;
    all: (...params: unknown[]) => unknown[];
  };
};

type SqliteClient = {
  exec: (sql: string) => void;
  prepare: (sql: string) => Statement;
};

type LiveDb = ReturnType<typeof drizzle<typeof schema>>;

type DbState = {
  raw: DatabaseSync | null;
  live: LiveDb | null;
  etag: string;
  dirty: boolean;
};

const globalForDb = globalThis as unknown as { skillloopState?: DbState };
const state: DbState = globalForDb.skillloopState ?? { raw: null, live: null, etag: "", dirty: false };
globalForDb.skillloopState = state;

let opening = false;

function markDirty() {
  if (!opening) state.dirty = true;
}

function openClient(file: string): { client: SqliteClient; raw: DatabaseSync } {
  const db = new DatabaseSync(file);
  return {
    raw: db,
    client: {
    exec(sql) {
      db.exec(sql);
      markDirty();
    },
    prepare(sql) {
      const stmt = db.prepare(sql);
      const raw = {
        get(...params: unknown[]) {
          const row = stmt.get(...(params as never[])) as Record<string, unknown> | undefined;
          if (!row) return undefined;
          return stmt.columns().map((column) => row[column.name]);
        },
        all(...params: unknown[]) {
          const columns = stmt.columns();
          return (stmt.all(...(params as never[])) as Record<string, unknown>[]).map((row) =>
            columns.map((column) => row[column.name]),
          );
        },
      };
      return {
        run(...params: unknown[]) {
          const info = stmt.run(...(params as never[]));
          markDirty();
          return { changes: Number(info.changes), lastInsertRowid: info.lastInsertRowid };
        },
        all(...params: unknown[]) {
          return stmt.all(...(params as never[]));
        },
        get(...params: unknown[]) {
          return stmt.get(...(params as never[]));
        },
        raw: () => raw,
      };
    },
    },
  };
}

function databasePath() {
  return path.join(dataDir(), "skillloop.db");
}

function createDatabase() {
  opening = true;
  try {
  if (state.raw) {
    state.raw.close();
    state.raw = null;
    state.live = null;
  }
  const dir = dataDir();
  fs.mkdirSync(dir, { recursive: true });
  const opened = openClient(databasePath());
  state.raw = opened.raw;
  const client = opened.client;
  client.exec(`
    PRAGMA journal_mode = ${usesRemoteDb() ? "DELETE" : "WAL"};
    PRAGMA foreign_keys = ON;
    PRAGMA busy_timeout = 5000;

    CREATE TABLE IF NOT EXISTS profiles (
      id TEXT PRIMARY KEY,
      display_name TEXT NOT NULL,
      email TEXT NOT NULL UNIQUE,
      password_hash TEXT NOT NULL,
      email_verified_at INTEGER,
      theme TEXT NOT NULL DEFAULT 'system',
      reduce_motion INTEGER NOT NULL DEFAULT 0,
      pending_platforms TEXT,
      timezone TEXT NOT NULL DEFAULT 'UTC',
      onboarded_at INTEGER,
      deleted_at INTEGER,
      created_at INTEGER NOT NULL,
      updated_at INTEGER NOT NULL
    );

    CREATE TABLE IF NOT EXISTS sessions (
      id TEXT PRIMARY KEY,
      user_id TEXT NOT NULL,
      token_hash TEXT NOT NULL UNIQUE,
      expires_at INTEGER NOT NULL,
      created_at INTEGER NOT NULL
    );

    CREATE TABLE IF NOT EXISTS verification_codes (
      id TEXT PRIMARY KEY,
      user_id TEXT NOT NULL,
      purpose TEXT NOT NULL,
      code_hash TEXT NOT NULL,
      expires_at INTEGER NOT NULL,
      used_at INTEGER,
      created_at INTEGER NOT NULL
    );

    CREATE TABLE IF NOT EXISTS entries (
      id TEXT PRIMARY KEY,
      user_id TEXT NOT NULL,
      title TEXT,
      iso_year INTEGER NOT NULL,
      iso_week INTEGER NOT NULL,
      body TEXT NOT NULL DEFAULT '',
      word_count INTEGER NOT NULL DEFAULT 0,
      revision INTEGER NOT NULL DEFAULT 1,
      status TEXT NOT NULL DEFAULT 'draft',
      created_at INTEGER NOT NULL,
      updated_at INTEGER NOT NULL,
      deleted_at INTEGER
    );

    CREATE TABLE IF NOT EXISTS entry_revisions (
      id TEXT PRIMARY KEY,
      entry_id TEXT NOT NULL,
      user_id TEXT NOT NULL,
      revision INTEGER NOT NULL,
      body TEXT NOT NULL,
      created_at INTEGER NOT NULL,
      UNIQUE (entry_id, revision)
    );

    CREATE TABLE IF NOT EXISTS check_runs (
      id TEXT PRIMARY KEY,
      entry_id TEXT NOT NULL,
      user_id TEXT NOT NULL,
      revision INTEGER NOT NULL,
      status TEXT NOT NULL,
      model TEXT NOT NULL,
      prompt_version TEXT NOT NULL,
      input_hash TEXT NOT NULL,
      error_code TEXT,
      started_at INTEGER NOT NULL,
      finished_at INTEGER
    );

    CREATE TABLE IF NOT EXISTS check_flags (
      id TEXT PRIMARY KEY,
      check_run_id TEXT NOT NULL,
      user_id TEXT NOT NULL,
      quote TEXT NOT NULL,
      start_offset INTEGER NOT NULL,
      end_offset INTEGER NOT NULL,
      issue TEXT NOT NULL,
      correction TEXT NOT NULL DEFAULT '',
      confidence TEXT NOT NULL,
      sources_json TEXT NOT NULL DEFAULT '[]',
      state TEXT NOT NULL DEFAULT 'open'
    );

    CREATE TABLE IF NOT EXISTS formatted_outputs (
      id TEXT PRIMARY KEY,
      entry_id TEXT NOT NULL,
      user_id TEXT NOT NULL,
      revision INTEGER NOT NULL,
      platform TEXT NOT NULL,
      tone TEXT NOT NULL,
      title TEXT,
      body TEXT NOT NULL,
      hashtags_json TEXT NOT NULL DEFAULT '[]',
      warnings_json TEXT NOT NULL DEFAULT '[]',
      edited_body TEXT,
      status TEXT NOT NULL,
      model TEXT NOT NULL,
      prompt_version TEXT NOT NULL,
      input_hash TEXT NOT NULL,
      created_at INTEGER NOT NULL,
      updated_at INTEGER NOT NULL
    );

    CREATE TABLE IF NOT EXISTS platform_connections (
      id TEXT PRIMARY KEY,
      user_id TEXT NOT NULL,
      platform TEXT NOT NULL,
      status TEXT NOT NULL,
      external_account_id TEXT,
      external_account_name TEXT,
      scopes_json TEXT NOT NULL DEFAULT '[]',
      token_ciphertext TEXT,
      token_nonce TEXT,
      key_version INTEGER NOT NULL DEFAULT 1,
      access_expires_at INTEGER,
      connected_at INTEGER,
      last_used_at INTEGER,
      UNIQUE (user_id, platform)
    );

    CREATE TABLE IF NOT EXISTS publish_events (
      id TEXT PRIMARY KEY,
      user_id TEXT NOT NULL,
      entry_id TEXT NOT NULL,
      formatted_output_id TEXT NOT NULL,
      platform TEXT NOT NULL,
      idempotency_key TEXT NOT NULL,
      status TEXT NOT NULL,
      external_post_id TEXT,
      external_url TEXT,
      error_code TEXT,
      attempts INTEGER NOT NULL DEFAULT 0,
      created_at INTEGER NOT NULL,
      finished_at INTEGER,
      UNIQUE (user_id, idempotency_key)
    );

    CREATE TABLE IF NOT EXISTS usage_counters (
      user_id TEXT NOT NULL,
      day TEXT NOT NULL,
      checks INTEGER NOT NULL DEFAULT 0,
      formats INTEGER NOT NULL DEFAULT 0,
      posts INTEGER NOT NULL DEFAULT 0,
      PRIMARY KEY (user_id, day)
    );

    CREATE TABLE IF NOT EXISTS oauth_states (
      state_hash TEXT PRIMARY KEY,
      user_id TEXT NOT NULL,
      platform TEXT NOT NULL,
      verifier_ciphertext TEXT NOT NULL,
      verifier_nonce TEXT NOT NULL,
      return_to TEXT NOT NULL,
      expires_at INTEGER NOT NULL,
      used_at INTEGER
    );

    CREATE TABLE IF NOT EXISTS auth_attempts (
      bucket TEXT PRIMARY KEY,
      count INTEGER NOT NULL,
      window_start INTEGER NOT NULL
    );
  `);
  state.live = drizzle(client as never, { schema });
  return state.live;
  } finally {
    opening = false;
  }
}

function currentDatabase() {
  if (!state.live) createDatabase();
  return state.live as LiveDb;
}

export const db = new Proxy({} as LiveDb, {
  get(_target, prop) {
    const current = currentDatabase();
    const value = Reflect.get(current as object, prop, current);
    return typeof value === "function" ? value.bind(current) : value;
  },
});

let queue: Promise<unknown> = Promise.resolve();

function enqueue<T>(task: () => Promise<T>): Promise<T> {
  const run = queue.then(task, task);
  queue = run.then(
    () => undefined,
    () => undefined,
  );
  return run;
}

export function prepareDatabase() {
  return enqueue(async () => {
    if (!usesRemoteDb()) {
      if (!state.live) createDatabase();
      return;
    }
    const remote = await readRemoteDatabase();
    if (remote && remote.etag === state.etag && state.live) return;
    if (remote) {
      fs.mkdirSync(dataDir(), { recursive: true });
      const file = databasePath();
      const download = `${file}.download`;
      fs.writeFileSync(download, remote.bytes);
      if (state.raw) {
        state.raw.close();
        state.raw = null;
        state.live = null;
      }
      for (const extra of ["-wal", "-shm"]) {
        const sidecar = `${file}${extra}`;
        if (fs.existsSync(sidecar)) fs.rmSync(sidecar);
      }
      if (fs.existsSync(file)) fs.rmSync(file);
      fs.renameSync(download, file);
    }
    createDatabase();
    state.etag = remote?.etag ?? "";
    if (!remote) {
      state.etag = await uploadDatabase(fs.readFileSync(databasePath()));
      state.dirty = false;
    }
  });
}

export function persistDatabase() {
  return enqueue(async () => {
    if (!usesRemoteDb() || !state.dirty || !state.live || !state.raw) return;
    try {
      state.raw.exec("PRAGMA wal_checkpoint(TRUNCATE);");
    } catch {
      // DELETE journal mode has nothing to checkpoint.
    }
    state.etag = await uploadDatabase(fs.readFileSync(databasePath()));
    state.dirty = false;
  });
}

type RawClient = {
  exec: (sql: string) => void;
  prepare: (sql: string) => { get: (...params: unknown[]) => unknown };
};

function client() {
  return db.$client as RawClient;
}

export function rawGet<T>(sql: string, ...params: unknown[]): T | undefined {
  return client().prepare(sql).get(...params) as T | undefined;
}

export function withTransaction(fn: () => void) {
  client().exec("BEGIN");
  try {
    fn();
    client().exec("COMMIT");
  } catch (error) {
    client().exec("ROLLBACK");
    throw error;
  }
}
