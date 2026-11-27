import { Editor } from "@/components/editor";
import { persistDatabase } from "@/lib/db";
import { connectionStatus, createEntry, getConnection, getEntry, getOrCreateWeekEntry, latestFlags, latestOutputs, publicEntry, publicFlag, publicOutput } from "@/lib/db/queries";
import { requireAppUser } from "@/lib/guards";
import { notFound, redirect } from "next/navigation";

export default async function EditorPage({ searchParams }: { searchParams: Promise<{ entry?: string; fresh?: string }> }) {
  const user = await requireAppUser();
  const params = await searchParams;
  if (params.fresh === "1") {
    const created = createEntry(user.id);
    await persistDatabase();
    redirect(`/app?entry=${created.id}`);
  }
  let restored = false;
  let current: ReturnType<typeof getEntry>;
  if (params.entry) {
    current = getEntry(user.id, params.entry);
    if (!current) notFound();
  } else {
    const result = getOrCreateWeekEntry(user.id);
    current = result.entry;
    restored = result.restored;
  }
  const linked = getConnection(user.id, "linkedin");
  await persistDatabase();
  return (
    <Editor
      key={current.id}
      entry={publicEntry(current)}
      flags={latestFlags(user.id, current.id).map(publicFlag)}
      outputs={latestOutputs(user.id, current.id).map(publicOutput)}
      restored={restored}
      linkedInStatus={linked ? connectionStatus(linked) : "not_connected"}
      linkedInName={linked?.externalAccountName ?? null}
    />
  );
}
