import { ResetForm } from "@/components/auth-forms";
import { resetCode } from "@/lib/guards";

export default async function ResetPage() {
  const code = await resetCode();
  return (
    <main className="auth-screen">
      <section className="panel auth-card tilt stack">
        <span className="tape" aria-hidden="true" />
        <p className="kicker">SkillLoop</p>
        <h1>Reset password</h1>
        <ResetForm initialCode={code} />
      </section>
    </main>
  );
}
