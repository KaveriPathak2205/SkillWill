import { HistoryScreen } from "@/components/history-screen";
import { requireAppUser } from "@/lib/guards";

export default async function HistoryPage({ searchParams }: { searchParams: Promise<{ q?: string }> }) {
  const user = await requireAppUser();
  const params = await searchParams;
  return <HistoryScreen userId={user.id} query={params.q ?? ""} />;
}
