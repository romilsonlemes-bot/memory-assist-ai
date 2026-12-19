import { useEffect, useRef, useState } from "react";
import Image from "next/image";
import { FACE_VERSION } from "@/lib/face-version";
import { describe } from "@/lib/face";

type Contact = { id: string; full_name: string; photo_url: string | null; relationship: string };
type Enrollment = { id: string; active: boolean };
type Props = {
  people: Contact[];
  person?: Contact;
  onConfirm?: (id: string, memories: string[]) => void;
};

async function recognition(body?: Record<string, unknown>) {
  const response = await fetch("/api/recognition", body && {
    method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body),
  });
  if (!response.ok) {
    const result = await response.json().catch(() => null);
    throw new Error(result?.error ?? "Recognition unavailable. Choose a person manually.");
  }
  return response.json();
}

function frame(source: HTMLVideoElement | ImageBitmap, width: number, height: number) {
  if (!width || !height) throw new Error("Wait for the camera preview before checking.");
  const canvas = document.createElement("canvas");
  const scale = Math.min(1, 960 / Math.max(width, height));
  canvas.width = Math.round(width * scale);
  canvas.height = Math.round(height * scale);
  const ctx = canvas.getContext("2d");
  if (!ctx) throw new Error("Image processing unavailable.");
  ctx.drawImage(source, 0, 0, canvas.width, canvas.height);
  return canvas;
}

export default function Recognition({ people, person, onConfirm }: Props) {
  const [enrolled, setEnrolled] = useState<Enrollment[]>([]);
  const [candidate, suggest] = useState<Contact>();
  const [notice, notify] = useState("");
  const [busy, setBusy] = useState(false);
  const [camera, showCamera] = useState(false);
  const [consent, allow] = useState(false);
  const video = useRef<HTMLVideoElement>(null);
  const stream = useRef<MediaStream | null>(null);
  const mounted = useRef(false);
  const saved = enrolled.find(row => row.id === person?.id);

  function stop() {
    stream.current?.getTracks().forEach(track => track.stop());
    stream.current = null;
    showCamera(false);
  }

  useEffect(() => {
    mounted.current = true;
    let active = true;
    recognition().then(rows => { if (active) setEnrolled(rows); })
      .catch(() => { if (active) notify("Recognition unavailable. You can still browse manually."); });
    const hide = () => { if (document.hidden) stop(); };
    document.addEventListener("visibilitychange", hide);
    window.addEventListener("pagehide", stop);
    return () => {
      active = false;
      mounted.current = false;
      document.removeEventListener("visibilitychange", hide);
      window.removeEventListener("pagehide", stop);
      stream.current?.getTracks().forEach(track => track.stop());
    };
  }, []);

  async function run(task: () => Promise<void>) {
    setBusy(true);
    notify("");
    try {
      await task();
    } catch (error) {
      notify(error instanceof Error ? error.message : "Recognition unavailable.");
      stop();
    } finally {
      setBusy(false);
    }
  }

  async function enroll() {
    if (!person?.photo_url?.startsWith("/api/photo?") || !consent) return;
    const response = await fetch(person.photo_url, { cache: "no-store" });
    if (!response.ok) throw new Error("Refresh people to get the current photo.");
    if (!crypto.subtle) throw new Error("Recognition requires HTTPS or localhost.");
    const photo = await response.blob();
    const digest = await crypto.subtle.digest("SHA-256", await photo.arrayBuffer());
    const photoHash = Array.from(new Uint8Array(digest), n => n.toString(16).padStart(2, "0")).join("");
    const bitmap = await createImageBitmap(photo);
    const canvas = frame(bitmap, bitmap.width, bitmap.height);
    bitmap.close();
    const embedding = await describe(canvas);
    if (!mounted.current) return;
    await recognition({
      action: "enroll", version: FACE_VERSION, consent, personId: person.id,
      photoHash, photoUrl: person.photo_url, name: person.full_name, embedding,
    });
    setEnrolled([{ id: person.id, active: true }]);
    allow(false);
    notify("Face saved for recognition.");
  }

  async function forget() {
    if (!confirm(person ? "Delete this saved face descriptor?" : "Delete all saved face descriptors? Photos and memories will stay.")) return;
    stop();
    suggest(undefined);
    await recognition(person ? { action: "forget", personId: person.id } : { action: "clear" });
    setEnrolled([]);
    allow(false);
    notify("Recognition data deleted.");
  }

  async function start() {
    if (!navigator.mediaDevices?.getUserMedia)
      throw new Error("Camera unavailable. Use HTTPS or localhost, or select a person manually.");
    const media = await navigator.mediaDevices.getUserMedia({
      video: { facingMode: { ideal: "environment" } }, audio: false,
    }).catch(() => { throw new Error("Camera unavailable. Check camera permission or select a person manually."); });
    if (!mounted.current || document.hidden || !video.current) {
      media.getTracks().forEach(track => track.stop());
      return;
    }
    stream.current = media;
    video.current.srcObject = media;
    showCamera(true);
    await video.current.play();
  }

  async function check() {
    const source = video.current;
    if (!source || !stream.current || !consent) return;
    const canvas = frame(source, source.videoWidth, source.videoHeight);
    stop();
    const embedding = await describe(canvas);
    if (!mounted.current) return;
    const result = await recognition({ action: "match", version: FACE_VERSION, consent, embedding });
    const match = people.find(p => p.id === result.candidate);
    allow(false);
    if (match) suggest(match);
    else notify("No clear match. Try again or choose a person manually.");
  }

  async function reveal(match: Contact) {
    const response = await fetch("/api/memories?personId=" + match.id, { cache: "no-store" });
    if (!response.ok) throw new Error("Could not load memories. Refresh people and try again.");
    const result = await response.json();
    if (result.photo_url !== match.photo_url || result.full_name !== match.full_name)
      throw new Error("This profile has changed. Refresh people before trying again.");
    if (mounted.current) onConfirm?.(match.id, result.memories);
  }

  if (person && !person.photo_url && !saved) return null;
  return <div className="recognition">
    <h3>Face recognition</h3>
    <fieldset disabled={busy}>
      {person ? saved ? <p>{saved.active ? "Enrolled for recognition." : "Model changed. Delete this descriptor and enroll again."}</p> : <>
        <p>Save a numeric face descriptor from this photo in your account until you delete it or the photo changes. Only enroll someone who agreed to this use.</p>
        <label><input type="checkbox" checked={consent} onChange={e => allow(e.target.checked)} /> {person.full_name} agreed to face recognition and I consent to storing their descriptor.</label>
        <button disabled={!consent} onClick={() => run(enroll)}>Enroll face</button>
      </> : <>
        {!enrolled.some(row => row.active) ? <p>Open a person’s photo to enroll them with permission.</p> :
          candidate ? <>
            <p>Possible match. This can be wrong. Is this {candidate.full_name} ({candidate.relationship})?</p>
            {candidate.photo_url?.startsWith("/api/photo?") &&
              <Image unoptimized alt={candidate.full_name} src={candidate.photo_url} width={200} height={200} />}
            <button onClick={() => run(() => reveal(candidate))}>Yes, show memories</button>
            <button className="secondary" onClick={() => suggest(undefined)}>No, choose manually</button>
          </> : <>
            <p>Point at one consenting person. One frame is processed here. Only a numeric descriptor goes to the server for comparison and is not saved.</p>
            {!camera && <label><input type="checkbox" checked={consent} onChange={e => allow(e.target.checked)} /> I have permission to check this face.</label>}
            {camera ? <>
              <button onClick={() => run(check)}>Check face</button>
              <button className="secondary" onClick={() => { stop(); allow(false); }}>Stop camera</button>
            </> : <button disabled={!consent} onClick={() => run(start)}>Start camera</button>}
          </>}
        <video hidden={!camera} ref={video} muted playsInline aria-label="Camera preview" />
      </>}
      {(person ? !!saved : enrolled.length > 0) && <button className="danger" onClick={() => run(forget)}>
        {person ? "Delete saved face" : "Delete all saved faces"}
      </button>}
    </fieldset>
    <div role="status">{busy ? "Working… First use downloads the face models." : notice}</div>
  </div>;
}
