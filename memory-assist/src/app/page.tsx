"use client";

import { useEffect, useState } from "react";
import type { Account } from "@/lib/auth";

type Profile = { account: Account | null; links: { id: string; full_name: string }[] };
type Person = { id: string; full_name: string; relationship: string; memories: string[] };

async function api(path: string, body?: Record<string, string>) {
  const response = await fetch(path, body && {
    method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body),
  });
  const data = await response.json();
  if (!response.ok) throw new Error(data.error);
  return data;
}

export default function Home() {
  const [profile, setProfile] = useState<Profile>();
  const [register, setRegister] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [code, setCode] = useState("");
  const [view, setView] = useState<{ name: string; people: Person[] }>();
  const account = profile?.account;
  const caregiver = account?.role === "caregiver";

  useEffect(() => {
    api("/api/account").then(setProfile).catch(() => setError("Could not load your account. Refresh to retry."));
  }, []);

  async function run(action: string, fields: Record<string, string> = {}) {
    setBusy(true);
    setError("");
    setView(undefined);
    setCode("");
    try {
      if (action === "view") {
        const people = await api("/api/people?assistedUserId=" + encodeURIComponent(fields.id));
        setView({ name: fields.name, people });
      } else {
        const result = await api("/api/account", { action, ...fields });
        setCode(result.code ?? "");
        setProfile(await api("/api/account"));
        setRegister(false);
      }
    } catch (e) {
      setError(e instanceof Error ? e.message : "Please try again.");
      if (account) setProfile(await api("/api/account").catch(() => undefined));
    } finally {
      setBusy(false);
    }
  }

  return (
    <main>
      <header><strong>Memory Assist</strong>
        {account && <button disabled={busy} onClick={() => run("logout")}>Sign out</button>}
      </header>
      {error && <p role="alert">{error}</p>}
      {!profile && !error && <p>Loading your account…</p>}
      {profile && !account && <section>
        <h1>{register ? "Create your account" : "Welcome back"}</h1>
        <p>{register ? "Choose how you’ll use Memory Assist." : "Sign in to manage your connections and view shared memories."}</p>
        <form key={String(register)} onSubmit={event => {
          event.preventDefault();
          const fields = Object.fromEntries(new FormData(event.currentTarget)) as Record<string, string>;
          run(register ? "register" : "login", fields);
        }}>
          {register && <>
            <label>Full name<input name="name" required maxLength={100} autoComplete="name" /></label>
            <label>Account type<select name="role">
              <option value="assisted">I use memory assistance</option>
              <option value="caregiver">I’m a caregiver</option>
            </select></label>
          </>}
          <label>Email<input name="email" type="email" required maxLength={254} autoComplete="email" /></label>
          <label>Password {register && "(12 or more characters)"}
            <input name="password" type="password" required minLength={register ? 12 : 1}
              maxLength={256} autoComplete={register ? "new-password" : "current-password"} />
          </label>
          <button disabled={busy}>{register ? "Create account" : "Sign in"}</button>
        </form>
        <button className="secondary" disabled={busy} onClick={() => { setRegister(!register); setError(""); }}>
          {register ? "Back to sign in" : "Create an account"}
        </button>
      </section>}
      {account && <>
        <h1>{account.full_name}</h1>
        <p>{caregiver ? "Caregiver" : "Assisted user"} · {account.email}</p>
        {!caregiver && <button disabled={busy} onClick={() => run("view", {
          name: account.full_name, id: account.assisted_user_id!,
        })}>View my people</button>}
        <section>
          <h2>{caregiver ? "People I support" : "My caregivers"}</h2>
          {!profile.links.length && <p>No connections yet.</p>}
          {profile.links.map(link => <div className="row" key={link.id}>
            <strong>{link.full_name}</strong>
            {caregiver && <button disabled={busy} onClick={() => run("view", { name: link.full_name, id: link.id })}>View people</button>}
            <button className="secondary" disabled={busy} onClick={() => {
              if (confirm("Remove the connection with " + link.full_name + "?")) run("unlink", { id: link.id });
            }}>Remove</button>
          </div>)}
          {caregiver ? <>
            <p>Share a single-use code privately with the person you support. It expires in 15 minutes. Creating another code replaces it.</p>
            <button disabled={busy} onClick={() => run("invite")}>Create connection code</button>
            {code && <output>{code}</output>}
          </> : <form onSubmit={event => {
            event.preventDefault();
            run("link", { code: String(new FormData(event.currentTarget).get("code")) });
            event.currentTarget.reset();
          }}>
            <p>Only enter a code from a caregiver you trust. They’ll be able to see your people and approved memories until you remove the connection.</p>
            <label>Caregiver code<input name="code" required autoComplete="off" /></label>
            <button disabled={busy}>Grant access</button>
          </form>}
        </section>
        {view && <section aria-live="polite">
          <h2>People known to {view.name}</h2>
          {!view.people.length && <p>No people added yet.</p>}
          {view.people.map(person => <article key={person.id}>
            <strong>{person.full_name} · {person.relationship}</strong>
            {person.memories.map((memory, index) => <p key={index}>{memory}</p>)}
          </article>)}
        </section>}
      </>}
    </main>
  );
}
