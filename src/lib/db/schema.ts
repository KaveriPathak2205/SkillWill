import { integer, primaryKey, sqliteTable, text, uniqueIndex } from "drizzle-orm/sqlite-core";

export const profiles = sqliteTable("profiles", {
  id: text("id").primaryKey(),
  displayName: text("display_name").notNull(),
  email: text("email").notNull().unique(),
  passwordHash: text("password_hash").notNull(),
  emailVerifiedAt: integer("email_verified_at"),
  theme: text("theme").notNull().default("system"),
  reduceMotion: integer("reduce_motion").notNull().default(0),
  pendingPlatforms: text("pending_platforms"),
  timezone: text("timezone").notNull().default("UTC"),
  onboardedAt: integer("onboarded_at"),
  deletedAt: integer("deleted_at"),
  createdAt: integer("created_at").notNull(),
  updatedAt: integer("updated_at").notNull(),
});

export const sessions = sqliteTable("sessions", {
  id: text("id").primaryKey(),
  userId: text("user_id").notNull(),
  tokenHash: text("token_hash").notNull().unique(),
  expiresAt: integer("expires_at").notNull(),
  createdAt: integer("created_at").notNull(),
});

export const verificationCodes = sqliteTable("verification_codes", {
  id: text("id").primaryKey(),
  userId: text("user_id").notNull(),
  purpose: text("purpose").notNull(),
  codeHash: text("code_hash").notNull(),
  expiresAt: integer("expires_at").notNull(),
  usedAt: integer("used_at"),
  createdAt: integer("created_at").notNull(),
});

export const entries = sqliteTable("entries", {
  id: text("id").primaryKey(),
  userId: text("user_id").notNull(),
  title: text("title"),
  isoYear: integer("iso_year").notNull(),
  isoWeek: integer("iso_week").notNull(),
  body: text("body").notNull().default(""),
  wordCount: integer("word_count").notNull().default(0),
  revision: integer("revision").notNull().default(1),
  status: text("status").notNull().default("draft"),
  createdAt: integer("created_at").notNull(),
  updatedAt: integer("updated_at").notNull(),
  deletedAt: integer("deleted_at"),
});

export const entryRevisions = sqliteTable(
  "entry_revisions",
  {
    id: text("id").primaryKey(),
    entryId: text("entry_id").notNull(),
    userId: text("user_id").notNull(),
    revision: integer("revision").notNull(),
    body: text("body").notNull(),
    createdAt: integer("created_at").notNull(),
  },
  (table) => [uniqueIndex("entry_revisions_entry_revision").on(table.entryId, table.revision)],
);

export const checkRuns = sqliteTable("check_runs", {
  id: text("id").primaryKey(),
  entryId: text("entry_id").notNull(),
  userId: text("user_id").notNull(),
  revision: integer("revision").notNull(),
  status: text("status").notNull(),
  model: text("model").notNull(),
  promptVersion: text("prompt_version").notNull(),
  inputHash: text("input_hash").notNull(),
  errorCode: text("error_code"),
  startedAt: integer("started_at").notNull(),
  finishedAt: integer("finished_at"),
});

export const checkFlags = sqliteTable("check_flags", {
  id: text("id").primaryKey(),
  checkRunId: text("check_run_id").notNull(),
  userId: text("user_id").notNull(),
  quote: text("quote").notNull(),
  startOffset: integer("start_offset").notNull(),
  endOffset: integer("end_offset").notNull(),
  issue: text("issue").notNull(),
  correction: text("correction").notNull().default(""),
  confidence: text("confidence").notNull(),
  sourcesJson: text("sources_json").notNull().default("[]"),
  state: text("state").notNull().default("open"),
});

export const formattedOutputs = sqliteTable("formatted_outputs", {
  id: text("id").primaryKey(),
  entryId: text("entry_id").notNull(),
  userId: text("user_id").notNull(),
  revision: integer("revision").notNull(),
  platform: text("platform").notNull(),
  tone: text("tone").notNull(),
  title: text("title"),
  body: text("body").notNull(),
  hashtagsJson: text("hashtags_json").notNull().default("[]"),
  warningsJson: text("warnings_json").notNull().default("[]"),
  editedBody: text("edited_body"),
  status: text("status").notNull(),
  model: text("model").notNull(),
  promptVersion: text("prompt_version").notNull(),
  inputHash: text("input_hash").notNull(),
  createdAt: integer("created_at").notNull(),
  updatedAt: integer("updated_at").notNull(),
});

export const platformConnections = sqliteTable(
  "platform_connections",
  {
    id: text("id").primaryKey(),
    userId: text("user_id").notNull(),
    platform: text("platform").notNull(),
    status: text("status").notNull(),
    externalAccountId: text("external_account_id"),
    externalAccountName: text("external_account_name"),
    scopesJson: text("scopes_json").notNull().default("[]"),
    tokenCiphertext: text("token_ciphertext"),
    tokenNonce: text("token_nonce"),
    keyVersion: integer("key_version").notNull().default(1),
    accessExpiresAt: integer("access_expires_at"),
    connectedAt: integer("connected_at"),
    lastUsedAt: integer("last_used_at"),
  },
  (table) => [uniqueIndex("platform_connections_user_platform").on(table.userId, table.platform)],
);

export const publishEvents = sqliteTable(
  "publish_events",
  {
    id: text("id").primaryKey(),
    userId: text("user_id").notNull(),
    entryId: text("entry_id").notNull(),
    formattedOutputId: text("formatted_output_id").notNull(),
    platform: text("platform").notNull(),
    idempotencyKey: text("idempotency_key").notNull(),
    status: text("status").notNull(),
    externalPostId: text("external_post_id"),
    externalUrl: text("external_url"),
    errorCode: text("error_code"),
    attempts: integer("attempts").notNull().default(0),
    createdAt: integer("created_at").notNull(),
    finishedAt: integer("finished_at"),
  },
  (table) => [uniqueIndex("publish_events_user_key").on(table.userId, table.idempotencyKey)],
);

export const usageCounters = sqliteTable(
  "usage_counters",
  {
    userId: text("user_id").notNull(),
    day: text("day").notNull(),
    checks: integer("checks").notNull().default(0),
    formats: integer("formats").notNull().default(0),
    posts: integer("posts").notNull().default(0),
  },
  (table) => [primaryKey({ columns: [table.userId, table.day] })],
);

export const oauthStates = sqliteTable("oauth_states", {
  stateHash: text("state_hash").primaryKey(),
  userId: text("user_id").notNull(),
  platform: text("platform").notNull(),
  verifierCiphertext: text("verifier_ciphertext").notNull(),
  verifierNonce: text("verifier_nonce").notNull(),
  returnTo: text("return_to").notNull(),
  expiresAt: integer("expires_at").notNull(),
  usedAt: integer("used_at"),
});

export const authAttempts = sqliteTable("auth_attempts", {
  bucket: text("bucket").primaryKey(),
  count: integer("count").notNull(),
  windowStart: integer("window_start").notNull(),
});
