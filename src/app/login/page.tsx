import { LoginForm } from "@/components/auth-forms";
import { redirectIfSignedIn } from "@/lib/guards";

export default async function LoginPage() {
  await redirectIfSignedIn();
  return (
    <main className="auth-screen">
      <section className="panel auth-card tilt stack">
        <span className="tape" aria-hidden="true" />
        <p className="kicker">SkillLoop</p>
        <h1>Log in</h1>
        <LoginForm />
      </section>
    </main>
  );
}
