import "server-only";

export async function sendCodeEmail(email: string, purpose: "verify" | "reset", code: string) {
  if (!process.env.RESEND_API_KEY) return false;
  const subject = purpose === "verify" ? "Your SkillLoop verification code" : "Reset your SkillLoop password";
  const text = purpose === "verify"
    ? `Your SkillLoop verification code is ${code}. It expires in 24 hours.`
    : `Your SkillLoop password reset code is ${code}. It expires in 1 hour.`;
  const response = await fetch("https://api.resend.com/emails", {
    method: "POST",
    headers: {
      authorization: `Bearer ${process.env.RESEND_API_KEY}`,
      "content-type": "application/json",
    },
    body: JSON.stringify({
      from: process.env.EMAIL_FROM || "SkillLoop <onboarding@resend.dev>",
      to: email,
      subject,
      text,
    }),
  });
  return response.ok;
}
