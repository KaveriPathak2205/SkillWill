import { HistoryScreen } from "@/components/history-screen";
import { requireAppUser } from "@/lib/guards";

export default async function HistoryEntryPage({ params, searchParams }: { params: Promise<{ id: string }>; searchParams: Promise<{ q?: string }> }) {
  const user = await requireAppUser();
  const [{ id }, query] = await Promise.all([params, searchParams]);
  return <HistoryScreen userId={user.id} query={query.q ?? ""} selectedId={id} />;
}
