import "server-only";

import { createPkce } from "./crypto";
import { platformById, type PlatformId } from "./platforms";

export type TokenSet = { accessToken: string; demo?: boolean; memberId?: string };

export function linkedInConfigured() {
  return Boolean(process.env.LINKEDIN_CLIENT_ID && process.env.LINKEDIN_CLIENT_SECRET);
}

export function redirectUri() {
  return process.env.LINKEDIN_REDIRECT_URI || "http://localhost:3000/api/v1/connections/linkedin/callback";
}

export function authorizeUrl(platform: PlatformId, state: string, challenge: string) {
  if (platform !== "linkedin") return null;
  if (!linkedInConfigured()) return `/onboarding/connect/demo?state=${encodeURIComponent(state)}`;
  const url = new URL("https://www.linkedin.com/oauth/v2/authorization");
  url.searchParams.set("response_type", "code");
  url.searchParams.set("client_id", process.env.LINKEDIN_CLIENT_ID || "");
  url.searchParams.set("redirect_uri", redirectUri());
  url.searchParams.set("state", state);
  url.searchParams.set("scope", "openid profile w_member_social");
  url.searchParams.set("code_challenge", challenge);
  url.searchParams.set("code_challenge_method", "S256");
  return url.toString();
}

export { createPkce };

export async function exchangeLinkedInCode(code: string, verifier: string): Promise<TokenSet & { name: string; expiresAt: number }> {
  const body = new URLSearchParams({
    grant_type: "authorization_code",
    code,
    redirect_uri: redirectUri(),
    client_id: process.env.LINKEDIN_CLIENT_ID || "",
    client_secret: process.env.LINKEDIN_CLIENT_SECRET || "",
    code_verifier: verifier,
  });
  const tokenResponse = await fetch("https://www.linkedin.com/oauth/v2/accessToken", {
    method: "POST",
    headers: { "content-type": "application/x-www-form-urlencoded" },
    body,
  });
  if (!tokenResponse.ok) throw new Error("token_exchange_failed");
  const token = (await tokenResponse.json()) as { access_token?: string; expires_in?: number };
  if (!token.access_token) throw new Error("token_exchange_failed");
  const profileResponse = await fetch("https://api.linkedin.com/v2/userinfo", {
    headers: { authorization: `Bearer ${token.access_token}` },
  });
  if (!profileResponse.ok) throw new Error("profile_failed");
  const profile = (await profileResponse.json()) as { sub?: string; name?: string };
  if (!profile.sub) throw new Error("profile_failed");
  return {
    accessToken: token.access_token,
    memberId: profile.sub,
    name: profile.name || "LinkedIn member",
    expiresAt: Date.now() + (token.expires_in ?? 60 * 24 * 60 * 60) * 1000,
  };
}

export async function revokeLinkedIn(accessToken: string) {
  if (!linkedInConfigured()) return;
  await fetch("https://www.linkedin.com/oauth/v2/revoke", {
    method: "POST",
    headers: { "content-type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams({
      token: accessToken,
      client_id: process.env.LINKEDIN_CLIENT_ID || "",
      client_secret: process.env.LINKEDIN_CLIENT_SECRET || "",
    }),
  });
}

export async function publishLinkedIn(token: TokenSet, text: string) {
  if (token.demo || !token.memberId) {
    return { externalPostId: null, externalUrl: null, demo: true };
  }
  const response = await fetch("https://api.linkedin.com/rest/posts", {
    method: "POST",
    headers: {
      authorization: `Bearer ${token.accessToken}`,
      "content-type": "application/json",
      "linkedin-version": process.env.LINKEDIN_API_VERSION || "202510",
      "x-restli-protocol-version": "2.0.0",
    },
    body: JSON.stringify({
      author: `urn:li:person:${token.memberId}`,
      commentary: text,
      visibility: "PUBLIC",
      distribution: { feedDistribution: "MAIN_FEED", targetEntities: [], thirdPartyDistributionChannels: [] },
      lifecycleState: "PUBLISHED",
      isReshareDisabledByAuthor: false,
    }),
  });
  if (response.status === 401) {
    const error = new Error("needs_reauth");
    throw error;
  }
  if (!response.ok) throw new Error("publish_failed");
  const postId = response.headers.get("x-restli-id") || "";
  return {
    externalPostId: postId || null,
    externalUrl: postId ? `https://www.linkedin.com/feed/update/${postId}` : null,
    demo: false,
  };
}

export function connectorCapability(platform: string) {
  return platformById(platform)?.capability ?? null;
}
