import "server-only";

import { cookies } from "next/headers";
import { redirect } from "next/navigation";
import { DEMO_CODE_COOKIE, RESET_CODE_COOKIE, THEME_COOKIE, currentSession } from "./http";

export async function redirectIfSignedIn() {
  const current = await currentSession();
  if (!current) return;
  if (!current.user.emailVerifiedAt) redirect("/verify");
  if (!current.user.onboardedAt) redirect("/onboarding/platforms");
  redirect("/app");
}

export async function requireVerifiedUser() {
  const current = await currentSession();
  if (!current) redirect("/login?expired=1");
  if (!current.user.emailVerifiedAt) redirect("/verify");
  return current.user;
}

export async function requireAppUser() {
  const user = await requireVerifiedUser();
  if (!user.onboardedAt) redirect("/onboarding/platforms");
  return user;
}

export async function requireOnboardingUser() {
  const user = await requireVerifiedUser();
  if (user.onboardedAt) redirect("/app");
  return user;
}

export async function requireVerifyUser() {
  const current = await currentSession();
  if (!current) redirect("/login?expired=1");
  if (current.user.emailVerifiedAt) redirect(current.user.onboardedAt ? "/app" : "/onboarding/platforms");
  return current.user;
}

export async function themeFromCookie() {
  const jar = await cookies();
  const theme = jar.get(THEME_COOKIE)?.value;
  return theme === "light" || theme === "dark" ? theme : undefined;
}

export async function demoCode() {
  const jar = await cookies();
  return jar.get(DEMO_CODE_COOKIE)?.value || "";
}

export async function resetCode() {
  const jar = await cookies();
  return jar.get(RESET_CODE_COOKIE)?.value || "";
}
