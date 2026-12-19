import { ReadAloud } from "./accessibility";
import Recognition from "./recognition";
import Image from "next/image";
import { useEffect, useState, type FormEvent } from "react";

type Entry = { id: string; content: string; status: "pending" | "approved" | "rejected" };
type Person = {
  id: string;
  full_name: string;
  relationship: string;
  photo_url: string | null;
  memories?: string[];
  entries?: Entry[];
};
type Props = { id: string; name: string; manage: boolean; self: boolean };

function Portrait({ person }: { person: Person }) {
  return person.photo_url?.startsWith("/api/photo?")
    ? <Image unoptimized src={person.photo_url} alt="" width={240} height={240} />
    : <span className="initial" aria-hidden>{person.full_name[0]}</span>;
}

async function load(path: string) {
  const result = await fetch(path, { cache: "no-store" });
  if (!result.ok) throw new Error("Unable to open this profile. Check your access and sign in again.");
  return result.json();
}

export default function Library({ id, name, manage, self }: Props) {
  const path = (manage ? "/api/manage" : "/api/people") + "?assistedUserId=" + id;
  const [people, setPeople] = useState<Person[]>();
  const [revision, refresh] = useState(0);
  const [selected, select] = useState("");
  const [editor, edit] = useState("");
  const [query, search] = useState("");
  const [pending, filter] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [notice, notify] = useState("");
  const person = people?.find(p => p.id === selected);
  const total = people?.flatMap(p => p.entries ?? []).filter(m => m.status === "pending").length;
  const shown = people?.filter(p =>
    (!pending || p.entries?.some(m => m.status === "pending")) &&
    (p.full_name + " " + p.relationship).toLowerCase().includes(query.trim().toLowerCase()));

  useEffect(() => {
    let active = true;
    load(path).then(data => { if (active) setPeople(data); })
      .catch(e => { if (active) setError(e.message); });
    return () => { active = false; };
  }, [path, revision]);

  function open(value: string) {
    select(value);
    edit("");
    notify("");
    setError("");
  }

  async function save(action: string, form = new FormData(), entry?: Entry, status?: string) {
    setBusy(true);
    setError("");
    notify("");
    form.set("action", action);
    if (person) form.set("personId", person.id);
    if (entry) form.set("memoryId", entry.id);
    if (entry && status) {
      form.set("status", status);
      form.set("content", entry.content);
    }
    try {
      const response = await fetch(path, {
        method: "POST", headers: { "X-Memory-Assist": "manage" }, body: form,
      });
      if (response.status === 403 || response.status === 401) setPeople(undefined);
      const result = await response.json();
      if (!response.ok) throw new Error(result.error);
      const updated = await load(path);
      setPeople(updated);
      open(action === "deletePerson" ? "" : result.id ?? selected);
      search("");
      filter(false);
      notify(action === "saveMemory" ? "Memory saved for review." : "Changes saved.");
    } catch (e) {
      setError(e instanceof Error ? e.message : "Could not save your changes.");
    } finally {
      setBusy(false);
    }
  }

  function submit(action: string, entry?: Entry) {
    return (event: FormEvent<HTMLFormElement>) => {
      event.preventDefault();
      save(action, new FormData(event.currentTarget), entry);
    };
  }

  return <section className="library">
    <p className="eyebrow">{manage ? "Caregiver dashboard" : self ? "My people" : "View only"}</p>
    <h2>{self ? "People I know" : name}</h2>
    {error && <p role="alert">{error}</p>}
    <div role="status">{notice || (!people && !error && "Loading people…")}</div>
    {people && <fieldset disabled={busy}>
      {!editor && <button className="secondary" onClick={() => {
        setPeople(undefined);
        setError("");
        notify("");
        refresh(n => n + 1);
      }}>Refresh people</button>}
      {(person || editor) && <button className="secondary" onClick={() => open("")}>← All people</button>}
      {self && !person && <Recognition people={people} onConfirm={(id, memories) => {
        setPeople(people.map(p => p.id === id ? { ...p, memories } : p));
        open(id);
      }} />}
      {!person && !editor && <>
        {manage && <div className="row">
          <button onClick={() => edit("person")}>Add person</button>
          <button className="secondary" aria-pressed={pending} onClick={() => filter(!pending)}>
            Pending review ({total})
          </button>
        </div>}
        {!!people.length && <label>Find a person<input type="search" placeholder="Name or relationship"
          value={query} onChange={event => search(event.target.value)} /></label>}
        {!people.length && <p>No people added yet.</p>}
        {!!people.length && !shown?.length && <p>No matches. Try another name or change the filter.</p>}
        <div className="portraits">
          {shown?.map(p => <button key={p.id} onClick={() => open(p.id)}>
            <Portrait person={p} />
            <strong>{p.full_name}</strong>
            <span>{p.relationship}</span>
            {p.entries?.some(m => m.status === "pending") && <small>Needs review</small>}
          </button>)}
        </div>
      </>}
      {manage && editor === "person" && <form onSubmit={submit("savePerson")}>
        <h3>{person ? "Edit person" : "Add person"}</h3>
        <label>Full name<input name="name" defaultValue={person?.full_name} required maxLength={100} /></label>
        <label>Relationship<input name="relationship" defaultValue={person?.relationship} required maxLength={100} /></label>
        <label>Photo (JPEG, PNG or WebP, up to 5 MB)
          <input type="file" name="photo" accept="image/jpeg,image/png,image/webp" />
        </label>
        {person?.photo_url && <label><input type="checkbox" name="removePhoto" /> Remove existing photo</label>}
        <div className="row"><button>Save person</button>
          <button type="button" className="secondary" onClick={() => open(selected)}>Cancel</button>
        </div>
      </form>}
      {person && editor !== "person" && <>
        <div className="identity">
          <Portrait person={person} />
          <h3>{person.full_name}</h3><p>{person.relationship}</p>
        </div>
        {manage && <div className="row">
          <button onClick={() => edit("person")}>Edit person</button>
          <button className="danger" onClick={() => {
            if (confirm("Permanently delete " + person.full_name + ", their photo and all memories?")) save("deletePerson");
          }}>Delete person</button>
        </div>}
        {self && <Recognition key={person.id} people={people} person={person} />}
        <h3>Memories</h3>
        {self && !!person.memories?.length && <ReadAloud memories={person.memories} />}
        {!manage && (!person.memories?.length ? <p>No shared memories yet.</p> :
          person.memories.map((text, i) => <article key={i}>{text}</article>))}
        {manage && <>
          {person.entries?.map(m => <article key={m.id}>
            <small className={m.status}>{m.status}</small>
            {editor === m.id ? <form onSubmit={submit("saveMemory", m)}>
              <label>Edit memory<textarea name="content" required maxLength={2000} defaultValue={m.content} /></label>
              <p>Saving sends this memory back for review.</p>
              <div className="row"><button>Save memory</button>
                <button type="button" className="secondary" onClick={() => edit("")}>Cancel</button></div>
            </form> : <>
              <p>{m.content}</p>
              <div className="row">
                {m.status !== "approved" && <button onClick={() => save("review", undefined, m, "approved")}>Approve</button>}
                {m.status !== "rejected" && <button className="secondary" onClick={() => save("review", undefined, m, "rejected")}>Reject</button>}
                <button className="secondary" onClick={() => edit(m.id)}>Edit memory</button>
                <button className="danger" onClick={() => {
                  if (confirm("Permanently delete this memory?")) save("deleteMemory", undefined, m);
                }}>Delete memory</button>
              </div>
            </>}
          </article>)}
          {!editor && <form onSubmit={submit("saveMemory")} key={person.entries?.length}>
            <label>New memory<textarea name="content" required maxLength={2000} rows={3} /></label>
            <button>Add for review</button>
          </form>}
        </>}
      </>}
    </fieldset>}
  </section>;
}
