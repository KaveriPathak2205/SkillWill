import { DemoConsent } from "@/components/connect-flow";
import { requireVerifiedUser } from "@/lib/guards";

export default async function DemoConnectPage({ searchParams }: { searchParams: Promise<{ state?: string }> }) {
  await requireVerifiedUser();
  const params = await searchParams;
  return <DemoConsent state={params.state || ""} />;
}
