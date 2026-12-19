import { useState } from "react";

type Props = {
  verification: boolean;
  submit: (action: string, fields: Record<string, string>) => Promise<void>;
};

export default function AccountForm({ verification, submit }: Props) {
  const [mode, setMode] = useState<"login" | "register" | "reset">("login");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const register = mode === "register";
  const reset = mode === "reset";
  const needsCode = reset || verification;

  function change(next: typeof mode) {
    setMode(next);
    setError("");
    setNotice("");
  }
  async function send(fields: Record<string, string>, codeOnly: boolean) {
    setBusy(true);
    setError("");
    setNotice("");
    try {
      if (codeOnly) {
        await submit("sendCode", { email: fields.email, purpose: reset ? "reset" : "verify" });
        setNotice(reset ? "If you have an account, check your email for a 15-minute reset code."
          : "Check your email for a verification code. It expires in 15 minutes.");
      } else {
        await submit(mode, fields);
        if (reset) {
          change("login");
          setNotice("Password updated. Sign in with your new password.");
        }
      }
    } catch (error) {
      setError(error instanceof Error ? error.message : "Please try again.");
    } finally {
      setBusy(false);
    }
  }

  return <section>
    <h1>{register ? "Create your account" : reset ? "Reset your password" : "Welcome back"}</h1>
    <p>{register ? "Choose how you’ll use Memory Assist." : reset ? "Request a code at your account email, then enter a new password."
      : "Sign in to manage your connections and view shared memories."}</p>
    {error && <p role="alert">{error}</p>}
    <div role="status">{notice}</div>
    <form key={mode} onSubmit={event => {
      event.preventDefault();
      send(Object.fromEntries(new FormData(event.currentTarget)) as Record<string, string>, false);
    }}>
      {register && <>
        <label>Full name<input name="name" required maxLength={100} autoComplete="name" /></label>
        <label>Account type<select name="role">
          <option value="assisted">I use memory assistance</option>
          <option value="caregiver">I’m a caregiver</option>
        </select></label>
      </>}
      <label>Email<input name="email" type="email" required maxLength={254} autoComplete="email" /></label>
      {needsCode && <>
        <button className="secondary" disabled={busy} type="button" onClick={event => {
          const email = event.currentTarget.form?.elements.namedItem("email") as HTMLInputElement;
          if (email.reportValidity()) send({ email: email.value }, true);
        }}>{reset ? "Send reset code" : "Send verification code"}</button>
        <label>{reset ? "Reset code" : register ? "Verification code" : "Verification code (only for unverified accounts)"}
          <input name="code" autoComplete="one-time-code" required={reset || register} maxLength={64} />
        </label>
      </>}
      <label>{reset ? "New password" : "Password"} {mode !== "login" && "(12 or more characters)"}
        <input name="password" type="password" required minLength={mode === "login" ? 1 : 12}
          maxLength={256} autoComplete={mode === "login" ? "current-password" : "new-password"} />
      </label>
      <button disabled={busy}>{register ? "Create account" : reset ? "Update password" : "Sign in"}</button>
    </form>
    <div className="row">
      <button className="secondary" disabled={busy} onClick={() => change(mode === "login" ? "register" : "login")}>
        {mode === "login" ? "Create an account" : "Back to sign in"}
      </button>
      {mode === "login" && <button className="secondary" disabled={busy} onClick={() => change("reset")}>Forgot password?</button>}
    </div>
  </section>;
}
