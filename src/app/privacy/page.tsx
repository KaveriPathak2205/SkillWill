export default function PrivacyPage() {
  return (
    <main className="auth-screen">
      <article className="panel auth-card stack">
        <h1>Privacy</h1>
        <p>This local app stores your account, notes, and demo connection on this computer. Passwords are hashed. Platform tokens, when present, are encrypted and are not shown in the app.</p>
        <p>If you add an Anthropic, Resend, or LinkedIn key, those services receive only what that feature needs. You can export your notes or delete the account from the profile panel.</p>
        <a href="/register">Back</a>
      </article>
    </main>
  );
}
