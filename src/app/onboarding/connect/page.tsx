import { ConnectFlow } from "@/components/connect-flow";
import { requireOnboardingUser } from "@/lib/guards";

export default async function ConnectPage({ searchParams }: { searchParams: Promise<{ result?: string; name?: string }> }) {
  const user = await requireOnboardingUser();
  const params = await searchParams;
  let platforms: string[] = [];
  try {
    const parsed = JSON.parse(user.pendingPlatforms || "[]") as unknown;
    platforms = Array.isArray(parsed) ? parsed.filter((item): item is string => typeof item === "string") : [];
  } catch {
    platforms = [];
  }
  return <ConnectFlow platforms={platforms} result={params.result} name={params.name} />;
}
