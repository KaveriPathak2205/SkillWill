import { AppShell } from "@/components/app-shell";
import { listConnections, publicConnection } from "@/lib/db/queries";
import { requireAppUser } from "@/lib/guards";
import { Suspense } from "react";

export default async function AppLayout({ children }: { children: React.ReactNode }) {
  const user = await requireAppUser();
  const connections = listConnections(user.id).map(publicConnection);
  return (
    <Suspense fallback={<main className="app-main">Loading…</main>}>
      <AppShell name={user.displayName} email={user.email} reduceMotion={Boolean(user.reduceMotion)} connections={connections}>
        {children}
      </AppShell>
    </Suspense>
  );
}
