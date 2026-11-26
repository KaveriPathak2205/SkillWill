const base = "http://localhost:3000";
const jar = new Map();

function store(response) {
  const cookies = response.headers.getSetCookie?.() ?? [];
  for (const cookie of cookies) {
    const [pair] = cookie.split(";");
    const [name, ...rest] = pair.split("=");
    jar.set(name, rest.join("="));
  }
}

function cookieHeader() {
  return [...jar.entries()].map(([name, value]) => `${name}=${value}`).join("; ");
}

async function request(path, options = {}) {
  const headers = new Headers(options.headers || {});
  if (options.body && !headers.has("content-type")) headers.set("content-type", "application/json");
  if (jar.get("sl_csrf") && options.method && options.method !== "GET") headers.set("x-csrf-token", jar.get("sl_csrf"));
  if (cookieHeader()) headers.set("cookie", cookieHeader());
  const response = await fetch(base + path, { ...options, headers, redirect: "manual" });
  store(response);
  const text = await response.text();
  let json = null;
  try { json = JSON.parse(text); } catch { json = text.slice(0, 200); }
  return { status: response.status, json, location: response.headers.get("location") };
}

const home = await request("/");
if (home.status !== 200) throw new Error("home " + home.status);
const email = `learner${Date.now()}@example.com`;
const password = "correcthorsebattery";
const registered = await request("/api/v1/auth/register", {
  method: "POST",
  body: JSON.stringify({ name: "Ada Learner", email, password, adult: true }),
});
console.log("register", registered.status, registered.json);
const code = jar.get("sl_demo_code");
console.log("code", code);
const verified = await request("/api/v1/auth/verify", { method: "POST", body: JSON.stringify({ code }) });
console.log("verify", verified.status, verified.json);
const selected = await request("/api/v1/onboarding", { method: "POST", body: JSON.stringify({ action: "select", platforms: ["linkedin", "blog"] }) });
console.log("onboarding", selected.status, selected.json);
const started = await request("/api/v1/connections/linkedin/start", { method: "POST", body: JSON.stringify({ returnTo: "/onboarding/connect" }) });
console.log("start", started.status, started.json?.authorizeUrl);
const state = new URL(started.json.authorizeUrl, base).searchParams.get("state");
const demo = await request("/api/v1/connections/linkedin/demo", { method: "POST", body: JSON.stringify({ state }) });
console.log("demo", demo.status, demo.json);
const finished = await request("/api/v1/onboarding", { method: "POST", body: JSON.stringify({ action: "finish" }) });
console.log("finish", finished.status, finished.json);
const created = await request("/api/v1/entries", { method: "POST", body: JSON.stringify({ title: "Indexes", body: "" }) });
console.log("entry", created.status);
const id = created.json.entry.id;
const revision = created.json.entry.revision;
const note = "Indexes keep a lookup small by storing keys in order. A B-tree always finds a row in a few hops. I used this on a notes table with a week column.";
const saved = await request(`/api/v1/entries/${id}`, { method: "PATCH", body: JSON.stringify({ title: "Indexes", body: note, revision }) });
console.log("save", saved.status, saved.json.revision);
const check = await request(`/api/v1/entries/${id}/check`, { method: "POST", body: JSON.stringify({ revision: saved.json.revision }) });
console.log("check", check.status, String(check.json).slice(0, 240));
const format = await request(`/api/v1/entries/${id}/format`, { method: "POST", body: JSON.stringify({ platform: "linkedin", tone: "professional", revision: saved.json.revision }) });
console.log("format", format.status, String(format.json).slice(0, 280));
const history = await request("/api/v1/entries");
console.log("history", history.status, history.json.items?.length);
const outputId = String(format.json).match(/"id":"([0-9a-f-]{36})"/)?.[1];
console.log("output", outputId);
if (outputId) {
  const published = await request(`/api/v1/outputs/${outputId}/publish`, { method: "POST", body: JSON.stringify({ idempotencyKey: crypto.randomUUID() }) });
  console.log("publish", published.status, published.json);
}
