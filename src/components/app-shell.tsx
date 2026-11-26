"use client";

import { ApiError, api } from "@/lib/client";
import { PLATFORMS } from "@/lib/platforms";
import { usePathname, useRouter, useSearchParams } from "next/navigation";
import { useEffect, useState } from "react";

type Connection = { platform: string; status: string; accountName: string | null };

export function AppShell({
  name,
  email,
  reduceMotion,
  connections,
  children,
}: {
  name: string;
  email: string;
  reduceMotion: boolean;
  connections: Connection[];
  children: React.ReactNode;
}) {
  const router = useRouter();
  const pathname = usePathname();
  const params = useSearchParams();
  const open = params.get("panel") === "profile";
  const [password, setPassword] = useState("");
  const [confirm, setConfirm] = useState("");
  const [message, setMessage] = useState("");
  const [error, setError] = useState(false);
  const needsAttention = connections.some((item) => item.status === "expiring" || item.status === "needs_reauth");
  const initials = name.split(" ").map((part) => part[0]).join("").slice(0, 2).toUpperCase();

  useEffect(() => {
    document.documentElement.dataset.reduceMotion = reduceMotion ? "true" : "false";
    const zone = Intl.DateTimeFormat().resolvedOptions().timeZone;
    void api("/api/v1/me", { method: "PATCH", body: JSON.stringify({ timezone: zone }) }).catch(() => undefined);
  }, [reduceMotion]);

  useEffect(() => {
    const result = params.get("result");
    if (!result) return;
    if (result === "connected") setNotice(`Connected${params.get("name") ? ` as ${params.get("name")}` : ""}.`, false);
    if (result === "cancelled") setNotice("Connection cancelled. You can try again any time.", false);
    if (result === "error") setNotice("Could not connect. Try again.", true);
  }, [params]);

  function setNotice(text: string, failed: boolean) {
    setMessage(text);
    setError(failed);
    if (!failed) window.setTimeout(() => setMessage(""), 5000);
  }

  function togglePanel() {
    const next = new URLSearchParams(params.toString());
    if (open) next.delete("panel");
    else next.set("panel", "profile");
    const query = next.toString();
    router.push(query ? `${pathname}?${query}` : pathname);
  }

  function flipTheme() {
    const current = document.documentElement.dataset.theme === "light" ? "light" : "dark";
    const next = current === "dark" ? "light" : "dark";
    document.documentElement.dataset.theme = next;
    document.cookie = `sl_theme=${next}; path=/; max-age=31536000; samesite=lax`;
    document.documentElement.classList.add("theme-wipe");
    window.setTimeout(() => document.documentElement.classList.remove("theme-wipe"), 250);
    void api("/api/v1/me", { method: "PATCH", body: JSON.stringify({ theme: next }) }).catch(() => undefined);
  }

  async function connect(platform: string) {
    const result = await api<{ authorizeUrl: string }>(`/api/v1/connections/${platform}/start`, {
      method: "POST",
      body: JSON.stringify({ returnTo: `${pathname}?panel=profile` }),
    });
    window.location.href = result.authorizeUrl;
  }

  async function disconnect(platform: string) {
    await api(`/api/v1/connections/${platform}`, { method: "DELETE" });
    router.refresh();
  }

  async function exportNotes() {
    setError(false);
    const response = await fetch("/api/v1/me/export", {
      method: "POST",
      headers: { "content-type": "application/json", "x-csrf-token": document.cookie.match(/(?:^|; )sl_csrf=([^;]*)/)?.[1] ?? "" },
      body: JSON.stringify({ password }),
    });
    if (!response.ok) {
      const data = (await response.json()) as { error?: { message?: string } };
      setNotice(data.error?.message || "Export failed.", true);
      return;
    }
    const blob = await response.blob();
    const url = URL.createObjectURL(blob);
    const link = document.createElement("a");
    link.href = url;
    link.download = "skillloop-export.zip";
    link.click();
    URL.revokeObjectURL(url);
    setNotice("Export downloaded.", false);
  }

  async function removeAccount() {
    try {
      await api("/api/v1/me/delete", { method: "POST", body: JSON.stringify({ password, confirm }) });
      router.push("/");
      router.refresh();
    } catch (caught) {
      setNotice(caught instanceof ApiError ? caught.message : "Could not delete the account.", true);
    }
  }

  return (
    <>
      <header className="app-header">
        <a className="logo" href="/app">SkillLoop</a>
        <div className="row">
          <a href="/app?fresh=1">New entry</a>
          <a href="/app/history">History</a>
          <button className="icon-btn" type="button" aria-label="Switch color theme" onClick={flipTheme}>
            <span className="when-dark">Sun</span>
            <span className="when-light">Moon</span>
          </button>
          <button className="avatar" type="button" aria-label="Profile" onClick={togglePanel}>
            {initials}
            {needsAttention ? <span className="dot" /> : null}
          </button>
        </div>
      </header>
      <main className="app-main">{children}</main>
      {open ? (
        <>
          <button className="drawer-backdrop" aria-label="Close profile" onClick={togglePanel} />
          <aside className="drawer" role="dialog" aria-label="Profile">
            <div className="spread">
              <h2>Profile</h2>
              <button className="btn ghost" type="button" onClick={togglePanel}>Close</button>
            </div>
            <p><strong>{name}</strong><br /><span className="muted">{email}</span></p>
            <h3>Platforms</h3>
            <div className="stack">
              {PLATFORMS.map((platform) => {
                const connection = connections.find((item) => item.platform === platform.id);
                const status = connection?.status ?? (platform.capability === "direct_post" ? "not_connected" : platform.badge);
                return (
                  <div key={platform.id} className="spread">
                    <div>
                      <strong>{platform.name}</strong>
                      <div className="muted">{connection?.accountName || status}</div>
                    </div>
                    {platform.capability === "direct_post" && connection ? (
                      <button className="btn ghost" type="button" onClick={() => void disconnect(platform.id)}>Disconnect</button>
                    ) : null}
                    {platform.capability === "direct_post" && !connection ? (
                      <button className="btn" type="button" onClick={() => void connect(platform.id)}>Connect</button>
                    ) : null}
                    {platform.capability !== "direct_post" ? <span className="chip">{platform.badge}</span> : null}
                  </div>
                );
              })}
            </div>
            <label className="row">
              <input
                type="checkbox"
                checked={reduceMotion}
                onChange={(event) => void api("/api/v1/me", { method: "PATCH", body: JSON.stringify({ reduceMotion: event.target.checked }) }).then(() => router.refresh())}
              />
              Reduce motion
            </label>
            <label className="field">
              <span className="label">Password for export or deletion</span>
              <input type="password" value={password} onChange={(event) => setPassword(event.target.value)} />
            </label>
            <button className="btn ghost" type="button" onClick={() => void exportNotes()}>Export my data</button>
            <button className="btn ghost" type="button" onClick={() => void api("/api/v1/auth/logout", { method: "POST" }).then(() => router.push("/login"))}>Log out</button>
            <div className="stack" style={{ marginTop: 24 }}>
              <h3>Delete account</h3>
              <label className="field">
                <span className="label">Type delete</span>
                <input value={confirm} onChange={(event) => setConfirm(event.target.value)} />
              </label>
              <button className="btn danger" type="button" onClick={() => void removeAccount()}>Delete account</button>
            </div>
          </aside>
        </>
      ) : null}
      {message ? (
        <div className={`toast${error ? " error" : ""}`} role="status">
          <span>{message}</span>
          <button className="btn ghost" type="button" onClick={() => setMessage("")}>Close</button>
        </div>
      ) : null}
    </>
  );
}
