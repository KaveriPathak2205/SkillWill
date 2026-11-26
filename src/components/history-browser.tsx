"use client";

import { ApiError, api } from "@/lib/client";
import { weekLabel } from "@/lib/text";
import { useRouter } from "next/navigation";
import { useMemo, useState } from "react";

export type HistoryItem = {
  id: string;
  title: string | null;
  body: string;
  isoYear: number;
  isoWeek: number;
  wordCount: number;
  platforms: { platform: string; status: string }[];
};

export function HistoryBrowser({ items, selectedId, query }: { items: HistoryItem[]; selectedId?: string; query: string }) {
  const router = useRouter();
  const [pending, setPending] = useState<HistoryItem | null>(null);
  const [error, setError] = useState("");
  const selected = items.find((item) => item.id === selectedId) ?? items[0];
  const groups = useMemo(() => {
    const map = new Map<string, HistoryItem[]>();
    for (const item of items) {
      const key = weekLabel(item.isoYear, item.isoWeek);
      map.set(key, [...(map.get(key) ?? []), item]);
    }
    return [...map.entries()];
  }, [items]);

  async function duplicate(id: string) {
    const result = await api<{ entry: { id: string } }>(`/api/v1/entries/${id}/duplicate`, { method: "POST" });
    router.push(`/app?entry=${result.entry.id}`);
  }

  async function remove(id: string) {
    try {
      await api(`/api/v1/entries/${id}`, { method: "DELETE" });
      setPending(null);
      router.push("/app/history");
      router.refresh();
    } catch (caught) {
      setError(caught instanceof ApiError ? caught.message : "Could not delete.");
    }
  }

  return (
    <div className="stack">
      <form className="search" action="/app/history">
        <input name="q" defaultValue={query} placeholder="Search title or text" aria-label="Search history" />
      </form>
      {!items.length ? (
        <div className="panel" style={{ padding: 24 }}>
          <p>No write-ups yet. Your first week is waiting in the editor.</p>
          <a className="btn" href="/app">Start writing</a>
        </div>
      ) : (
        <div className="history-layout">
          <div>
            {groups.map(([label, group]) => (
              <section key={label} className="week-group">
                <h2>{label}</h2>
                <div className="history-list">
                  {group.map((item) => (
                    <a key={item.id} className={`history-item${item.id === selected?.id ? " active" : ""}`} href={`/app/history/${item.id}`}>
                      <strong>{item.title || "Untitled"}</strong>
                      <div className="muted">{item.wordCount} words</div>
                      <div className="row">
                        {item.platforms.map((platform) => <span key={platform.platform} className="chip">{platform.platform} · {platform.status}</span>)}
                      </div>
                    </a>
                  ))}
                </div>
              </section>
            ))}
          </div>
          {selected ? (
            <article className="panel" style={{ padding: 20 }}>
              <div className="spread">
                <h2>{selected.title}</h2>
                <div className="row">
                  <a className="btn" href={`/app?entry=${selected.id}`}>Open</a>
                  <button className="btn ghost" type="button" onClick={() => void duplicate(selected.id)}>Duplicate</button>
                  <button className="btn danger" type="button" onClick={() => setPending(selected)}>Delete</button>
                </div>
              </div>
              <p className="muted">{weekLabel(selected.isoYear, selected.isoWeek)} · {selected.wordCount} words</p>
              <pre className="reading">{selected.body}</pre>
            </article>
          ) : null}
        </div>
      )}
      {pending ? (
        <div className="modal-backdrop">
          <div className="modal panel stack" role="dialog" aria-modal="true">
            <h2>Delete this entry?</h2>
            <p>{pending.title || "Untitled"} will leave your history.</p>
            {error ? <p className="form-error">{error}</p> : null}
            <div className="row">
              <button className="btn ghost" type="button" onClick={() => setPending(null)}>Cancel</button>
              <button className="btn danger" type="button" onClick={() => void remove(pending.id)}>Delete</button>
            </div>
          </div>
        </div>
      ) : null}
    </div>
  );
}
