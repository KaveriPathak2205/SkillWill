import "server-only";

import fs from "node:fs";
import path from "node:path";
import { DatabaseSync } from "node:sqlite";
import { drizzle } from "drizzle-orm/better-sqlite3";
import { dataDir } from "../data-dir";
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

const globalForDb = globalThis as unknown as { skillloop?: ReturnType<typeof drizzle<typeof schema>> };

function openClient(file: string): SqliteClient {
  const db = new DatabaseSync(file);
  return {
    exec(sql) {
      db.exec(sql);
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
  };
}

function createDatabase() {
  const dir = dataDir();
  fs.mkdirSync(dir, { recursive: true });
  const client = openClient(path.join(dir, "skillloop.db"));
  client.exec(`
    PRAGMA journal_mode = WAL;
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
  return drizzle(client as never, { schema });
}

export const db = globalForDb.skillloop ?? createDatabase();
globalForDb.skillloop = db;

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
