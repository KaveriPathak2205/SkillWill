"use client";

import { ApiError, api } from "@/lib/client";
import { useRouter } from "next/navigation";
import { useState } from "react";

export function LoginForm() {
  const router = useRouter();
  const [error, setError] = useState("");
  const [pending, setPending] = useState(false);

  async function onSubmit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setPending(true);
    setError("");
    const form = new FormData(event.currentTarget);
    try {
      await api("/api/v1/auth/login", {
        method: "POST",
        body: JSON.stringify({ email: form.get("email"), password: form.get("password") }),
      });
      router.push("/app");
      router.refresh();
    } catch (caught) {
      setError(caught instanceof ApiError ? caught.message : "Could not sign in.");
    } finally {
      setPending(false);
    }
  }

  return (
    <form className="stack" onSubmit={onSubmit}>
      <label className="field">
        <span className="label">Email</span>
        <input name="email" type="email" autoComplete="email" required />
      </label>
      <label className="field">
        <span className="label">Password</span>
        <input name="password" type="password" autoComplete="current-password" required />
      </label>
      {error ? <p className="form-error">{error}</p> : null}
      <button className="btn" type="submit" disabled={pending}>{pending ? "Signing in..." : "Log in"}</button>
      <p className="muted"><a href="/reset">Forgot password</a> · <a href="/register">Create account</a></p>
    </form>
  );
}

export function RegisterForm() {
  const router = useRouter();
  const [password, setPassword] = useState("");
  const [error, setError] = useState("");
  const [pending, setPending] = useState(false);
  const strength = Math.min(password.length / 16, 1);

  async function onSubmit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setPending(true);
    setError("");
    const form = new FormData(event.currentTarget);
    try {
      await api("/api/v1/auth/register", {
        method: "POST",
        body: JSON.stringify({
          name: form.get("name"),
          email: form.get("email"),
          password,
          adult: form.get("adult") === "on",
        }),
      });
      router.push("/verify");
      router.refresh();
    } catch (caught) {
      setError(caught instanceof ApiError ? caught.message : "Could not create the account.");
    } finally {
      setPending(false);
    }
  }

  return (
    <form className="stack" onSubmit={onSubmit}>
      <label className="field">
        <span className="label">Name</span>
        <input name="name" autoComplete="name" required maxLength={80} />
      </label>
      <label className="field">
        <span className="label">Email</span>
        <input name="email" type="email" autoComplete="email" required />
      </label>
      <label className="field">
        <span className="label">Password</span>
        <input name="password" type="password" autoComplete="new-password" required value={password} onChange={(event) => setPassword(event.target.value)} />
        <span className="meter" aria-hidden="true"><span style={{ width: `${strength * 100}%` }} /></span>
        <span className="muted">At least 12 characters. {password.length >= 12 ? "Ready." : `${Math.max(12 - password.length, 0)} to go.`}</span>
      </label>
      <label className="row">
        <input name="adult" type="checkbox" required />
        <span>I am 18 or older. <a href="/terms">Terms</a> and <a href="/privacy">privacy</a>.</span>
      </label>
      {error ? <p className="form-error">{error}</p> : null}
      <button className="btn" type="submit" disabled={pending}>{pending ? "Creating..." : "Create account"}</button>
      <p className="muted"><a href="/login">Log in</a></p>
    </form>
  );
}

export function VerifyPanel({ email, initialCode }: { email: string; initialCode: string }) {
  const router = useRouter();
  const [code, setCode] = useState(initialCode);
  const shown = initialCode;
  const [error, setError] = useState("");
  const [pending, setPending] = useState(false);
  const [wait, setWait] = useState(0);
  const [nextEmail, setNextEmail] = useState(email);

  async function verify(event: React.FormEvent) {
    event.preventDefault();
    setPending(true);
    setError("");
    try {
      await api("/api/v1/auth/verify", { method: "POST", body: JSON.stringify({ code }) });
      router.push("/onboarding/platforms");
      router.refresh();
    } catch (caught) {
      setError(caught instanceof ApiError ? caught.message : "Could not verify.");
    } finally {
      setPending(false);
    }
  }

  async function resend() {
    setError("");
    try {
      const result = await api<{ demo: boolean }>("/api/v1/auth/verify/resend", { method: "POST" });
      setWait(60);
      const timer = window.setInterval(() => {
        setWait((value) => {
          if (value <= 1) window.clearInterval(timer);
          return Math.max(0, value - 1);
        });
      }, 1000);
      if (result.demo) {
        router.refresh();
        window.setTimeout(() => window.location.reload(), 200);
      }
    } catch (caught) {
      setError(caught instanceof ApiError ? caught.message : "Could not resend.");
    }
  }

  async function changeEmail(event: React.FormEvent) {
    event.preventDefault();
    setError("");
    try {
      await api("/api/v1/auth/verify/email", { method: "POST", body: JSON.stringify({ email: nextEmail }) });
      window.location.reload();
    } catch (caught) {
      setError(caught instanceof ApiError ? caught.message : "Could not change the email.");
    }
  }

  return (
    <div className="stack">
      <p>Confirm <strong>{email}</strong> before connecting a platform.</p>
      {shown ? (
        <p className="panel" style={{ padding: 12 }}>
          <span className="label">Demo code</span>
          <br />
          <strong>{shown}</strong>
        </p>
      ) : (
        <p className="muted">Enter the code from your email.</p>
      )}
      <form className="stack" onSubmit={verify}>
        <label className="field">
          <span className="label">Code</span>
          <input value={code} onChange={(event) => setCode(event.target.value)} autoComplete="one-time-code" required />
        </label>
        {error ? <p className="form-error">{error}</p> : null}
        <button className="btn" disabled={pending} type="submit">{pending ? "Checking..." : "Verify"}</button>
      </form>
      <button className="btn ghost" type="button" disabled={wait > 0} onClick={() => void resend()}>
        {wait > 0 ? `Resend in ${wait}s` : "Resend"}
      </button>
      <form className="stack" onSubmit={changeEmail}>
        <label className="field">
          <span className="label">Change email</span>
          <input value={nextEmail} onChange={(event) => setNextEmail(event.target.value)} type="email" required />
        </label>
        <button className="btn ghost" type="submit">Update email</button>
      </form>
      <button className="btn ghost" type="button" onClick={() => void api("/api/v1/auth/logout", { method: "POST" }).then(() => router.push("/login"))}>
        Sign out
      </button>
    </div>
  );
}

export function ResetForm({ initialCode }: { initialCode: string }) {
  const router = useRouter();
  const [step, setStep] = useState<"email" | "code" | "done">(initialCode ? "code" : "email");
  const [code, setCode] = useState(initialCode);
  const [error, setError] = useState("");
  const [pending, setPending] = useState(false);

  async function request(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setPending(true);
    setError("");
    const email = new FormData(event.currentTarget).get("email");
    try {
      await api("/api/v1/auth/reset/request", { method: "POST", body: JSON.stringify({ email }) });
      setStep("code");
      router.refresh();
      window.setTimeout(() => window.location.reload(), 250);
    } catch (caught) {
      setError(caught instanceof ApiError ? caught.message : "Could not send a code.");
    } finally {
      setPending(false);
    }
  }

  async function confirm(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setPending(true);
    setError("");
    const password = new FormData(event.currentTarget).get("password");
    try {
      await api("/api/v1/auth/reset/confirm", { method: "POST", body: JSON.stringify({ code, password }) });
      setStep("done");
    } catch (caught) {
      setError(caught instanceof ApiError ? caught.message : "Could not reset the password.");
    } finally {
      setPending(false);
    }
  }

  if (step === "done") {
    return (
      <div className="stack">
        <p>Password updated. Sign in with the new one.</p>
        <a className="btn" href="/login">Log in</a>
      </div>
    );
  }

  if (step === "email") {
    return (
      <form className="stack" onSubmit={request}>
        <label className="field">
          <span className="label">Email</span>
          <input name="email" type="email" required />
        </label>
        {error ? <p className="form-error">{error}</p> : null}
        <button className="btn" disabled={pending} type="submit">{pending ? "Sending..." : "Send reset code"}</button>
      </form>
    );
  }

  return (
    <form className="stack" onSubmit={confirm}>
      <p className="muted">If this address has an account, use the code. In demo mode it appears here when the email matches.</p>
      {initialCode ? <p><span className="label">Demo code</span> <strong>{initialCode}</strong></p> : null}
      <label className="field">
        <span className="label">Code</span>
        <input value={code} onChange={(event) => setCode(event.target.value)} required />
      </label>
      <label className="field">
        <span className="label">New password</span>
        <input name="password" type="password" minLength={12} required />
      </label>
      {error ? <p className="form-error">{error}</p> : null}
      <button className="btn" disabled={pending} type="submit">{pending ? "Saving..." : "Set password"}</button>
    </form>
  );
}
