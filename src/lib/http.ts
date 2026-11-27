import "server-only";

import { cookies } from "next/headers";
import { randomUUID } from "node:crypto";
import { safeEqual } from "./crypto";
import { prepareDatabase } from "./db";
import { findSession, getUserById, type Profile } from "./db/queries";

export const SESSION_COOKIE = "sl_session";
export const CSRF_COOKIE = "sl_csrf";
export const THEME_COOKIE = "sl_theme";
export const DEMO_CODE_COOKIE = "sl_demo_code";
export const RESET_CODE_COOKIE = "sl_reset_code";

export function jsonError(code: string, message: string, status: number, extra?: Record<string, unknown>) {
  const headers = new Headers();
  if (extra?.retry_after) headers.set("retry-after", String(extra.retry_after));
  return Response.json(
    { error: { code, message, retryable: status >= 500 || status === 429, request_id: randomUUID(), ...extra } },
    { status, headers },
  );
}

export function jsonOk(data: unknown, status = 200) {
  return Response.json(data, { status });
}

export async function readJson(req: Request) {
  try {
    return (await req.json()) as unknown;
  } catch {
    return null;
  }
}

export function clientIp(req: Request) {
  const forwarded = req.headers.get("x-forwarded-for");
  if (forwarded) return forwarded.split(",")[0]!.trim().slice(0, 80);
  return "local";
}

export async function cookieJar() {
  return cookies();
}

export function cookieOptions(maxAge: number) {
  return {
    httpOnly: true,
    sameSite: "lax" as const,
    secure: process.env.NODE_ENV === "production",
    path: "/",
    maxAge,
  };
}

export async function verifyCsrf(req: Request) {
  const jar = await cookies();
  const cookie = jar.get(CSRF_COOKIE)?.value ?? "";
  const header = req.headers.get("x-csrf-token") ?? "";
  if (!cookie || !header) return false;
  return safeEqual(cookie, header);
}

export async function assertCsrf(req: Request) {
  if (req.method === "GET" || req.method === "HEAD" || req.method === "OPTIONS") return null;
  if (await verifyCsrf(req)) return null;
  return jsonError("validation_failed", "Refresh the page and try again.", 403);
}

export async function currentSession() {
  await prepareDatabase();
  const jar = await cookies();
  const token = jar.get(SESSION_COOKIE)?.value;
  if (!token) return null;
  const session = findSession(token);
  if (!session) return null;
  const user = getUserById(session.userId);
  if (!user || user.deletedAt) return null;
  return { token, session, user };
}

export async function requireUser(verified = false): Promise<{ user: Profile; sessionCreatedAt: number } | { error: Response }> {
  const current = await currentSession();
  if (!current) return { error: jsonError("unauthenticated", "Sign in to continue.", 401) };
  if (verified && !current.user.emailVerifiedAt) return { error: jsonError("unverified", "Verify your email to continue.", 403) };
  return { user: current.user, sessionCreatedAt: current.session.createdAt };
}

export function publicUser(user: Profile) {
  return {
    id: user.id,
    displayName: user.displayName,
    email: user.email,
    theme: user.theme,
    reduceMotion: Boolean(user.reduceMotion),
    onboarded: Boolean(user.onboardedAt),
    timezone: user.timezone,
  };
}

export function sse(run: (send: (event: string, data: unknown) => void) => Promise<void>) {
  const encoder = new TextEncoder();
  const stream = new ReadableStream({
    async start(controller) {
      const send = (event: string, data: unknown) => {
        controller.enqueue(encoder.encode(`event: ${event}\ndata: ${JSON.stringify(data)}\n\n`));
      };
      try {
        await run(send);
      } catch (error) {
        const timedOut = error instanceof Error && (error.name === "TimeoutError" || error.message === "upstream_timeout");
        send("error", {
          code: timedOut ? "upstream_timeout" : "upstream_unavailable",
          message: timedOut ? "That took too long. Try again." : "The check could not finish. Try again.",
          retryable: true,
        });
      } finally {
        controller.close();
      }
    },
  });
  return new Response(stream, {
    headers: {
      "content-type": "text/event-stream; charset=utf-8",
      "cache-control": "no-cache, no-transform",
      connection: "keep-alive",
    },
  });
}

export function sleep(ms: number) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

export function safeReturnTo(value: unknown, fallback: string) {
  if (typeof value !== "string") return fallback;
  if (!value.startsWith("/") || value.startsWith("//") || value.includes("\\") || value.includes("://")) return fallback;
  if (value.startsWith("/app") || value.startsWith("/onboarding")) return value.slice(0, 200);
  return fallback;
}

export async function readDemoCode(name: string) {
  const jar = await cookies();
  return jar.get(name)?.value ?? "";
}
