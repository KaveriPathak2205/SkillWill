import { HistoryBrowser } from "@/components/history-browser";
import { historyMeta, listSavedEntries } from "@/lib/db/queries";

export function HistoryScreen({ userId, query, selectedId }: { userId: string; query: string; selectedId?: string }) {
  const rows = listSavedEntries(userId, query);
  const meta = historyMeta(userId, rows.map((row) => row.id));
  return (
    <HistoryBrowser
      query={query}
      selectedId={selectedId}
      items={rows.map((row) => ({
        id: row.id,
        title: row.title,
        body: row.body,
        isoYear: row.isoYear,
        isoWeek: row.isoWeek,
        wordCount: row.wordCount,
        platforms: meta.get(row.id) ?? [],
      }))}
    />
  );
}
