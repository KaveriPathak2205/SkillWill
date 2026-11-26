import { VerifyPanel } from "@/components/auth-forms";
import { demoCode, requireVerifyUser } from "@/lib/guards";

export default async function VerifyPage() {
  const user = await requireVerifyUser();
  const code = await demoCode();
  return (
    <main className="auth-screen">
      <section className="panel auth-card tilt stack">
        <span className="tape" aria-hidden="true" />
        <p className="kicker">One more step</p>
        <h1>Verify email</h1>
        <VerifyPanel email={user.email} initialCode={code} />
      </section>
    </main>
  );
}
