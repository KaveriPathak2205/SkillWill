import "server-only";

import JSZip from "jszip";
import { z } from "zod";
import { checkUnderstanding, formatUnderstanding } from "../analysis";
import {
  authorizeUrl,
  createPkce,
  exchangeLinkedInCode,
  publishLinkedIn,
  revokeLinkedIn,
  type TokenSet,
} from "../connectors";
import { createCode, hashPassword, randomToken, sha256, verifyPassword } from "../crypto";
import {
  addRevision,
  allEntriesForExport,
  bumpUsage,
  connectionStatus,
  consumeCode,
  consumeOAuthState,
  createEntry,
  createSession,
  createUser,
  dayKey,
  deleteConnection,
  deleteSession,
  deleteUser,
  deleteUserSessions,
  duplicateEntry,
  entryPublishes,
  findCachedCheck,
  findCachedOutput,
  findCode,
  findPublishByKey,
  flagsForRun,
  getConnection,
  getEntry,
  getCheckRun,
  getFlag,
  getOutput,
  getPublishEvent,
  getUserByEmail,
  getUserById,
  hitAttempt,
  historyMeta,
  insertCheckRun,
  insertFlags,
  insertOutput,
  insertPublishEvent,
  latestFlags,
  latestOutputs,
  listConnections,
  listSavedEntries,
  markConnection,
  publicConnection,
  publicEntry,
  publicFlag,
  publicOutput,
  readConnectionToken,
  saveCode,
  saveOAuthState,
  secondsUntilTomorrow,
  setEditedBody,
  setFlagState,
  softDeleteEntry,
  updateEntry,
  updateUser,
  upsertConnection,
} from "../db/queries";
import { persistDatabase, prepareDatabase } from "../db";
import {
  DEMO_CODE_COOKIE,
  RESET_CODE_COOKIE,
  SESSION_COOKIE,
  THEME_COOKIE,
  assertCsrf,
  clientIp,
  cookieOptions,
  currentSession,
  jsonError,
  jsonOk,
  publicUser,
  readJson,
  requireUser,
  safeReturnTo,
  sleep,
  sse,
} from "../http";
import { sendCodeEmail } from "../mail";
import { moderationMessage } from "../moderation";
import { isPlatformId, platformById, PLATFORMS, type PlatformId } from "../platforms";
import { markdownToHtml, slugify, weekLabel, wordCount } from "../text";
import { cookies } from "next/headers";

const emailSchema = z.string().trim().max(200).refine((value) => /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(value), "Enter a valid email.");
const passwordSchema = z.string().min(12, "Use at least 12 characters.").max(200);
const tones = ["professional", "casual", "storytelling"] as const;

export async function dispatch(req: Request, path: string[]) {
  await prepareDatabase();
  const route = path.join("/");
  const method = req.method;
  try {
    if (method === "GET" && route === "health") return jsonOk({ ok: true });
    if (method === "POST" && route === "auth/register") return register(req);
    if (method === "POST" && route === "auth/login") return login(req);
    if (method === "POST" && route === "auth/logout") return logout(req);
    if (method === "POST" && route === "auth/verify") return verify(req);
    if (method === "POST" && route === "auth/verify/resend") return resend(req);
    if (method === "POST" && route === "auth/verify/email") return changeEmail(req);
    if (method === "POST" && route === "auth/reset/request") return resetRequest(req);
    if (method === "POST" && route === "auth/reset/confirm") return resetConfirm(req);
    if (method === "GET" && route === "me") return me();
    if (method === "PATCH" && route === "me") return patchMe(req);
    if (method === "POST" && route === "me/export") return exportData(req);
    if (method === "POST" && route === "me/delete") return deleteAccount(req);
    if (method === "GET" && route === "platforms") return platforms();
    if (method === "POST" && route === "onboarding") return onboarding(req);
    if (method === "POST" && /^connections\/[^/]+\/start$/.test(route)) return startConnection(req, route.split("/")[1]!);
    if (method === "POST" && /^connections\/[^/]+\/demo$/.test(route)) return demoConnection(req, route.split("/")[1]!);
    if (method === "GET" && /^connections\/[^/]+\/callback$/.test(route)) return callbackConnection(req, route.split("/")[1]!);
    if (method === "DELETE" && /^connections\/[^/]+$/.test(route)) return removeConnection(req, route.split("/")[1]!);
    if (method === "GET" && route === "entries") return listEntries(req);
    if (method === "POST" && route === "entries") return postEntry(req);
    if (method === "GET" && /^entries\/[^/]+$/.test(route)) return readEntry(route.split("/")[1]!);
    if (method === "PATCH" && /^entries\/[^/]+$/.test(route)) return patchEntry(req, route.split("/")[1]!);
    if (method === "DELETE" && /^entries\/[^/]+$/.test(route)) return removeEntry(req, route.split("/")[1]!);
    if (method === "POST" && /^entries\/[^/]+\/duplicate$/.test(route)) return copyEntry(req, route.split("/")[2] ? route.split("/")[1]! : route.split("/")[1]!);
    if (method === "POST" && /^entries\/[^/]+\/check$/.test(route)) return checkEntry(req, route.split("/")[1]!);
    if (method === "POST" && /^entries\/[^/]+\/format$/.test(route)) return formatEntry(req, route.split("/")[1]!);
    if (method === "PATCH" && /^check-flags\/[^/]+$/.test(route)) return patchFlag(req, route.split("/")[1]!);
    if (method === "PATCH" && /^outputs\/[^/]+$/.test(route)) return patchOutput(req, route.split("/")[1]!);
    if (method === "GET" && /^outputs\/[^/]+\/export$/.test(route)) return exportOutput(req, route.split("/")[1]!);
    if (method === "POST" && /^outputs\/[^/]+\/publish$/.test(route)) return publishOutput(req, route.split("/")[1]!);
    if (method === "GET" && /^publish-events\/[^/]+$/.test(route)) return readPublish(route.split("/")[1]!);
    return jsonError("not_found", "That action is not available.", 404);
  } catch (error) {
    console.error(error instanceof Error ? error.name : "internal");
    return jsonError("internal", "Something broke on our side.", 500);
  } finally {
    await persistDatabase();
  }
}

async function setSession(userId: string, theme?: string | null) {
  const token = randomToken();
  createSession(userId, token);
  const jar = await cookies();
  jar.set(SESSION_COOKIE, token, cookieOptions(60 * 60 * 24 * 30));
  if (theme === "dark" || theme === "light") jar.set(THEME_COOKIE, theme, { ...cookieOptions(60 * 60 * 24 * 365), httpOnly: false });
}

async function register(req: Request) {
  const csrf = await assertCsrf(req);
  if (csrf) return csrf;
  const parsed = z.object({
    name: z.string().trim().min(1, "Enter your name.").max(80),
    email: emailSchema,
    password: passwordSchema,
    adult: z.boolean().refine((value) => value, "SkillLoop is for adults 18 and older."),
  }).safeParse(await readJson(req));
  if (!parsed.success) return jsonError("validation_failed", parsed.error.issues[0]?.message || "Check the form and try again.", 422);
  const ip = clientIp(req);
  if (hitAttempt(`register:${ip}`, 60 * 60 * 1000) > 5) return jsonError("rate_limited", "Too many accounts were created from here. Try again later.", 429, { retry_after: 3600 });
  const email = parsed.data.email.toLowerCase();
  if (getUserByEmail(email)) return jsonError("email_taken", "An account with that email already exists.", 409);
  const user = createUser({ displayName: parsed.data.name, email, passwordHash: await hashPassword(parsed.data.password) });
  await setSession(user.id);
  const code = createCode();
  saveCode(user.id, "verify", code, 24 * 60 * 60 * 1000);
  const delivered = await sendCodeEmail(email, "verify", code);
  const jar = await cookies();
  if (delivered) jar.set(DEMO_CODE_COOKIE, "", { ...cookieOptions(0), path: "/verify" });
  else jar.set(DEMO_CODE_COOKIE, code, { ...cookieOptions(60 * 15), path: "/verify" });
  return jsonOk({ status: "verification_sent", demo: !delivered }, 201);
}

async function login(req: Request) {
  const csrf = await assertCsrf(req);
  if (csrf) return csrf;
  const parsed = z.object({ email: emailSchema, password: z.string().min(1).max(200) }).safeParse(await readJson(req));
  if (!parsed.success) return jsonError("validation_failed", "Enter your email and password.", 422);
  const email = parsed.data.email.toLowerCase();
  const ip = clientIp(req);
  const attempts = Math.max(hitAttempt(`login:${email}`, 15 * 60 * 1000), hitAttempt(`login-ip:${ip}`, 15 * 60 * 1000));
  if (attempts > 5) await sleep(Math.min(2 ** (attempts - 5), 8) * 250);
  const user = getUserByEmail(email);
  const matches = user ? await verifyPassword(parsed.data.password, user.passwordHash) : false;
  if (!user || !matches || user.deletedAt) return jsonError("unauthenticated", "Email or password is incorrect.", 401);
  await setSession(user.id, user.theme);
  return jsonOk({ user: publicUser(user) });
}

async function logout(req: Request) {
  const csrf = await assertCsrf(req);
  if (csrf) return csrf;
  const current = await currentSession();
  if (current) deleteSession(current.token);
  const jar = await cookies();
  jar.delete(SESSION_COOKIE);
  return new Response(null, { status: 204 });
}

async function verify(req: Request) {
  const csrf = await assertCsrf(req);
  if (csrf) return csrf;
  const auth = await requireUser(false);
  if ("error" in auth) return auth.error;
  const parsed = z.object({ code: z.string().trim().min(4).max(20) }).safeParse(await readJson(req));
  if (!parsed.success) return jsonError("validation_failed", "Enter the verification code.", 422);
  const row = findCode("verify", parsed.data.code.replace(/\s+/g, ""));
  if (!row || row.userId !== auth.user.id) return jsonError("validation_failed", "That code is invalid or expired.", 422);
  consumeCode(row.id);
  updateUser(auth.user.id, { emailVerifiedAt: Date.now() });
  const jar = await cookies();
  jar.set(DEMO_CODE_COOKIE, "", { ...cookieOptions(0), path: "/verify" });
  return jsonOk({ verified: true });
}

async function resend(req: Request) {
  const csrf = await assertCsrf(req);
  if (csrf) return csrf;
  const auth = await requireUser(false);
  if ("error" in auth) return auth.error;
  if (auth.user.emailVerifiedAt) return jsonOk({ status: "already_verified" });
  if (hitAttempt(`resend-min:${auth.user.id}`, 60 * 1000) > 1) return jsonError("rate_limited", "Wait a minute before sending another code.", 429, { retry_after: 60 });
  if (hitAttempt(`resend-hour:${auth.user.id}`, 60 * 60 * 1000) > 5) return jsonError("rate_limited", "Too many codes were sent. Try again later.", 429, { retry_after: 3600 });
  const code = createCode();
  saveCode(auth.user.id, "verify", code, 24 * 60 * 60 * 1000);
  const delivered = await sendCodeEmail(auth.user.email, "verify", code);
  const jar = await cookies();
  if (delivered) jar.set(DEMO_CODE_COOKIE, "", { ...cookieOptions(0), path: "/verify" });
  else jar.set(DEMO_CODE_COOKIE, code, { ...cookieOptions(60 * 15), path: "/verify" });
  return jsonOk({ status: "verification_sent", demo: !delivered }, 202);
}

async function changeEmail(req: Request) {
  const csrf = await assertCsrf(req);
  if (csrf) return csrf;
  const auth = await requireUser(false);
  if ("error" in auth) return auth.error;
  if (auth.user.emailVerifiedAt) return jsonError("validation_failed", "Email is already verified.", 422);
  const parsed = z.object({ email: emailSchema }).safeParse(await readJson(req));
  if (!parsed.success) return jsonError("validation_failed", "Enter a valid email.", 422);
  const email = parsed.data.email.toLowerCase();
  const existing = getUserByEmail(email);
  if (existing && existing.id !== auth.user.id) return jsonError("email_taken", "An account with that email already exists.", 409);
  updateUser(auth.user.id, { email });
  const code = createCode();
  saveCode(auth.user.id, "verify", code, 24 * 60 * 60 * 1000);
  const delivered = await sendCodeEmail(email, "verify", code);
  const jar = await cookies();
  if (delivered) jar.set(DEMO_CODE_COOKIE, "", { ...cookieOptions(0), path: "/verify" });
  else jar.set(DEMO_CODE_COOKIE, code, { ...cookieOptions(60 * 15), path: "/verify" });
  return jsonOk({ email, demo: !delivered });
}

async function resetRequest(req: Request) {
  const csrf = await assertCsrf(req);
  if (csrf) return csrf;
  if (hitAttempt(`reset:${clientIp(req)}`, 60 * 60 * 1000) > 5) return jsonError("rate_limited", "Too many reset requests. Try again later.", 429, { retry_after: 3600 });
  const parsed = z.object({ email: emailSchema }).safeParse(await readJson(req));
  const jar = await cookies();
  jar.set(RESET_CODE_COOKIE, "", { ...cookieOptions(0), path: "/reset" });
  if (parsed.success) {
    const user = getUserByEmail(parsed.data.email.toLowerCase());
    if (user && !user.deletedAt) {
      const code = createCode();
      saveCode(user.id, "reset", code, 60 * 60 * 1000);
      const delivered = await sendCodeEmail(user.email, "reset", code);
      if (!delivered) jar.set(RESET_CODE_COOKIE, code, { ...cookieOptions(60 * 15), path: "/reset" });
    }
  }
  return jsonOk({ status: "accepted" }, 202);
}

async function resetConfirm(req: Request) {
  const csrf = await assertCsrf(req);
  if (csrf) return csrf;
  const parsed = z.object({ code: z.string().trim().min(4).max(20), password: passwordSchema }).safeParse(await readJson(req));
  if (!parsed.success) return jsonError("validation_failed", parsed.error.issues[0]?.message || "Enter the code and a new password.", 422);
  const row = findCode("reset", parsed.data.code.replace(/\s+/g, ""));
  if (!row) return jsonError("validation_failed", "That code is invalid or expired.", 400);
  consumeCode(row.id);
  updateUser(row.userId, { passwordHash: await hashPassword(parsed.data.password) });
  deleteUserSessions(row.userId);
  const jar = await cookies();
  jar.delete(SESSION_COOKIE);
  jar.set(RESET_CODE_COOKIE, "", { ...cookieOptions(0), path: "/reset" });
  return new Response(null, { status: 204 });
}

async function me() {
  const auth = await requireUser(true);
  if ("error" in auth) return auth.error;
  return jsonOk({ user: publicUser(auth.user), connections: listConnections(auth.user.id).map(publicConnection) });
}

async function patchMe(req: Request) {
  const csrf = await assertCsrf(req);
  if (csrf) return csrf;
  const auth = await requireUser(true);
  if ("error" in auth) return auth.error;
  const parsed = z.object({
    displayName: z.string().trim().min(1).max(80).optional(),
    theme: z.enum(["dark", "light", "system"]).optional(),
    reduceMotion: z.boolean().optional(),
    timezone: z.string().min(1).max(80).optional(),
  }).safeParse(await readJson(req));
  if (!parsed.success) return jsonError("validation_failed", "Check the profile fields and try again.", 422);
  if (parsed.data.timezone) {
    try {
      dayKey(parsed.data.timezone);
    } catch {
      return jsonError("validation_failed", "That time zone is not recognized.", 422);
    }
  }
  const user = updateUser(auth.user.id, {
    displayName: parsed.data.displayName,
    theme: parsed.data.theme,
    reduceMotion: parsed.data.reduceMotion === undefined ? undefined : parsed.data.reduceMotion ? 1 : 0,
    timezone: parsed.data.timezone,
  });
  if (parsed.data.theme === "dark" || parsed.data.theme === "light") {
    const jar = await cookies();
    jar.set(THEME_COOKIE, parsed.data.theme, { ...cookieOptions(60 * 60 * 24 * 365), httpOnly: false });
  }
  return jsonOk({ user: publicUser(user!) });
}

async function exportData(req: Request) {
  const csrf = await assertCsrf(req);
  if (csrf) return csrf;
  const auth = await requireUser(true);
  if ("error" in auth) return auth.error;
  const parsed = z.object({ password: z.string().min(1) }).safeParse(await readJson(req));
  if (!parsed.success || !(await verifyPassword(parsed.data?.password ?? "", auth.user.passwordHash))) {
    return jsonError("validation_failed", "Enter your current password to export.", 422);
  }
  const zip = new JSZip();
  for (const entry of allEntriesForExport(auth.user.id)) {
    const name = `${entry.isoYear}-W${String(entry.isoWeek).padStart(2, "0")}-${slugify(entry.title || "untitled")}.md`;
    zip.file(name, `# ${entry.title || "Untitled"}\n\n${entry.body}\n\n---\n${weekLabel(entry.isoYear, entry.isoWeek)}\n`);
  }
  if (!Object.keys(zip.files).length) zip.file("empty.md", "# SkillLoop\n\nNo entries yet.\n");
  const buffer = await zip.generateAsync({ type: "nodebuffer" });
  return new Response(new Uint8Array(buffer), {
    headers: {
      "content-type": "application/zip",
      "content-disposition": "attachment; filename=\"skillloop-export.zip\"",
    },
  });
}

async function deleteAccount(req: Request) {
  const csrf = await assertCsrf(req);
  if (csrf) return csrf;
  const auth = await requireUser(true);
  if ("error" in auth) return auth.error;
  const parsed = z.object({ password: z.string().min(1), confirm: z.literal("delete") }).safeParse(await readJson(req));
  if (!parsed.success || !(await verifyPassword(parsed.data?.password ?? "", auth.user.passwordHash))) {
    return jsonError("validation_failed", "Enter your password and type delete to confirm.", 422);
  }
  deleteUser(auth.user.id);
  const jar = await cookies();
  jar.delete(SESSION_COOKIE);
  return jsonOk({ deleted: true });
}

async function platforms() {
  const auth = await requireUser(true);
  if ("error" in auth) return auth.error;
  const connections = new Map(listConnections(auth.user.id).map((row) => [row.platform, row]));
  return jsonOk({
    platforms: PLATFORMS.map((platform) => {
      const row = connections.get(platform.id);
      return {
        ...platform,
        status: row ? connectionStatus(row) : "not_connected",
        accountName: row?.externalAccountName ?? null,
      };
    }),
  });
}

async function onboarding(req: Request) {
  const csrf = await assertCsrf(req);
  if (csrf) return csrf;
  const auth = await requireUser(true);
  if ("error" in auth) return auth.error;
  const parsed = z.object({
    action: z.enum(["select", "skip", "finish"]),
    platforms: z.array(z.string()).optional(),
  }).safeParse(await readJson(req));
  if (!parsed.success) return jsonError("validation_failed", "Choose at least one platform, or skip.", 422);
  if (parsed.data.action === "skip" || parsed.data.action === "finish") {
    updateUser(auth.user.id, { onboardedAt: Date.now(), pendingPlatforms: null });
    return jsonOk({ next: "/app" });
  }
  const selected = [...new Set((parsed.data.platforms ?? []).filter((id) => platformById(id)?.capability !== "coming_soon"))];
  updateUser(auth.user.id, { pendingPlatforms: JSON.stringify(selected) });
  if (selected.includes("linkedin")) return jsonOk({ next: "/onboarding/connect" });
  updateUser(auth.user.id, { onboardedAt: Date.now() });
  return jsonOk({ next: "/app" });
}

async function startConnection(req: Request, platform: string) {
  const csrf = await assertCsrf(req);
  if (csrf) return csrf;
  const auth = await requireUser(true);
  if ("error" in auth) return auth.error;
  if (platform !== "linkedin" || !isPlatformId(platform) || platformById(platform)?.capability !== "direct_post") {
    return jsonError("validation_failed", "That platform does not connect with a login in this version.", 400);
  }
  const existing = getConnection(auth.user.id, platform);
  if (existing && connectionStatus(existing) === "connected") return jsonError("conflict", "LinkedIn is already connected.", 409);
  const parsed = z.object({ returnTo: z.string().optional() }).safeParse(await readJson(req));
  const returnTo = safeReturnTo(parsed.success ? parsed.data.returnTo : undefined, "/onboarding/connect");
  const { verifier, challenge } = createPkce();
  const state = randomToken();
  saveOAuthState({ state, userId: auth.user.id, platform, verifier, returnTo });
  return jsonOk({ authorizeUrl: authorizeUrl(platform, state, challenge) });
}

async function demoConnection(req: Request, platform: string) {
  const csrf = await assertCsrf(req);
  if (csrf) return csrf;
  const auth = await requireUser(true);
  if ("error" in auth) return auth.error;
  if (platform !== "linkedin") return jsonError("validation_failed", "Demo connect is only for LinkedIn.", 400);
  const parsed = z.object({ state: z.string().min(10) }).safeParse(await readJson(req));
  if (!parsed.success) return jsonError("validation_failed", "The connect session expired. Try again.", 400);
  const state = consumeOAuthState(parsed.data.state);
  if (!state || state.userId !== auth.user.id || state.platform !== "linkedin") {
    return jsonError("validation_failed", "The connect session expired. Try again.", 400);
  }
  const row = upsertConnection({
    userId: auth.user.id,
    platform: "linkedin",
    status: "connected",
    externalAccountId: `demo:${auth.user.id}`,
    externalAccountName: auth.user.displayName,
    scopes: ["demo"],
    token: JSON.stringify({ accessToken: "demo", demo: true }),
    accessExpiresAt: Date.now() + 60 * 24 * 60 * 60 * 1000,
  });
  const next = new URL(state.returnTo, "http://localhost");
  next.searchParams.set("result", "connected");
  next.searchParams.set("name", row.externalAccountName || auth.user.displayName);
  return jsonOk({ redirect: `${next.pathname}${next.search}` });
}

async function callbackConnection(req: Request, platform: string) {
  if (platform !== "linkedin") return Response.redirect(new URL("/app?panel=profile&result=error", req.url));
  const url = new URL(req.url);
  const stateValue = url.searchParams.get("state") || "";
  const code = url.searchParams.get("code") || "";
  const state = stateValue ? consumeOAuthState(stateValue) : null;
  const destination = new URL(state?.returnTo || "/app?panel=profile", req.url);
  if (!state || !code || state.platform !== "linkedin") {
    destination.searchParams.set("result", url.searchParams.get("error") === "user_cancelled_authorize" ? "cancelled" : "error");
    return Response.redirect(destination);
  }
  const user = getUserById(state.userId);
  if (!user) return Response.redirect(new URL("/login", req.url));
  try {
    const token = await exchangeLinkedInCode(code, state.verifier);
    upsertConnection({
      userId: user.id,
      platform: "linkedin",
      status: "connected",
      externalAccountId: token.memberId || "",
      externalAccountName: token.name,
      scopes: ["openid", "profile", "w_member_social"],
      token: JSON.stringify({ accessToken: token.accessToken, memberId: token.memberId, demo: false }),
      accessExpiresAt: token.expiresAt,
    });
    destination.searchParams.set("result", "connected");
    destination.searchParams.set("name", token.name);
  } catch {
    destination.searchParams.set("result", "error");
  }
  return Response.redirect(destination);
}

async function removeConnection(req: Request, platform: string) {
  const csrf = await assertCsrf(req);
  if (csrf) return csrf;
  const auth = await requireUser(true);
  if ("error" in auth) return auth.error;
  const row = deleteConnection(auth.user.id, platform);
  if (!row) return jsonError("not_found", "That platform is not connected.", 404);
  const token = readConnectionToken(row);
  if (token) {
    try {
      const parsed = JSON.parse(token) as TokenSet;
      if (!parsed.demo && parsed.accessToken) await revokeLinkedIn(parsed.accessToken);
    } catch {
      // The local connection is already removed.
    }
  }
  return new Response(null, { status: 204 });
}

async function listEntries(req: Request) {
  const auth = await requireUser(true);
  if ("error" in auth) return auth.error;
  const query = new URL(req.url).searchParams.get("query") ?? undefined;
  const items = listSavedEntries(auth.user.id, query);
  const meta = historyMeta(auth.user.id, items.map((item) => item.id));
  return jsonOk({
    items: items.map((item) => ({ ...publicEntry(item), platforms: meta.get(item.id) ?? [] })),
    next_cursor: null,
  });
}

async function postEntry(req: Request) {
  const csrf = await assertCsrf(req);
  if (csrf) return csrf;
  const auth = await requireUser(true);
  if ("error" in auth) return auth.error;
  const parsed = z.object({
    title: z.string().trim().max(120).optional(),
    body: z.string().max(60000).optional(),
    isoYear: z.number().int().min(2000).max(2100).optional(),
    isoWeek: z.number().int().min(1).max(53).optional(),
  }).safeParse(await readJson(req));
  if (!parsed.success) return jsonError("validation_failed", "The entry could not be created.", 422);
  const entry = createEntry(auth.user.id, parsed.data);
  return jsonOk({ entry: publicEntry(entry) }, 201);
}

async function readEntry(id: string) {
  const auth = await requireUser(true);
  if ("error" in auth) return auth.error;
  const entry = getEntry(auth.user.id, id);
  if (!entry) return jsonError("not_found", "That entry is not available.", 404);
  return jsonOk({
    entry: publicEntry(entry),
    flags: latestFlags(auth.user.id, id).map(publicFlag),
    outputs: latestOutputs(auth.user.id, id).map(publicOutput),
    publishes: entryPublishes(auth.user.id, id).map((item) => ({
      id: item.id,
      platform: item.platform,
      status: item.status,
      externalUrl: item.externalUrl,
    })),
  });
}

async function patchEntry(req: Request, id: string) {
  const csrf = await assertCsrf(req);
  if (csrf) return csrf;
  const auth = await requireUser(true);
  if ("error" in auth) return auth.error;
  if (hitAttempt(`save:${auth.user.id}`, 60 * 1000) > 60) return jsonError("rate_limited", "Too many saves. Wait a moment.", 429, { retry_after: 10 });
  const parsed = z.object({
    title: z.string().max(120).nullable().optional(),
    body: z.string().max(70000).optional(),
    revision: z.number().int(),
    isoYear: z.number().int().min(2000).max(2100).optional(),
    isoWeek: z.number().int().min(1).max(53).optional(),
  }).safeParse(await readJson(req));
  if (!parsed.success) return jsonError("validation_failed", "The note could not be saved.", 422);
  const result = updateEntry(auth.user.id, id, parsed.data);
  if ("error" in result && result.error === "not_found") return jsonError("not_found", "That entry is not available.", 404);
  if ("error" in result && result.error === "stale") return jsonError("stale_revision", "This note changed in another tab.", 409, { revision: result.revision });
  if ("error" in result && result.error === "too_large") return jsonError("payload_too_large", "This note is too long.", 413);
  if ("error" in result) return jsonError("validation_failed", result.message || "The note could not be saved.", 422);
  return jsonOk({ entry: publicEntry(result.entry), revision: result.entry.revision, saved_at: result.entry.updatedAt });
}

async function removeEntry(req: Request, id: string) {
  const csrf = await assertCsrf(req);
  if (csrf) return csrf;
  const auth = await requireUser(true);
  if ("error" in auth) return auth.error;
  if (!softDeleteEntry(auth.user.id, id)) return jsonError("not_found", "That entry is not available.", 404);
  return new Response(null, { status: 204 });
}

async function copyEntry(req: Request, id: string) {
  const csrf = await assertCsrf(req);
  if (csrf) return csrf;
  const auth = await requireUser(true);
  if ("error" in auth) return auth.error;
  const entry = duplicateEntry(auth.user.id, id);
  if (!entry) return jsonError("not_found", "That entry is not available.", 404);
  return jsonOk({ entry: publicEntry(entry) }, 201);
}

async function checkEntry(req: Request, id: string) {
  const csrf = await assertCsrf(req);
  if (csrf) return csrf;
  const auth = await requireUser(true);
  if ("error" in auth) return auth.error;
  const parsed = z.object({ revision: z.number().int() }).safeParse(await readJson(req));
  if (!parsed.success) return jsonError("validation_failed", "Save the note before checking it.", 422);
  const entry = getEntry(auth.user.id, id);
  if (!entry) return jsonError("not_found", "That entry is not available.", 404);
  if (entry.revision !== parsed.data.revision) return jsonError("stale_revision", "This note changed in another tab.", 409, { revision: entry.revision });
  if (!entry.title?.trim()) return jsonError("validation_failed", "Add a title before checking.", 422);
  if (entry.body.trim().length < 50) return jsonError("validation_failed", "Write at least 50 characters.", 422);
  if (wordCount(entry.body) > 6000) return jsonError("validation_failed", "This note is over 6,000 words.", 422);
  const refused = moderationMessage(entry.body);
  if (refused) return jsonError("moderation_refused", refused, 451);
  if (hitAttempt(`check-min:${auth.user.id}`, 60 * 1000) > 3) return jsonError("rate_limited", "Wait a moment before checking again.", 429, { retry_after: 20 });
  const usage = bumpUsage(auth.user.id, auth.user.timezone, "checks");
  if (usage.checks > 20) return jsonError("rate_limited", "Daily check limit reached (20).", 429, { retry_after: secondsUntilTomorrow(auth.user.timezone), scope: "daily" });
  addRevision(entry.id, auth.user.id, entry.revision, entry.body);
  const inputHash = sha256(`${entry.title}\n${entry.body}`);
  return sse(async (send) => {
    send("status", { phase: "analysing" });
    const promptVersion = process.env.ANTHROPIC_API_KEY ? "claude-check-1" : "demo-check-1";
    const cached = findCachedCheck(auth.user.id, inputHash, promptVersion);
    let flags = cached ? flagsForRun(auth.user.id, cached.id).map(publicFlag) : [];
    let model = cached?.model || "demo";
    if (!cached) {
      const result = await checkUnderstanding({ title: entry.title || "", body: entry.body });
      model = result.model;
      const run = insertCheckRun({
        entryId: entry.id,
        userId: auth.user.id,
        revision: entry.revision,
        status: "succeeded",
        model: result.model,
        promptVersion: result.promptVersion,
        inputHash,
      });
      flags = insertFlags(auth.user.id, run.id, result.flags).map(publicFlag);
    } else {
      const run = insertCheckRun({
        entryId: entry.id,
        userId: auth.user.id,
        revision: entry.revision,
        status: "succeeded",
        model: cached.model,
        promptVersion: cached.promptVersion,
        inputHash,
      });
      const drafts = flagsForRun(auth.user.id, cached.id).map((flag) => ({
        quote: flag.quote,
        startOffset: flag.startOffset,
        endOffset: flag.endOffset,
        issue: flag.issue,
        correction: flag.correction,
        confidence: flag.confidence,
        sources: publicFlag(flag).sources,
      }));
      flags = insertFlags(auth.user.id, run.id, drafts).map(publicFlag);
    }
    for (const flag of flags) {
      send("flag", flag);
      await sleep(cached ? 20 : 80);
    }
    send("done", { run_id: flags[0]?.id ?? inputHash, model, usage: { checks: usage.checks } });
  });
}

async function formatEntry(req: Request, id: string) {
  const csrf = await assertCsrf(req);
  if (csrf) return csrf;
  const auth = await requireUser(true);
  if ("error" in auth) return auth.error;
  const parsed = z.object({
    platform: z.enum(["linkedin", "blog", "substack"]),
    tone: z.enum(tones).default("professional"),
    revision: z.number().int(),
  }).safeParse(await readJson(req));
  if (!parsed.success) return jsonError("validation_failed", "Choose a platform and try again.", 422);
  const entry = getEntry(auth.user.id, id);
  if (!entry) return jsonError("not_found", "That entry is not available.", 404);
  if (entry.revision !== parsed.data.revision) return jsonError("stale_revision", "This note changed in another tab.", 409, { revision: entry.revision });
  if (!entry.title?.trim()) return jsonError("validation_failed", "Add a title before formatting.", 422);
  if (entry.body.trim().length < 50) return jsonError("validation_failed", "Write at least 50 characters.", 422);
  const refused = moderationMessage(entry.body);
  if (refused) return jsonError("moderation_refused", refused, 451);
  if (hitAttempt(`format-min:${auth.user.id}`, 60 * 1000) > 6) return jsonError("rate_limited", "Wait a moment before formatting again.", 429, { retry_after: 15 });
  const usage = bumpUsage(auth.user.id, auth.user.timezone, "formats");
  if (usage.formats > 60) return jsonError("rate_limited", "Daily format limit reached (60).", 429, { retry_after: secondsUntilTomorrow(auth.user.timezone), scope: "daily" });
  addRevision(entry.id, auth.user.id, entry.revision, entry.body);
  const promptVersion = process.env.ANTHROPIC_API_KEY ? "claude-format-1" : "demo-format-1";
  const inputHash = sha256(`${entry.title}\n${entry.body}\n${parsed.data.platform}\n${parsed.data.tone}\n${promptVersion}`);
  return sse(async (send) => {
    send("status", { phase: "formatting" });
    const cached = findCachedOutput(auth.user.id, inputHash, promptVersion);
    const draft = cached
      ? {
          title: cached.title || entry.title || "",
          body: cached.body,
          hashtags: publicOutput(cached).hashtags,
          warnings: publicOutput(cached).warnings,
          model: cached.model,
          promptVersion: cached.promptVersion,
        }
      : await formatUnderstanding({ title: entry.title || "", body: entry.body, platform: parsed.data.platform as PlatformId, tone: parsed.data.tone });
    const row = insertOutput({
      entryId: entry.id,
      userId: auth.user.id,
      revision: entry.revision,
      platform: parsed.data.platform,
      tone: parsed.data.tone,
      title: draft.title,
      body: draft.body,
      hashtags: draft.hashtags,
      warnings: draft.warnings,
      model: draft.model,
      promptVersion: draft.promptVersion,
      inputHash,
    });
    const chunk = 48;
    for (let index = 0; index < draft.body.length; index += chunk) {
      send("token", { text: draft.body.slice(index, index + chunk) });
      await sleep(cached ? 12 : 28);
    }
    send("done", { output: publicOutput(row), usage: { formats: usage.formats } });
  });
}

async function patchFlag(req: Request, id: string) {
  const csrf = await assertCsrf(req);
  if (csrf) return csrf;
  const auth = await requireUser(true);
  if ("error" in auth) return auth.error;
  const parsed = z.object({ state: z.enum(["accepted", "dismissed"]) }).safeParse(await readJson(req));
  if (!parsed.success) return jsonError("validation_failed", "That flag could not be updated.", 422);
  const flag = getFlag(auth.user.id, id);
  if (!flag) return jsonError("not_found", "That flag is not available.", 404);
  let entryUpdate: { body: string; revision: number } | null = null;
  if (parsed.data.state === "accepted" && flag.correction) {
    const run = getCheckRun(auth.user.id, flag.checkRunId);
    const owned = run ? getEntry(auth.user.id, run.entryId) : null;
    if (owned?.body.includes(flag.quote)) {
      const updated = updateEntry(auth.user.id, owned.id, {
        body: owned.body.replace(flag.quote, flag.correction),
        revision: owned.revision,
      });
      if ("entry" in updated && updated.entry) entryUpdate = { body: updated.entry.body, revision: updated.entry.revision };
    }
  }
  const updated = setFlagState(auth.user.id, id, parsed.data.state);
  return jsonOk({ flag: publicFlag(updated!), entry: entryUpdate });
}

async function patchOutput(req: Request, id: string) {
  const csrf = await assertCsrf(req);
  if (csrf) return csrf;
  const auth = await requireUser(true);
  if ("error" in auth) return auth.error;
  const parsed = z.object({ editedBody: z.string().max(60000) }).safeParse(await readJson(req));
  if (!parsed.success) return jsonError("payload_too_large", "That draft is too long.", 413);
  const output = setEditedBody(auth.user.id, id, parsed.data!.editedBody);
  if (!output) return jsonError("not_found", "That draft is not available.", 404);
  return jsonOk({ output: publicOutput(output) });
}

async function exportOutput(req: Request, id: string) {
  const auth = await requireUser(true);
  if ("error" in auth) return auth.error;
  const output = getOutput(auth.user.id, id);
  if (!output) return jsonError("not_found", "That draft is not available.", 404);
  const format = new URL(req.url).searchParams.get("format") || "md";
  const text = output.editedBody ?? output.body;
  if (format === "html") {
    return new Response(markdownToHtml(text), {
      headers: { "content-type": "text/html; charset=utf-8", "content-disposition": "attachment; filename=\"skillloop.html\"" },
    });
  }
  if (format === "txt") {
    return new Response(text, {
      headers: { "content-type": "text/plain; charset=utf-8", "content-disposition": "attachment; filename=\"skillloop.txt\"" },
    });
  }
  const markdown = output.platform === "linkedin" ? text : text;
  return new Response(markdown, {
    headers: { "content-type": "text/markdown; charset=utf-8", "content-disposition": "attachment; filename=\"skillloop.md\"" },
  });
}

async function publishOutput(req: Request, id: string) {
  const csrf = await assertCsrf(req);
  if (csrf) return csrf;
  const auth = await requireUser(true);
  if ("error" in auth) return auth.error;
  const parsed = z.object({ idempotencyKey: z.string().uuid() }).safeParse(await readJson(req));
  if (!parsed.success) return jsonError("validation_failed", "The post could not be confirmed.", 422);
  const existing = findPublishByKey(auth.user.id, parsed.data.idempotencyKey);
  if (existing) return jsonOk({ publishEvent: publicPublish(existing) });
  const output = getOutput(auth.user.id, id);
  if (!output) return jsonError("not_found", "That draft is not available.", 404);
  if (output.platform !== "linkedin") return jsonError("validation_failed", "This platform is copy and export only.", 422);
  const text = output.editedBody ?? output.body;
  const limit = platformById("linkedin")!.limit;
  if (text.length > limit) return jsonError("validation_failed", "The LinkedIn draft is over 3,000 characters.", 422);
  const connection = getConnection(auth.user.id, "linkedin");
  if (!connection || connectionStatus(connection) === "needs_reauth") return jsonError("needs_reauth", "Reconnect LinkedIn before posting.", 409);
  const usage = bumpUsage(auth.user.id, auth.user.timezone, "posts");
  if (usage.posts > 10) return jsonError("rate_limited", "Daily post limit reached (10).", 429, { retry_after: secondsUntilTomorrow(auth.user.timezone), scope: "daily" });
  let token: TokenSet = { accessToken: "demo", demo: true };
  const stored = readConnectionToken(connection);
  if (stored) {
    try {
      token = JSON.parse(stored) as TokenSet;
    } catch {
      token = { accessToken: "demo", demo: true };
    }
  }
  try {
    const result = await publishLinkedIn(token, text);
    markConnection(auth.user.id, "linkedin", "connected");
    const event = insertPublishEvent({
      userId: auth.user.id,
      entryId: output.entryId,
      formattedOutputId: output.id,
      platform: "linkedin",
      idempotencyKey: parsed.data.idempotencyKey,
      status: "succeeded",
      externalPostId: result.externalPostId,
      externalUrl: result.externalUrl,
    });
    return jsonOk({ publishEvent: { ...publicPublish(event), demo: result.demo } });
  } catch (error) {
    if (error instanceof Error && error.message === "needs_reauth") {
      markConnection(auth.user.id, "linkedin", "needs_reauth");
      return jsonError("needs_reauth", "Reconnect LinkedIn before posting.", 409);
    }
    const event = insertPublishEvent({
      userId: auth.user.id,
      entryId: output.entryId,
      formattedOutputId: output.id,
      platform: "linkedin",
      idempotencyKey: parsed.data.idempotencyKey,
      status: "failed",
      errorCode: "upstream_unavailable",
    });
    return jsonOk({ publishEvent: publicPublish(event) });
  }
}

function publicPublish(event: { id: string; status: string; externalUrl: string | null; platform: string; errorCode: string | null }) {
  return { id: event.id, status: event.status, externalUrl: event.externalUrl, platform: event.platform, errorCode: event.errorCode };
}

async function readPublish(id: string) {
  const auth = await requireUser(true);
  if ("error" in auth) return auth.error;
  const event = getPublishEvent(auth.user.id, id);
  if (!event) return jsonError("not_found", "That post is not available.", 404);
  return jsonOk({ publishEvent: publicPublish(event) });
}
