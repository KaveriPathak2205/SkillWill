import { PlatformPicker } from "@/components/platform-picker";
import { requireOnboardingUser } from "@/lib/guards";

export default async function PlatformsPage() {
  await requireOnboardingUser();
  return <PlatformPicker />;
}
