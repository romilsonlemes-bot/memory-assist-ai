"use client";

import { useEffect, useState } from "react";
import AccountForm from "./account-form";
import { ReadingOptions } from "./accessibility";
import Library from "./library";
import type { Account } from "@/lib/auth";

type Link = { id: string; full_name: string; can_manage: boolean };
type Profile = { verificationRequired?: boolean; account: Account | null; links: Link[] };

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
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [code, setCode] = useState("");
  const [view, setView] = useState<Link>();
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
      const result = await api("/api/account", { action, ...fields });
      setCode(result.code ?? "");
      setProfile(await api("/api/account"));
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
      <ReadingOptions />
      {error && <p role="alert">{error}</p>}
      {!profile && !error && <p>Loading your account…</p>}
      {profile && !account && <AccountForm verification={!!profile.verificationRequired} submit={async (action, fields) => {
        setError("");
        await api("/api/account", { action, ...fields });
        if (action === "login" || action === "register") setProfile(await api("/api/account"));
      }} />}
      {account && <>
        <h1>{account.full_name}</h1>
        <p>{caregiver ? "Caregiver" : "Assisted user"} · {account.email}</p>
        {!caregiver && <Library id={account.assisted_user_id!} name={account.full_name} self manage={false} />}
        {view && caregiver && <>
          <button className="secondary" onClick={() => setView(undefined)}>← My connections</button>
          <Library key={view.id} id={view.id} name={view.full_name} manage={view.can_manage} self={false} />
        </>}
        {!view && <section>
          {caregiver && <p className="eyebrow">Caregiver dashboard</p>}
          <h2>{caregiver ? "People I support" : "My caregivers"}</h2>
          <button className="secondary" disabled={busy} onClick={async () => {
            try { setProfile(await api("/api/account")); }
            catch { setError("Could not refresh connections."); }
          }}>Refresh connections</button>
          {!profile.links.length && <p>No connections yet.</p>}
          {profile.links.map(link => <div className="row" key={link.id}>
            <strong>{link.full_name}</strong>
            <small>{link.can_manage ? "Can edit" : "View only"}</small>
            {caregiver ? <button disabled={busy} onClick={() => setView(link)}>
              {link.can_manage ? "Manage people" : "View people"}
            </button> : <button disabled={busy} onClick={() => {
              if (link.can_manage || confirm("Allow " + link.full_name + " to see all memory drafts, add, edit and delete people and photos, and manage and approve memories?"))
                run("permission", { id: link.id, access: link.can_manage ? "read" : "edit" });
            }}>{link.can_manage ? "Stop editing access" : "Allow editing"}</button>}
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
            <p>Only enter a code from a caregiver you trust. They’ll be able to see your people and approved memories until you remove the connection. Editing requires separate permission.</p>
            <label>Caregiver code<input name="code" required autoComplete="off" /></label>
            <button disabled={busy}>Grant access</button>
          </form>}
        </section>}
        <details className="preferences">
          <summary>Delete my account</summary>
          <p>Deletion permanently removes this account and its connections. Assisted accounts also lose all people, photos, memories and enrolled faces. Backup copies expire separately.</p>
          <form onSubmit={event => {
            event.preventDefault();
            const password = String(new FormData(event.currentTarget).get("password"));
            if (confirm("Permanently delete your account and its data?")) {
              event.currentTarget.reset();
              run("deleteAccount", { password });
            }
          }}>
            <label>Confirm password<input name="password" type="password" required autoComplete="current-password" /></label>
            <button disabled={busy} className="danger">Delete permanently</button>
          </form>
        </details>
      </>}
    </main>
  );
}
