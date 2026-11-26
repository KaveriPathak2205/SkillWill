"use client";

import { ApiError, api } from "@/lib/client";
import { PLATFORMS } from "@/lib/platforms";
import { useRouter } from "next/navigation";
import { useState } from "react";

export function ConnectFlow({ platforms, result, name }: { platforms: string[]; result?: string; name?: string }) {
  const router = useRouter();
  const [error, setError] = useState("");
  const [pending, setPending] = useState(false);
  const queue = platforms.length ? platforms : ["linkedin"];
  const linkedIn = queue.includes("linkedin");

  async function finish() {
    setPending(true);
    try {
      const next = await api<{ next: string }>("/api/v1/onboarding", { method: "POST", body: JSON.stringify({ action: "finish" }) });
      router.push(next.next);
      router.refresh();
    } catch (caught) {
      setError(caught instanceof ApiError ? caught.message : "Could not finish.");
      setPending(false);
    }
  }

  async function connect() {
    setPending(true);
    setError("");
    try {
      const data = await api<{ authorizeUrl: string }>("/api/v1/connections/linkedin/start", {
        method: "POST",
        body: JSON.stringify({ returnTo: "/onboarding/connect" }),
      });
      window.location.href = data.authorizeUrl;
    } catch (caught) {
      setError(caught instanceof ApiError ? caught.message : "Could not open LinkedIn.");
      setPending(false);
    }
  }

  return (
    <main className="center-screen">
      <section className="panel auth-card stack">
        <p className="kicker">Connect once</p>
        <h1>LinkedIn</h1>
        <p>Permission to create posts on your behalf. SkillLoop never sees your LinkedIn password.</p>
        <p className="muted">{queue.map((id) => PLATFORMS.find((item) => item.id === id)?.name).filter(Boolean).join(", ")}</p>
        {result === "connected" ? <p>Connected{name ? ` as ${name}` : ""}.</p> : null}
        {result === "cancelled" ? <p>You closed the consent screen. Nothing was connected.</p> : null}
        {result === "error" || error ? <p className="form-error">{error || "The connection did not finish."}</p> : null}
        {linkedIn && result !== "connected" ? (
          <button className="btn" type="button" disabled={pending} onClick={() => void connect()}>{pending ? "Opening..." : "Connect LinkedIn"}</button>
        ) : null}
        <button className="btn ghost" type="button" disabled={pending} onClick={() => void finish()}>{linkedIn && result !== "connected" ? "Skip this one" : "Go to the editor"}</button>
      </section>
    </main>
  );
}

export function DemoConsent({ state }: { state: string }) {
  const router = useRouter();
  const [error, setError] = useState("");
  const [pending, setPending] = useState(false);

  async function approve() {
    setPending(true);
    setError("");
    try {
      const result = await api<{ redirect: string }>("/api/v1/connections/linkedin/demo", {
        method: "POST",
        body: JSON.stringify({ state }),
      });
      router.push(result.redirect);
      router.refresh();
    } catch (caught) {
      setError(caught instanceof ApiError ? caught.message : "Could not connect.");
      setPending(false);
    }
  }

  return (
    <main className="center-screen">
      <section className="panel auth-card stack">
        <p className="kicker">Demo consent</p>
        <h1>Connect LinkedIn</h1>
        <p>SkillLoop would like permission to create posts on your behalf. This demo does not leave your computer, and it never asks for a LinkedIn password.</p>
        {error ? <p className="form-error">{error}</p> : null}
        <div className="row">
          <button className="btn" type="button" disabled={pending || !state} onClick={() => void approve()}>{pending ? "Connecting..." : "Approve"}</button>
          <button className="btn ghost" type="button" onClick={() => router.push("/onboarding/connect?result=cancelled")}>Deny</button>
        </div>
      </section>
    </main>
  );
}
