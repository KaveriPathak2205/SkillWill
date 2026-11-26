export function wordCount(text: string) {
  const trimmed = text.trim();
  if (!trimmed) return 0;
  return trimmed.split(/\s+/).length;
}

export function claimSpans(text: string) {
  const spans: { quote: string; start: number; end: number }[] = [];
  const pattern = /[^.!?\n]{40,}[.!?]?/g;
  let match: RegExpExecArray | null;
  while ((match = pattern.exec(text))) {
    const quote = match[0].trim();
    const start = text.indexOf(quote, Math.max(0, match.index - 2));
    if (start >= 0) spans.push({ quote, start, end: start + quote.length });
    if (spans.length >= 12) break;
  }
  if (!spans.length && text.trim().length >= 50) {
    const quote = text.trim().slice(0, 180);
    const start = text.indexOf(quote);
    if (start >= 0) spans.push({ quote, start, end: start + quote.length });
  }
  const ranked = [...spans].sort((a, b) => score(b.quote) - score(a.quote));
  return ranked.slice(0, 6);
}

function score(quote: string) {
  let value = 0;
  if (/\d/.test(quote)) value += 2;
  if (/\b(always|never|all|only|must|every|none|cannot|can't)\b/i.test(quote)) value += 2;
  return value;
}

export function sentences(text: string) {
  const parts = text
    .split(/\n+/)
    .flatMap((line) => line.split(/(?<=[.!?])\s+/))
    .map((part) => part.trim())
    .filter(Boolean);
  return parts.length ? parts : [text.trim()].filter(Boolean);
}

export function isoWeek(date = new Date()) {
  const utc = new Date(Date.UTC(date.getFullYear(), date.getMonth(), date.getDate()));
  const day = utc.getUTCDay() || 7;
  utc.setUTCDate(utc.getUTCDate() + 4 - day);
  const yearStart = new Date(Date.UTC(utc.getUTCFullYear(), 0, 1));
  const week = Math.ceil(((utc.getTime() - yearStart.getTime()) / 86400000 + 1) / 7);
  return { isoYear: utc.getUTCFullYear(), isoWeek: week };
}

export function weekLabel(isoYear: number, isoWeek: number) {
  return `Week ${isoWeek}, ${isoYear}`;
}

export function escapeHtml(value: string) {
  return value
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;");
}

export function markdownToHtml(markdown: string) {
  const lines = escapeHtml(markdown).split("\n");
  const html: string[] = [];
  let paragraph: string[] = [];
  const flush = () => {
    if (!paragraph.length) return;
    html.push(`<p>${paragraph.join("<br />")}</p>`);
    paragraph = [];
  };
  for (const line of lines) {
    if (line.startsWith("## ")) {
      flush();
      html.push(`<h2>${line.slice(3)}</h2>`);
    } else if (line.startsWith("# ")) {
      flush();
      html.push(`<h1>${line.slice(2)}</h1>`);
    } else if (!line.trim()) {
      flush();
    } else {
      paragraph.push(line);
    }
  }
  flush();
  return `<!DOCTYPE html><html lang="en"><head><meta charset="utf-8" /><title>SkillLoop export</title></head><body>${html.join("\n")}</body></html>`;
}

export function slugify(value: string) {
  const slug = value
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-|-$/g, "")
    .slice(0, 60);
  return slug || "entry";
}
