"use client";

import { ApiError, api } from "@/lib/client";
import { PLATFORMS } from "@/lib/platforms";
import { useRouter } from "next/navigation";
import { useRef, useState } from "react";

export function PlatformPicker() {
  const router = useRouter();
  const [selected, setSelected] = useState<string[]>(["linkedin"]);
  const [error, setError] = useState("");
  const [pending, setPending] = useState(false);
  const scroller = useRef<HTMLDivElement>(null);

  function jump(id: string) {
    document.getElementById(`platform-${id}`)?.scrollIntoView({ behavior: "smooth", inline: "center", block: "nearest" });
  }

  async function finish(action: "select" | "skip") {
    setPending(true);
    setError("");
    try {
      const result = await api<{ next: string }>("/api/v1/onboarding", {
        method: "POST",
        body: JSON.stringify({ action, platforms: selected }),
      });
      router.push(result.next);
      router.refresh();
    } catch (caught) {
      setError(caught instanceof ApiError ? caught.message : "Could not continue.");
      setPending(false);
    }
  }

  return (
    <div className="stack">
      <div className="spread" style={{ padding: "24px 8vw 0" }}>
        <div>
          <p className="kicker">SkillLoop</p>
          <h1>Choose where this week can go</h1>
          <p className="muted">LinkedIn can post after you connect. Blog and Substack are copy and export. You can skip and connect later.</p>
        </div>
        <label className="field">
          <span className="label">Jump to</span>
          <select onChange={(event) => jump(event.target.value)} defaultValue="linkedin">
            {PLATFORMS.map((platform) => <option key={platform.id} value={platform.id}>{platform.name}</option>)}
          </select>
        </label>
      </div>
      <div className="carousel" ref={scroller}>
        {PLATFORMS.map((platform) => {
          const on = selected.includes(platform.id);
          const disabled = platform.capability === "coming_soon";
          return (
            <article key={platform.id} id={`platform-${platform.id}`} className={`platform-card${on ? " selected" : ""}`}>
              <span className="glyph">{platform.glyph}</span>
              <span className="chip badge">{platform.badge}</span>
              <h2>{platform.name}</h2>
              <p>{platform.description}</p>
              <button
                className="btn"
                type="button"
                disabled={disabled}
                onClick={() => setSelected((current) => current.includes(platform.id) ? current.filter((id) => id !== platform.id) : [...current, platform.id])}
              >
                {disabled ? "Coming soon" : on ? "Selected" : "Select"}
              </button>
            </article>
          );
        })}
      </div>
      {error ? <p className="form-error" style={{ padding: "0 8vw" }}>{error}</p> : null}
      <div className="spread" style={{ padding: "0 8vw 32px" }}>
        <span className="muted">{selected.length} selected</span>
        <div className="row">
          <button className="btn ghost" type="button" disabled={pending} onClick={() => void finish("skip")}>Skip for now</button>
          <button className="btn" type="button" disabled={pending} onClick={() => void finish("select")}>Continue</button>
        </div>
      </div>
    </div>
  );
}
