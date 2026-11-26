"use client";

import { BranchLine } from "@/components/branch-line";
import { ApiError, api, csrfToken, readSse } from "@/lib/client";
import { PLATFORMS, platformById } from "@/lib/platforms";
import { weekLabel, wordCount } from "@/lib/text";
import { useEffect, useMemo, useRef, useState } from "react";

type Entry = {
  id: string;
  title: string | null;
  body: string;
  isoYear: number;
  isoWeek: number;
  revision: number;
};

type Flag = {
  id: string;
  quote: string;
  startOffset: number;
  endOffset: number;
  issue: string;
  correction: string;
  confidence: string;
  sources: { title: string; url: string }[];
  state: string;
};

type Output = {
  id: string;
  platform: string;
  tone: string;
  title: string | null;
  body: string;
  hashtags: string[];
  warnings: string[];
  editedBody: string | null;
  revision: number;
};

type LinePhase = "hidden" | "draw" | "pulse" | "done" | "error";

export function Editor({
  entry,
  flags: initialFlags,
  outputs: initialOutputs,
  restored,
  linkedInStatus,
  linkedInName,
}: {
  entry: Entry;
  flags: Flag[];
  outputs: Output[];
  restored: boolean;
  linkedInStatus: string;
  linkedInName: string | null;
}) {
  const [title, setTitle] = useState(entry.title ?? "");
  const [body, setBody] = useState(entry.body);
  const [revision, setRevision] = useState(entry.revision);
  const [isoYear, setIsoYear] = useState(entry.isoYear);
  const [isoWeek, setIsoWeek] = useState(entry.isoWeek);
  const [saveLabel, setSaveLabel] = useState(restored ? "Draft restored" : "Saved");
  const [titleError, setTitleError] = useState("");
  const [flags, setFlags] = useState(initialFlags);
  const [outputs, setOutputs] = useState<Record<string, Output>>(() => Object.fromEntries(initialOutputs.map((item) => [item.platform, item])));
  const [activePlatform, setActivePlatform] = useState<string | null>(initialOutputs[0]?.platform ?? null);
  const [preview, setPreview] = useState(initialOutputs[0]?.editedBody ?? initialOutputs[0]?.body ?? "");
  const [tone, setTone] = useState(initialOutputs[0]?.tone ?? "professional");
  const [machine, setMachine] = useState<"idle" | "checking" | "formatting" | "done" | "error">("idle");
  const [border, setBorder] = useState("idle");
  const [linePhase, setLinePhase] = useState<LinePhase>("hidden");
  const [status, setStatus] = useState("");
  const [toast, setToast] = useState("");
  const [toastError, setToastError] = useState(false);
  const [activeFlag, setActiveFlag] = useState<string | null>(null);
  const [confirming, setConfirming] = useState(false);
  const [posting, setPosting] = useState(false);
  const [postResult, setPostResult] = useState("");
  const columnRef = useRef<HTMLDivElement>(null);
  const frameRef = useRef<HTMLDivElement>(null);
  const titleRef = useRef<HTMLInputElement>(null);
  const buttons = useRef<Record<string, HTMLButtonElement | null>>({});
  const [target, setTarget] = useState<HTMLButtonElement | null>(null);
  const revisionRef = useRef(revision);
  const modeRef = useRef(machine);
  const dirty = useRef(false);
  const saveTail = useRef<Promise<number>>(Promise.resolve(entry.revision));
  revisionRef.current = revision;
  modeRef.current = machine;

  const active = activePlatform ? outputs[activePlatform] : undefined;
  const limit = active ? platformById(active.platform)?.limit ?? 3000 : 3000;
  const ready = body.trim().length >= 50;
  const busy = machine === "checking" || machine === "formatting";

  useEffect(() => {
    if (!dirty.current) return;
    const timer = window.setTimeout(() => void save(false), 3000);
    return () => window.clearTimeout(timer);
  }, [title, body, isoYear, isoWeek]);

  useEffect(() => {
    if (!active) return;
    setPreview(active.editedBody ?? active.body);
    setTone(active.tone);
  }, [active?.id]);

  function rememberPreview() {
    if (!active) return;
    const original = active.editedBody ?? active.body;
    if (preview === original) return;
    void api(`/api/v1/outputs/${active.id}`, { method: "PATCH", body: JSON.stringify({ editedBody: preview }) }).then(() => {
      setOutputs((current) => ({ ...current, [active.platform]: { ...active, editedBody: preview } }));
    }).catch(() => undefined);
  }

  function save(force = false) {
    const next = saveTail.current.then(() => persist(force));
    saveTail.current = next.catch(() => revisionRef.current);
    return next;
  }

  async function persist(force: boolean, retried = false): Promise<number> {
    if (!force && (modeRef.current === "checking" || modeRef.current === "formatting")) return revisionRef.current;
    setSaveLabel("Saving...");
    try {
      const result = await api<{ revision: number }>(`/api/v1/entries/${entry.id}`, {
        method: "PATCH",
        body: JSON.stringify({ title, body, revision: revisionRef.current, isoYear, isoWeek }),
      });
      setRevision(result.revision);
      revisionRef.current = result.revision;
      setSaveLabel("Saved");
      dirty.current = false;
      return result.revision;
    } catch (caught) {
      if (!retried && caught instanceof ApiError && caught.code === "stale_revision") {
        const fresh = await api<{ entry: { revision: number } }>(`/api/v1/entries/${entry.id}`);
        revisionRef.current = fresh.entry.revision;
        setRevision(fresh.entry.revision);
        return persist(force, true);
      }
      setSaveLabel(caught instanceof ApiError ? caught.message : "Could not save");
      return revisionRef.current;
    }
  }

  function requireTitle() {
    if (title.trim()) {
      setTitleError("");
      return true;
    }
    setTitleError("Add a title to save this skill.");
    titleRef.current?.focus();
    return false;
  }

  async function runCheck() {
    if (!requireTitle() || !ready || busy) return;
    setMachine("checking");
    setBorder("analysing");
    setLinePhase("hidden");
    setStatus("Checking your text");
    setFlags([]);
    const current = await save(true);
    try {
      const response = await fetch(`/api/v1/entries/${entry.id}/check`, {
        method: "POST",
        headers: { "content-type": "application/json", "x-csrf-token": csrfToken() },
        body: JSON.stringify({ revision: current }),
      });
      await readSse(response, (event, data) => {
        if (event === "flag") setFlags((currentFlags) => [...currentFlags, data as Flag]);
        if (event === "error") throw new ApiError((data as { message: string }).message, 502, (data as { code: string }).code);
      });
      setMachine("done");
      setBorder("success");
      setStatus("Check complete");
      window.setTimeout(() => setBorder("idle"), 700);
    } catch (caught) {
      setMachine("error");
      setBorder("error");
      setStatus(caught instanceof ApiError ? caught.message : "Check failed");
      showToast(caught instanceof ApiError ? caught.message : "Check failed", true);
    }
  }

  async function runFormat(platform: string) {
    const info = platformById(platform);
    if (!info || info.capability === "coming_soon" || !requireTitle() || !ready || busy) return;
    setMachine("formatting");
    setBorder("analysing");
    setLinePhase("hidden");
    setActivePlatform(platform);
    setPreview("");
    setTarget(buttons.current[platform] ?? null);
    setStatus(`Formatting for ${info.name}`);
    const current = await save(true);
    let sawToken = false;
    let drawStarted = 0;
    try {
      const response = await fetch(`/api/v1/entries/${entry.id}/format`, {
        method: "POST",
        headers: { "content-type": "application/json", "x-csrf-token": csrfToken() },
        body: JSON.stringify({ platform, tone, revision: current }),
      });
      await readSse(response, (event, data) => {
        if (event === "token") {
          setPreview((value) => value + (data as { text: string }).text);
          if (!sawToken) {
            sawToken = true;
            drawStarted = Date.now();
            setBorder("steady");
            setLinePhase(reduced() ? "done" : "draw");
            return new Promise<void>((resolve) => requestAnimationFrame(() => resolve()));
          }
        }
        if (event === "done") {
          const output = (data as { output: Output }).output;
          setOutputs((currentOutputs) => ({ ...currentOutputs, [platform]: output }));
          setPreview(output.editedBody ?? output.body);
        }
        if (event === "error") throw new ApiError((data as { message: string }).message, 502, (data as { code: string }).code);
      });
      if (sawToken && !reduced()) {
        const remaining = 450 - (Date.now() - drawStarted);
        if (remaining > 0) await new Promise((resolve) => window.setTimeout(resolve, remaining));
        setLinePhase("pulse");
        await new Promise((resolve) => window.setTimeout(resolve, 280));
      }
      setMachine("done");
      setBorder("success");
      setLinePhase("done");
      setStatus(`${info.name} draft ready`);
      window.setTimeout(() => {
        setLinePhase("hidden");
        setBorder("idle");
      }, 700);
    } catch (caught) {
      setMachine("error");
      setBorder("error");
      setLinePhase("error");
      setStatus(caught instanceof ApiError ? caught.message : "Formatting failed");
      showToast(caught instanceof ApiError ? caught.message : "Formatting failed", true);
      window.setTimeout(() => setLinePhase("hidden"), 400);
    }
  }

  async function setFlag(flag: Flag, state: "accepted" | "dismissed") {
    await save(true);
    try {
      const result = await api<{ flag: Flag; entry: { body: string; revision: number } | null }>(`/api/v1/check-flags/${flag.id}`, {
        method: "PATCH",
        body: JSON.stringify({ state }),
      });
      setFlags((currentFlags) => currentFlags.map((item) => (item.id === flag.id ? result.flag : item)));
      if (result.entry) {
        setBody(result.entry.body);
        setRevision(result.entry.revision);
        revisionRef.current = result.entry.revision;
      }
    } catch (caught) {
      showToast(caught instanceof ApiError ? caught.message : "Could not update the flag", true);
    }
  }

  async function connectLinkedIn() {
    const result = await api<{ authorizeUrl: string }>("/api/v1/connections/linkedin/start", {
      method: "POST",
      body: JSON.stringify({ returnTo: `/app?entry=${entry.id}` }),
    });
    window.location.href = result.authorizeUrl;
  }

  async function publish() {
    if (!active) return;
    setPosting(true);
    try {
      const result = await api<{ publishEvent: { status: string; externalUrl: string | null; demo?: boolean } }>(`/api/v1/outputs/${active.id}/publish`, {
        method: "POST",
        body: JSON.stringify({ idempotencyKey: crypto.randomUUID() }),
      });
      if (result.publishEvent.status === "succeeded") {
        setPostResult(result.publishEvent.demo || !result.publishEvent.externalUrl
          ? "Demo post recorded. No live LinkedIn post was created."
          : result.publishEvent.externalUrl);
      } else setPostResult("The post did not go through. Try again.");
    } catch (caught) {
      setPostResult(caught instanceof ApiError ? caught.message : "The post did not go through.");
    } finally {
      setPosting(false);
    }
  }

  function showToast(message: string, error = false) {
    setToast(message);
    setToastError(error);
    if (!error) window.setTimeout(() => setToast(""), 5000);
  }

  const ranges = useMemo(() => rangesFor(body, flags, activeFlag), [body, flags, activeFlag]);
  const demoCheck = flags.some((flag) => /demo check/i.test(flag.issue));

  return (
    <div className="stack">
      <div className="spread">
        <label className="field" style={{ flex: 1 }}>
          <span className="label">Skill or topic</span>
          <input
            ref={titleRef}
            value={title}
            maxLength={120}
            placeholder="What did you learn this week?"
            onChange={(event) => {
              dirty.current = true;
              setTitle(event.target.value);
            }}
            onBlur={() => void save()}
          />
          {titleError ? <span className="error">{titleError}</span> : null}
        </label>
        <label className="field">
          <span className="label">Week</span>
          <input
            type="number"
            min={1}
            max={53}
            value={isoWeek}
            onChange={(event) => {
              dirty.current = true;
              setIsoWeek(Number(event.target.value));
            }}
            aria-label="ISO week"
          />
        </label>
        <label className="field">
          <span className="label">Year</span>
          <input
            type="number"
            min={2000}
            max={2100}
            value={isoYear}
            onChange={(event) => {
              dirty.current = true;
              setIsoYear(Number(event.target.value));
            }}
            aria-label="ISO year"
          />
        </label>
      </div>
      <p className="muted">{weekLabel(isoYear, isoWeek)}</p>
      <div className="editor-grid">
        <div className="editor-column" ref={columnRef}>
          <div className="editor-frame" data-state={border} ref={frameRef}>
            <div className="editor-inner">
              <div className="editor-stack">
                <div className="editor-mirror" aria-hidden="true">{highlighted(body, ranges)}</div>
                <textarea
                  className="editor-input"
                  value={body}
                  placeholder="Write what you understood, in your own words."
                  onChange={(event) => {
                    dirty.current = true;
                    setBody(event.target.value);
                  }}
                  onBlur={() => void save(false)}
                  onKeyDown={(event) => {
                    if ((event.metaKey || event.ctrlKey) && event.key === "Enter") void runCheck();
                  }}
                />
              </div>
              <div className="editor-bar">
                <span className="status-line">{wordCount(body)} words · {body.length.toLocaleString("en-US")} characters</span>
                <span className="status-line">{saveLabel}</span>
              </div>
            </div>
          </div>
          <div className="row">
            <button className="btn" type="button" disabled={!ready || busy} title={ready ? "Check understanding" : "Write at least 50 characters"} onClick={() => void runCheck()}>
              {machine === "checking" ? "Checking..." : flags.length ? "Re-check" : "Check"}
            </button>
            {PLATFORMS.map((platform) => {
              const done = Boolean(outputs[platform.id]) && machine !== "formatting";
              return (
                <button
                  key={platform.id}
                  ref={(node) => {
                    buttons.current[platform.id] = node;
                  }}
                  className={`platform-btn${busy && activePlatform !== platform.id ? " dim" : ""}${done && activePlatform === platform.id ? " done" : ""}`}
                  data-platform={platform.id}
                  type="button"
                  disabled={platform.capability === "coming_soon" || !ready || (busy && activePlatform !== platform.id)}
                  title={platform.capability === "coming_soon" ? "Coming soon" : ready ? platform.name : "Write at least 50 characters"}
                  onClick={() => void runFormat(platform.id)}
                >
                  <span className="glyph">{platform.glyph}</span>
                  {machine === "formatting" && activePlatform === platform.id ? "Formatting..." : machine === "error" && activePlatform === platform.id ? "Retry" : platform.name}
                  {done && activePlatform === platform.id ? " ✓" : ""}
                </button>
              );
            })}
          </div>
          <BranchLine container={columnRef.current} from={frameRef.current} to={target} phase={linePhase} />
          <p className="status-line" aria-live="polite">{status}</p>
          {active ? (
            <section className="preview">
              <div className="spread">
                <h2>{platformById(active.platform)?.name} preview</h2>
                <span className={preview.length > limit ? "over" : "muted"}>{preview.length.toLocaleString("en-US")} / {limit.toLocaleString("en-US")}</span>
              </div>
              <div className="row">
                <label className="field">
                  <span className="label">Tone</span>
                  <select value={tone} onChange={(event) => setTone(event.target.value)}>
                    <option value="professional">Professional</option>
                    <option value="casual">Casual</option>
                    <option value="storytelling">Storytelling</option>
                  </select>
                </label>
                <button className="btn ghost" type="button" disabled={busy} onClick={() => activePlatform && void runFormat(activePlatform)}>Regenerate</button>
              </div>
              {active.revision !== revision ? <p className="muted">Your note changed since this version.</p> : null}
              <textarea value={preview} onChange={(event) => setPreview(event.target.value)} onBlur={rememberPreview} aria-label="Formatted preview" />
              {active.warnings.map((warning) => <p key={warning} className="muted">{warning}</p>)}
              <div className="row">
                <button className="btn ghost" type="button" onClick={() => void navigator.clipboard.writeText(preview).then(() => showToast("Copied"))}>Copy</button>
                <a className="btn ghost" href={`/api/v1/outputs/${active.id}/export?format=md`}>Download Markdown</a>
                <a className="btn ghost" href={`/api/v1/outputs/${active.id}/export?format=html`}>Download HTML</a>
                {active.platform === "linkedin" && linkedInStatus !== "connected" && linkedInStatus !== "expiring" ? (
                  <button className="btn" type="button" onClick={() => void connectLinkedIn()}>Connect to post</button>
                ) : null}
                {active.platform === "linkedin" && (linkedInStatus === "connected" || linkedInStatus === "expiring") ? (
                  <button className="btn" type="button" disabled={!preview.trim()} onClick={() => { setPostResult(""); setConfirming(true); }}>Review and post</button>
                ) : null}
              </div>
            </section>
          ) : null}
        </div>
        <aside className="flags">
          <h2>Understanding</h2>
          {demoCheck ? <p className="muted">Demo check. These claims were not verified against a source.</p> : null}
          {!flags.length ? <p className="muted">Check your understanding to see claims this note makes.</p> : null}
          {flags.map((flag) => (
            <article key={flag.id} className="flag" onMouseEnter={() => setActiveFlag(flag.id)} onMouseLeave={() => setActiveFlag(null)}>
              {flag.state === "open" ? (
                <>
                  <blockquote>“{flag.quote}”</blockquote>
                  <p>{flag.issue}</p>
                  {flag.correction ? <p><strong>Suggested correction.</strong> {flag.correction}</p> : null}
                  <span className={`chip ${flag.confidence}`}>{flag.confidence}</span>
                  {flag.sources.length ? (
                    <ul>
                      {flag.sources.map((source) => <li key={source.url}><a href={source.url}>{source.title || source.url}</a></li>)}
                    </ul>
                  ) : <p className="muted">No source linked.</p>}
                  <div className="row">
                    <button className="btn ghost" type="button" onClick={() => void setFlag(flag, "accepted")}>{flag.correction ? "Accept" : "Mark reviewed"}</button>
                    <button className="btn ghost" type="button" onClick={() => void setFlag(flag, "dismissed")}>Dismiss</button>
                  </div>
                </>
              ) : (
                <p className="muted">{flag.state === "accepted" ? "Accepted" : "Dismissed"} · {flag.quote.slice(0, 80)}</p>
              )}
            </article>
          ))}
        </aside>
      </div>
      {confirming ? (
        <div className="modal-backdrop">
          <div className="modal panel" role="dialog" aria-modal="true" aria-labelledby="post-title">
            <h2 id="post-title">Review and post</h2>
            <p>This will post to LinkedIn{linkedInName?.trim() ? ` as ${linkedInName.trim()}` : ""}.</p>
            <pre className="reading">{preview}</pre>
            {postResult.startsWith("http") ? <p><a href={postResult}>View the post</a></p> : postResult ? <p>{postResult}</p> : null}
            <div className="row">
              <button className="btn ghost" type="button" onClick={() => setConfirming(false)}>Cancel</button>
              <button className="btn" type="button" disabled={posting || Boolean(postResult)} onClick={() => void publish()}>{posting ? "Posting..." : "Confirm"}</button>
            </div>
          </div>
        </div>
      ) : null}
      {toast ? (
        <div className={`toast${toastError ? " error" : ""}`} role="status">
          <span>{toast}</span>
          <button className="btn ghost" type="button" onClick={() => setToast("")}>Close</button>
        </div>
      ) : null}
    </div>
  );
}

function reduced() {
  return window.matchMedia("(prefers-reduced-motion: reduce)").matches || document.documentElement.dataset.reduceMotion === "true";
}

function rangesFor(body: string, flags: Flag[], activeId: string | null) {
  return flags.filter((flag) => flag.state === "open").flatMap((flag) => {
    let start = flag.startOffset;
    let end = flag.endOffset;
    if (body.slice(start, end) !== flag.quote) {
      start = body.indexOf(flag.quote);
      end = start + flag.quote.length;
    }
    if (start < 0) return [];
    return [{ start, end, active: flag.id === activeId }];
  });
}

function highlighted(body: string, ranges: { start: number; end: number; active: boolean }[]) {
  if (!body) return "\n";
  const nodes: React.ReactNode[] = [];
  let cursor = 0;
  ranges.forEach((range, index) => {
    const start = Math.max(range.start, cursor);
    const end = Math.min(range.end, body.length);
    if (start > cursor) nodes.push(body.slice(cursor, start));
    if (end > start) {
      nodes.push(<mark key={index} className={range.active ? "mark-active" : "mark"}>{body.slice(start, end)}</mark>);
      cursor = end;
    }
  });
  if (cursor < body.length) nodes.push(body.slice(cursor));
  nodes.push("\n");
  return nodes;
}
