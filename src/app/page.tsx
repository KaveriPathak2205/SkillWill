import { LoginForm } from "@/components/auth-forms";
import { redirectIfSignedIn } from "@/lib/guards";

export default async function HomePage() {
  await redirectIfSignedIn();
  return (
    <main className="landing">
      <section className="hero stack">
        <p className="kicker">SkillLoop</p>
        <h1 className="display">Learn one thing a week. Prove you understood it. Post it.</h1>
        <p>Write what you understood. SkillLoop flags shaky claims, then turns the note into a LinkedIn post, a blog article, or a Substack issue.</p>
        <div className="panel demo-card">
          <div className="demo-frame" aria-hidden="true">
            <div className="demo-inner">
              <p className="muted">This week I learned how indexes keep a lookup small.</p>
              <svg className="demo-svg" viewBox="0 0 320 54">
                <path d="M160 0 C 160 28, 40 10, 40 48" />
              </svg>
              <span className="chip">LinkedIn</span>
            </div>
          </div>
        </div>
      </section>
      <section className="panel auth-card tilt stack">
        <span className="tape" aria-hidden="true" />
        <h2>Log in</h2>
        <LoginForm />
      </section>
    </main>
  );
}
