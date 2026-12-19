"use client";

import { useEffect, useRef, useState } from "react";
import type { FormEvent } from "react";
import Script from "next/script";
import Link from "next/link";

type FaceAPI = typeof import("face-api.js");

type Person = {
  id: string;
  full_name: string;
  relationship: string;
};

function getFaceAPI() {
  return (window as unknown as { faceapi: FaceAPI }).faceapi;
}

async function getPeople(): Promise<Person[]> {
  const response = await fetch("/api/people", { cache: "no-store" });
  if (!response.ok) throw new Error("Unable to load people");
  return response.json();
}

export default function EnrollmentPage() {
  const [people, setPeople] = useState<Person[]>([]);
  const [selected, setSelected] = useState("new");
  const [name, setName] = useState("");
  const [relationship, setRelationship] = useState("");
  const [memories, setMemories] = useState("");
  const [files, setFiles] = useState<File[]>([]);
  const [consent, setConsent] = useState(false);
  const [approve, setApprove] = useState(false);
  const [ready, setReady] = useState(false);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState("Loading AI models...");
  const fileInput = useRef<HTMLInputElement>(null);

  useEffect(() => {
    void getPeople().then(setPeople).catch(() => {
      setMessage("Unable to load registered people.");
    });
  }, []);

  async function loadModels() {
    try {
      const api = getFaceAPI();

      await Promise.all([
        api.nets.tinyFaceDetector.loadFromUri("/models"),
        api.nets.faceLandmark68TinyNet.loadFromUri("/models"),
        api.nets.faceRecognitionNet.loadFromUri("/models")
      ]);

      setReady(true);
      setMessage("Ready to enroll.");
    } catch {
      setMessage("Unable to load facial recognition models.");
    }
  }

  async function enroll(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();

    if (!consent || !ready || !files.length) return;

    setBusy(true);
    setMessage("Processing reference photographs...");

    try {
      if (files.length > 8) {
        throw new Error("Upload a maximum of 8 photos at a time.");
      }

      const api = getFaceAPI();
      const embeddings: number[][] = [];

      for (const file of files) {
        if (!["image/jpeg", "image/png"].includes(file.type) || file.size > 5 * 1024 * 1024) {
          throw new Error("Use JPEG or PNG photographs under 5 MB.");
        }

        const url = URL.createObjectURL(file);

        try {
          const image = new Image();
          image.src = url;
          await image.decode();

          const faces = await api
            .detectAllFaces(image, new api.TinyFaceDetectorOptions())
            .withFaceLandmarks(true)
            .withFaceDescriptors();

          if (faces.length !== 1) {
            throw new Error(`${file.name}: photograph must contain exactly one detectable face.`);
          }

          embeddings.push(Array.from(faces[0].descriptor));
        } finally {
          URL.revokeObjectURL(url);
        }
      }

      const response = await fetch("/api/enrollment", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          personId: selected === "new" ? undefined : selected,
          fullName: name,
          relationship,
          memories: memories.split("\n").map(s => s.trim()).filter(Boolean),
          embeddings,
          consent,
          approveMemories: approve
        })
      });

      const result = await response.json();

      if (!response.ok) throw new Error(result.error || "Enrollment failed.");

      setMessage(`Successfully enrolled ${result.referenceCount} reference photographs.`);
      setPeople(await getPeople());
      setFiles([]);
      setConsent(false);
      setApprove(false);
      setName("");
      setRelationship("");
      setMemories("");

      if (fileInput.current) fileInput.current.value = "";

    } catch (error) {
      setMessage(error instanceof Error ? error.message : "Enrollment failed.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <main className="min-h-screen bg-slate-100 p-6 text-slate-900">
      <Script src="/face-api.min.js" onReady={() => { void loadModels(); }} />

      <div className="mx-auto max-w-2xl">
        <Link href="/demo" className="text-teal-700 font-medium">
          Back to camera
        </Link>

        <h1 className="mt-6 text-4xl font-bold">Add Person</h1>
        <p className="mt-2 text-slate-600">
          Register a familiar person or add more reference photos.
        </p>

        <form onSubmit={enroll} className="mt-8 space-y-6 rounded-3xl bg-white p-8 shadow-sm">

          <label className="block">
            <span className="font-semibold">Person</span>
            <select
              value={selected}
              onChange={e => setSelected(e.target.value)}
              className="mt-2 w-full rounded-xl border p-3"
            >
              <option value="new">Register a new person</option>
              {people.map(person => (
                <option key={person.id} value={person.id}>
                  {person.full_name} — {person.relationship}
                </option>
              ))}
            </select>
          </label>

          {selected === "new" && (
            <>
              <label className="block">
                <span className="font-semibold">Full name</span>
                <input required maxLength={100} value={name}
                  onChange={e => setName(e.target.value)}
                  className="mt-2 w-full rounded-xl border p-3"
                />
              </label>

              <label className="block">
                <span className="font-semibold">Relationship</span>
                <input required maxLength={100} value={relationship}
                  onChange={e => setRelationship(e.target.value)}
                  placeholder="Friend, brother, daughter..."
                  className="mt-2 w-full rounded-xl border p-3"
                />
              </label>
            </>
          )}

          <label className="block">
            <span className="font-semibold">Personal memories</span>
            <textarea value={memories}
              onChange={e => setMemories(e.target.value)}
              placeholder="Enter one memory per line"
              rows={4}
              className="mt-2 w-full rounded-xl border p-3"
            />
          </label>

          <label className="flex items-start gap-3">
            <input type="checkbox" checked={approve}
              onChange={e => setApprove(e.target.checked)}
              className="mt-1 h-5 w-5"
            />
            <span>I have reviewed and approve these memories.</span>
          </label>

          <label className="block rounded-2xl border border-dashed p-5">
            <span className="font-semibold">Reference photographs</span>
            <input ref={fileInput} type="file"
              accept="image/jpeg,image/png" multiple required
              onChange={e => setFiles(Array.from(e.target.files ?? []))}
              className="mt-4 block w-full"
            />
            <p className="mt-3 text-sm text-slate-500">
              {files.length} photos selected. Use clear, individual portraits.
            </p>
          </label>

          <label className="flex items-start gap-3">
            <input type="checkbox" checked={consent}
              onChange={e => setConsent(e.target.checked)}
              className="mt-1 h-5 w-5"
            />
            <span>
              The person has consented to local facial recognition and storage of facial embeddings.
            </span>
          </label>

          <button type="submit" disabled={!ready || !consent || busy}
            className="w-full rounded-xl bg-teal-700 p-4 text-lg font-semibold text-white disabled:opacity-40">
            {busy ? "Enrolling..." : "Save Person"}
          </button>

          <p role="status" className="text-center text-slate-700">{message}</p>
        </form>
      </div>
    </main>
  );
}
