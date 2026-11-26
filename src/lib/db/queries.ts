import "server-only";

import { and, desc, eq, inArray, isNull, like, or } from "drizzle-orm";
import { randomUUID } from "node:crypto";
import { decryptString, encryptString, sha256 } from "../crypto";
import { isoWeek, wordCount } from "../text";
import { db, rawGet, withTransaction } from "./index";
import {
  authAttempts,
  checkFlags,
  checkRuns,
  entries,
  entryRevisions,
  formattedOutputs,
  oauthStates,
  platformConnections,
  profiles,
  publishEvents,
  sessions,
  verificationCodes,
} from "./schema";

export type Profile = typeof profiles.$inferSelect;
export type Entry = typeof entries.$inferSelect;
export type FlagRow = typeof checkFlags.$inferSelect;
export type OutputRow = typeof formattedOutputs.$inferSelect;
export type ConnectionRow = typeof platformConnections.$inferSelect;

function parseJson<T>(value: string | null, fallback: T): T {
  try {
    return JSON.parse(value || "") as T;
  } catch {
    return fallback;
  }
}

export function publicEntry(entry: Entry) {
  return {
    id: entry.id,
    title: entry.title,
    body: entry.body,
    isoYear: entry.isoYear,
    isoWeek: entry.isoWeek,
    wordCount: entry.wordCount,
    revision: entry.revision,
    status: entry.status,
    updatedAt: entry.updatedAt,
  };
}

export function publicFlag(flag: FlagRow) {
  return {
    id: flag.id,
    quote: flag.quote,
    startOffset: flag.startOffset,
    endOffset: flag.endOffset,
    issue: flag.issue,
    correction: flag.correction,
    confidence: flag.confidence,
    sources: parseJson<{ title: string; url: string }[]>(flag.sourcesJson, []),
    state: flag.state,
  };
}

export function publicOutput(output: OutputRow) {
  return {
    id: output.id,
    entryId: output.entryId,
    platform: output.platform,
    tone: output.tone,
    title: output.title,
    body: output.body,
    hashtags: parseJson<string[]>(output.hashtagsJson, []),
    warnings: parseJson<string[]>(output.warningsJson, []),
    editedBody: output.editedBody,
    status: output.status,
    revision: output.revision,
    createdAt: output.createdAt,
  };
}

export function connectionStatus(row: ConnectionRow) {
  if (row.status === "revoked") return "revoked" as const;
  if (!row.accessExpiresAt) return row.status as "connected" | "expiring" | "needs_reauth";
  const remaining = row.accessExpiresAt - Date.now();
  if (remaining < 0) return "needs_reauth" as const;
  if (remaining < 7 * 24 * 60 * 60 * 1000) return "expiring" as const;
  return "connected" as const;
}

export function publicConnection(row: ConnectionRow) {
  return {
    platform: row.platform,
    status: connectionStatus(row),
    accountName: row.externalAccountName,
    accessExpiresAt: row.accessExpiresAt,
  };
}

export function getUserById(id: string) {
  return db.select().from(profiles).where(eq(profiles.id, id)).get();
}

export function getUserByEmail(email: string) {
  return db.select().from(profiles).where(eq(profiles.email, email)).get();
}

export function createUser(input: { displayName: string; email: string; passwordHash: string }) {
  const now = Date.now();
  const row = {
    id: randomUUID(),
    displayName: input.displayName,
    email: input.email,
    passwordHash: input.passwordHash,
    emailVerifiedAt: null,
    theme: "system",
    reduceMotion: 0,
    pendingPlatforms: null,
    timezone: "UTC",
    onboardedAt: null,
    deletedAt: null,
    createdAt: now,
    updatedAt: now,
  };
  db.insert(profiles).values(row).run();
  return row;
}

export function updateUser(id: string, patch: Partial<typeof profiles.$inferInsert>) {
  db.update(profiles)
    .set({ ...patch, updatedAt: Date.now() })
    .where(eq(profiles.id, id))
    .run();
  return getUserById(id);
}

export function deleteUser(id: string) {
  withTransaction(() => {
    db.delete(checkFlags).where(eq(checkFlags.userId, id)).run();
    db.delete(checkRuns).where(eq(checkRuns.userId, id)).run();
    db.delete(formattedOutputs).where(eq(formattedOutputs.userId, id)).run();
    db.delete(publishEvents).where(eq(publishEvents.userId, id)).run();
    db.delete(entryRevisions).where(eq(entryRevisions.userId, id)).run();
    db.delete(entries).where(eq(entries.userId, id)).run();
    db.delete(platformConnections).where(eq(platformConnections.userId, id)).run();
    db.delete(oauthStates).where(eq(oauthStates.userId, id)).run();
    db.delete(verificationCodes).where(eq(verificationCodes.userId, id)).run();
    db.delete(sessions).where(eq(sessions.userId, id)).run();
    rawGet("DELETE FROM usage_counters WHERE user_id = ?", id);
    db.delete(profiles).where(eq(profiles.id, id)).run();
  });
}

export function createSession(userId: string, token: string) {
  const now = Date.now();
  db.insert(sessions)
    .values({
      id: randomUUID(),
      userId,
      tokenHash: sha256(token),
      expiresAt: now + 30 * 24 * 60 * 60 * 1000,
      createdAt: now,
    })
    .run();
}

export function findSession(token: string) {
  const row = db.select().from(sessions).where(eq(sessions.tokenHash, sha256(token))).get();
  if (!row || row.expiresAt < Date.now()) return null;
  return row;
}

export function deleteSession(token: string) {
  db.delete(sessions).where(eq(sessions.tokenHash, sha256(token))).run();
}

export function deleteUserSessions(userId: string) {
  db.delete(sessions).where(eq(sessions.userId, userId)).run();
}

export function saveCode(userId: string, purpose: "verify" | "reset", code: string, ttlMs: number) {
  const now = Date.now();
  db.insert(verificationCodes)
    .values({
      id: randomUUID(),
      userId,
      purpose,
      codeHash: sha256(code),
      expiresAt: now + ttlMs,
      usedAt: null,
      createdAt: now,
    })
    .run();
}

export function findCode(purpose: "verify" | "reset", code: string) {
  const row = db
    .select()
    .from(verificationCodes)
    .where(and(eq(verificationCodes.purpose, purpose), eq(verificationCodes.codeHash, sha256(code))))
    .get();
  if (!row || row.usedAt || row.expiresAt < Date.now()) return null;
  return row;
}

export function consumeCode(id: string) {
  db.update(verificationCodes).set({ usedAt: Date.now() }).where(eq(verificationCodes.id, id)).run();
}

export function hitAttempt(bucket: string, windowMs: number) {
  const now = Date.now();
  const row = db.select().from(authAttempts).where(eq(authAttempts.bucket, bucket)).get();
  if (!row || now - row.windowStart > windowMs) {
    db.insert(authAttempts)
      .values({ bucket, count: 1, windowStart: now })
      .onConflictDoUpdate({ target: authAttempts.bucket, set: { count: 1, windowStart: now } })
      .run();
    return 1;
  }
  const count = row.count + 1;
  db.update(authAttempts).set({ count }).where(eq(authAttempts.bucket, bucket)).run();
  return count;
}

export function listSavedEntries(userId: string, query?: string) {
  const pattern = `%${(query ?? "").trim().replace(/[%_]/g, "")}%`;
  const filters = [eq(entries.userId, userId), isNull(entries.deletedAt), eq(entries.status, "saved")];
  const where = query?.trim()
    ? and(...filters, or(like(entries.title, pattern), like(entries.body, pattern)))
    : and(...filters);
  return db.select().from(entries).where(where).orderBy(desc(entries.updatedAt)).limit(100).all();
}

export function getEntry(userId: string, id: string) {
  return db
    .select()
    .from(entries)
    .where(and(eq(entries.id, id), eq(entries.userId, userId), isNull(entries.deletedAt)))
    .get();
}

export function createEntry(userId: string, input?: { title?: string | null; body?: string; isoYear?: number; isoWeek?: number }) {
  const now = Date.now();
  const week = isoWeek();
  const body = input?.body ?? "";
  const title = input?.title ?? null;
  const row = {
    id: randomUUID(),
    userId,
    title,
    isoYear: input?.isoYear ?? week.isoYear,
    isoWeek: input?.isoWeek ?? week.isoWeek,
    body,
    wordCount: wordCount(body),
    revision: 1,
    status: title?.trim() ? "saved" : "draft",
    createdAt: now,
    updatedAt: now,
    deletedAt: null,
  };
  db.insert(entries).values(row).run();
  return row;
}

export function getOrCreateWeekEntry(userId: string) {
  const week = isoWeek();
  const existing = db
    .select()
    .from(entries)
    .where(
      and(eq(entries.userId, userId), eq(entries.isoYear, week.isoYear), eq(entries.isoWeek, week.isoWeek), isNull(entries.deletedAt)),
    )
    .orderBy(desc(entries.updatedAt))
    .get();
  if (existing) {
    return { entry: existing, restored: Boolean(existing.body.trim() || existing.title?.trim()) };
  }
  return { entry: createEntry(userId, week), restored: false };
}

export function updateEntry(
  userId: string,
  id: string,
  patch: { title?: string | null; body?: string; isoYear?: number; isoWeek?: number; revision: number },
) {
  const current = getEntry(userId, id);
  if (!current) return { error: "not_found" as const };
  if (current.revision !== patch.revision) return { error: "stale" as const, revision: current.revision };
  const body = patch.body ?? current.body;
  if (body.length > 60000) return { error: "too_large" as const };
  const title = patch.title === undefined ? current.title : patch.title?.trim() ? patch.title.trim() : null;
  if (title && title.length > 120) return { error: "validation" as const, message: "Titles can be up to 120 characters." };
  const changed = body !== current.body || title !== current.title;
  const revision = changed ? current.revision + 1 : current.revision;
  const now = Date.now();
  db.update(entries)
    .set({
      title,
      body,
      wordCount: wordCount(body),
      isoYear: patch.isoYear ?? current.isoYear,
      isoWeek: patch.isoWeek ?? current.isoWeek,
      revision,
      status: title ? "saved" : "draft",
      updatedAt: now,
    })
    .where(eq(entries.id, id))
    .run();
  if (changed) addRevision(id, userId, revision, body);
  const entry = getEntry(userId, id)!;
  return { entry };
}

export function addRevision(entryId: string, userId: string, revision: number, body: string) {
  db.insert(entryRevisions)
    .values({ id: randomUUID(), entryId, userId, revision, body, createdAt: Date.now() })
    .onConflictDoNothing()
    .run();
  const rows = db
    .select()
    .from(entryRevisions)
    .where(eq(entryRevisions.entryId, entryId))
    .orderBy(desc(entryRevisions.revision))
    .all();
  for (const old of rows.slice(20)) {
    db.delete(entryRevisions).where(eq(entryRevisions.id, old.id)).run();
  }
}

export function duplicateEntry(userId: string, id: string) {
  const current = getEntry(userId, id);
  if (!current) return null;
  const week = isoWeek();
  const title = current.title ? `Copy of ${current.title}`.slice(0, 120) : "Copy";
  return createEntry(userId, { title, body: current.body, isoYear: week.isoYear, isoWeek: week.isoWeek });
}

export function softDeleteEntry(userId: string, id: string) {
  const current = getEntry(userId, id);
  if (!current) return false;
  db.update(entries).set({ deletedAt: Date.now(), updatedAt: Date.now() }).where(eq(entries.id, id)).run();
  return true;
}

export function latestFlags(userId: string, entryId: string) {
  const run = db
    .select()
    .from(checkRuns)
    .where(and(eq(checkRuns.entryId, entryId), eq(checkRuns.userId, userId), eq(checkRuns.status, "succeeded")))
    .orderBy(desc(checkRuns.startedAt))
    .get();
  if (!run) return [];
  return db.select().from(checkFlags).where(and(eq(checkFlags.checkRunId, run.id), eq(checkFlags.userId, userId))).all();
}

export function latestOutputs(userId: string, entryId: string) {
  const rows = db
    .select()
    .from(formattedOutputs)
    .where(and(eq(formattedOutputs.entryId, entryId), eq(formattedOutputs.userId, userId), eq(formattedOutputs.status, "ready")))
    .orderBy(desc(formattedOutputs.createdAt))
    .all();
  const seen = new Map<string, OutputRow>();
  for (const row of rows) {
    if (!seen.has(row.platform)) seen.set(row.platform, row);
  }
  return [...seen.values()];
}

export function entryPublishes(userId: string, entryId: string) {
  return db
    .select()
    .from(publishEvents)
    .where(and(eq(publishEvents.entryId, entryId), eq(publishEvents.userId, userId)))
    .orderBy(desc(publishEvents.createdAt))
    .all();
}

export function historyMeta(userId: string, entryIds: string[]) {
  if (!entryIds.length) return new Map<string, { platform: string; status: string }[]>();
  const outputs = db
    .select()
    .from(formattedOutputs)
    .where(and(eq(formattedOutputs.userId, userId), inArray(formattedOutputs.entryId, entryIds), eq(formattedOutputs.status, "ready")))
    .all();
  const publishes = db
    .select()
    .from(publishEvents)
    .where(and(eq(publishEvents.userId, userId), inArray(publishEvents.entryId, entryIds)))
    .all();
  const map = new Map<string, { platform: string; status: string }[]>();
  for (const id of entryIds) map.set(id, []);
  const seen = new Set<string>();
  for (const output of outputs) {
    const key = `${output.entryId}:${output.platform}`;
    if (seen.has(key)) continue;
    seen.add(key);
    const publish = publishes.find((item) => item.formattedOutputId === output.id || (item.entryId === output.entryId && item.platform === output.platform));
    map.get(output.entryId)?.push({ platform: output.platform, status: publish?.status ?? "formatted" });
  }
  return map;
}

export function findCachedCheck(userId: string, inputHash: string, promptVersion: string) {
  return db
    .select()
    .from(checkRuns)
    .where(and(eq(checkRuns.userId, userId), eq(checkRuns.inputHash, inputHash), eq(checkRuns.promptVersion, promptVersion), eq(checkRuns.status, "succeeded")))
    .orderBy(desc(checkRuns.startedAt))
    .get();
}

export function flagsForRun(userId: string, runId: string) {
  return db.select().from(checkFlags).where(and(eq(checkFlags.checkRunId, runId), eq(checkFlags.userId, userId))).all();
}

export function getCheckRun(userId: string, id: string) {
  return db.select().from(checkRuns).where(and(eq(checkRuns.id, id), eq(checkRuns.userId, userId))).get();
}

export function insertCheckRun(input: {
  entryId: string;
  userId: string;
  revision: number;
  status: string;
  model: string;
  promptVersion: string;
  inputHash: string;
  errorCode?: string | null;
}) {
  const now = Date.now();
  const row = {
    id: randomUUID(),
    entryId: input.entryId,
    userId: input.userId,
    revision: input.revision,
    status: input.status,
    model: input.model,
    promptVersion: input.promptVersion,
    inputHash: input.inputHash,
    errorCode: input.errorCode ?? null,
    startedAt: now,
    finishedAt: input.status === "succeeded" ? now : null,
  };
  db.insert(checkRuns).values(row).run();
  return row;
}

export function finishCheckRun(id: string, status: string, errorCode?: string) {
  db.update(checkRuns).set({ status, errorCode: errorCode ?? null, finishedAt: Date.now() }).where(eq(checkRuns.id, id)).run();
}

export function insertFlags(
  userId: string,
  runId: string,
  flags: {
    quote: string;
    startOffset: number;
    endOffset: number;
    issue: string;
    correction: string;
    confidence: string;
    sources: { title: string; url: string }[];
  }[],
) {
  const rows = flags.map((flag) => ({
    id: randomUUID(),
    checkRunId: runId,
    userId,
    quote: flag.quote,
    startOffset: flag.startOffset,
    endOffset: flag.endOffset,
    issue: flag.issue,
    correction: flag.correction,
    confidence: flag.confidence,
    sourcesJson: JSON.stringify(flag.sources.slice(0, 5)),
    state: "open",
  }));
  if (rows.length) db.insert(checkFlags).values(rows).run();
  return rows;
}

export function getFlag(userId: string, id: string) {
  return db.select().from(checkFlags).where(and(eq(checkFlags.id, id), eq(checkFlags.userId, userId))).get();
}

export function setFlagState(userId: string, id: string, state: "accepted" | "dismissed") {
  const flag = getFlag(userId, id);
  if (!flag) return null;
  db.update(checkFlags).set({ state }).where(eq(checkFlags.id, id)).run();
  return getFlag(userId, id)!;
}

export function findCachedOutput(userId: string, inputHash: string, promptVersion: string) {
  return db
    .select()
    .from(formattedOutputs)
    .where(
      and(
        eq(formattedOutputs.userId, userId),
        eq(formattedOutputs.inputHash, inputHash),
        eq(formattedOutputs.promptVersion, promptVersion),
        eq(formattedOutputs.status, "ready"),
      ),
    )
    .orderBy(desc(formattedOutputs.createdAt))
    .get();
}

export function insertOutput(input: {
  entryId: string;
  userId: string;
  revision: number;
  platform: string;
  tone: string;
  title: string | null;
  body: string;
  hashtags: string[];
  warnings: string[];
  model: string;
  promptVersion: string;
  inputHash: string;
}) {
  const now = Date.now();
  const row = {
    id: randomUUID(),
    entryId: input.entryId,
    userId: input.userId,
    revision: input.revision,
    platform: input.platform,
    tone: input.tone,
    title: input.title,
    body: input.body,
    hashtagsJson: JSON.stringify(input.hashtags),
    warningsJson: JSON.stringify(input.warnings),
    editedBody: null,
    status: "ready",
    model: input.model,
    promptVersion: input.promptVersion,
    inputHash: input.inputHash,
    createdAt: now,
    updatedAt: now,
  };
  db.insert(formattedOutputs).values(row).run();
  return row;
}

export function getOutput(userId: string, id: string) {
  return db.select().from(formattedOutputs).where(and(eq(formattedOutputs.id, id), eq(formattedOutputs.userId, userId))).get();
}

export function setEditedBody(userId: string, id: string, editedBody: string) {
  const output = getOutput(userId, id);
  if (!output) return null;
  db.update(formattedOutputs).set({ editedBody, updatedAt: Date.now() }).where(eq(formattedOutputs.id, id)).run();
  return getOutput(userId, id)!;
}

export function listConnections(userId: string) {
  return db.select().from(platformConnections).where(eq(platformConnections.userId, userId)).all();
}

export function getConnection(userId: string, platform: string) {
  return db
    .select()
    .from(platformConnections)
    .where(and(eq(platformConnections.userId, userId), eq(platformConnections.platform, platform)))
    .get();
}

export function upsertConnection(input: {
  userId: string;
  platform: string;
  status: string;
  externalAccountId: string;
  externalAccountName: string;
  scopes: string[];
  token: string;
  accessExpiresAt: number;
}) {
  const secret = encryptString(input.token);
  const now = Date.now();
  const values = {
    id: randomUUID(),
    userId: input.userId,
    platform: input.platform,
    status: input.status,
    externalAccountId: input.externalAccountId,
    externalAccountName: input.externalAccountName,
    scopesJson: JSON.stringify(input.scopes),
    tokenCiphertext: secret.ciphertext,
    tokenNonce: secret.nonce,
    keyVersion: 1,
    accessExpiresAt: input.accessExpiresAt,
    connectedAt: now,
    lastUsedAt: null,
  };
  db.insert(platformConnections)
    .values(values)
    .onConflictDoUpdate({
      target: [platformConnections.userId, platformConnections.platform],
      set: {
        status: values.status,
        externalAccountId: values.externalAccountId,
        externalAccountName: values.externalAccountName,
        scopesJson: values.scopesJson,
        tokenCiphertext: values.tokenCiphertext,
        tokenNonce: values.tokenNonce,
        keyVersion: 1,
        accessExpiresAt: values.accessExpiresAt,
        connectedAt: now,
      },
    })
    .run();
  return getConnection(input.userId, input.platform)!;
}

export function readConnectionToken(row: ConnectionRow) {
  if (!row.tokenCiphertext || !row.tokenNonce) return null;
  return decryptString(row.tokenCiphertext, row.tokenNonce);
}

export function deleteConnection(userId: string, platform: string) {
  const row = getConnection(userId, platform);
  if (!row) return null;
  db.delete(platformConnections).where(eq(platformConnections.id, row.id)).run();
  return row;
}

export function markConnection(userId: string, platform: string, status: string) {
  db.update(platformConnections)
    .set({ status, lastUsedAt: Date.now() })
    .where(and(eq(platformConnections.userId, userId), eq(platformConnections.platform, platform)))
    .run();
}

export function saveOAuthState(input: { state: string; userId: string; platform: string; verifier: string; returnTo: string }) {
  const secret = encryptString(input.verifier);
  db.insert(oauthStates)
    .values({
      stateHash: sha256(input.state),
      userId: input.userId,
      platform: input.platform,
      verifierCiphertext: secret.ciphertext,
      verifierNonce: secret.nonce,
      returnTo: input.returnTo,
      expiresAt: Date.now() + 10 * 60 * 1000,
      usedAt: null,
    })
    .run();
}

export function consumeOAuthState(state: string) {
  const row = db.select().from(oauthStates).where(eq(oauthStates.stateHash, sha256(state))).get();
  if (!row || row.usedAt || row.expiresAt < Date.now()) return null;
  db.update(oauthStates).set({ usedAt: Date.now() }).where(eq(oauthStates.stateHash, row.stateHash)).run();
  return { ...row, verifier: decryptString(row.verifierCiphertext, row.verifierNonce) };
}

export function findPublishByKey(userId: string, key: string) {
  return db
    .select()
    .from(publishEvents)
    .where(and(eq(publishEvents.userId, userId), eq(publishEvents.idempotencyKey, key)))
    .get();
}

export function getPublishEvent(userId: string, id: string) {
  return db.select().from(publishEvents).where(and(eq(publishEvents.id, id), eq(publishEvents.userId, userId))).get();
}

export function insertPublishEvent(input: {
  userId: string;
  entryId: string;
  formattedOutputId: string;
  platform: string;
  idempotencyKey: string;
  status: string;
  externalPostId?: string | null;
  externalUrl?: string | null;
  errorCode?: string | null;
}) {
  const now = Date.now();
  const row = {
    id: randomUUID(),
    userId: input.userId,
    entryId: input.entryId,
    formattedOutputId: input.formattedOutputId,
    platform: input.platform,
    idempotencyKey: input.idempotencyKey,
    status: input.status,
    externalPostId: input.externalPostId ?? null,
    externalUrl: input.externalUrl ?? null,
    errorCode: input.errorCode ?? null,
    attempts: 1,
    createdAt: now,
    finishedAt: input.status === "succeeded" || input.status === "failed" ? now : null,
  };
  db.insert(publishEvents).values(row).run();
  return row;
}

export function dayKey(timeZone: string) {
  try {
    return new Intl.DateTimeFormat("en-CA", { timeZone, year: "numeric", month: "2-digit", day: "2-digit" }).format(new Date());
  } catch {
    return new Intl.DateTimeFormat("en-CA", { timeZone: "UTC", year: "numeric", month: "2-digit", day: "2-digit" }).format(new Date());
  }
}

export function secondsUntilTomorrow(timeZone: string) {
  const parts = new Intl.DateTimeFormat("en-US", {
    timeZone: timeZone || "UTC",
    hour: "numeric",
    minute: "numeric",
    second: "numeric",
    hourCycle: "h23",
  }).formatToParts(new Date());
  const hour = Number(parts.find((part) => part.type === "hour")?.value ?? 0);
  const minute = Number(parts.find((part) => part.type === "minute")?.value ?? 0);
  const second = Number(parts.find((part) => part.type === "second")?.value ?? 0);
  return Math.max(60, (23 - hour) * 3600 + (59 - minute) * 60 + (60 - second));
}

export function bumpUsage(userId: string, timeZone: string, field: "checks" | "formats" | "posts") {
  const day = dayKey(timeZone);
  const checks = field === "checks" ? 1 : 0;
  const formats = field === "formats" ? 1 : 0;
  const posts = field === "posts" ? 1 : 0;
  return rawGet<{ checks: number; formats: number; posts: number }>(
    `INSERT INTO usage_counters (user_id, day, checks, formats, posts)
     VALUES (?, ?, ?, ?, ?)
     ON CONFLICT(user_id, day) DO UPDATE SET ${field} = ${field} + 1
     RETURNING checks, formats, posts`,
    userId,
    day,
    checks,
    formats,
    posts,
  )!;
}

export function allEntriesForExport(userId: string) {
  return db
    .select()
    .from(entries)
    .where(and(eq(entries.userId, userId), isNull(entries.deletedAt)))
    .orderBy(desc(entries.updatedAt))
    .all();
}
