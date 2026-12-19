"use client";

import { useEffect, useRef, useState } from "react";
import Script from "next/script";
import Link from "next/link";

type FaceAPI = typeof import("face-api.js");

type Candidate = {
  personId: string;
  name: string;
  relationship: string;
};

type Profile = {
  id: string;
  full_name: string;
  relationship: string;
  memories: string[];
};

function getAPI() {
  return (window as unknown as { faceapi: FaceAPI }).faceapi;
}

export default function DemoPage() {
  const video = useRef<HTMLVideoElement>(null);
  const stream = useRef<MediaStream | null>(null);
  const consentRef = useRef(false);
  const candidateRef = useRef<string | null>(null);
  const confirmedRef = useRef<string | null>(null);
  const rejectedRef = useRef<string | null>(null);

  const [ready, setReady] = useState(false);
  const [consent, setConsent] = useState(false);
  const [cameraOn, setCameraOn] = useState(false);
  const [starting, setStarting] = useState(false);
  const [candidate, setCandidate] = useState<Candidate | null>(null);
  const [profile, setProfile] = useState<Profile | null>(null);
  const [confirming, setConfirming] = useState(false);
  const [status, setStatus] = useState("Loading AI models...");

  async function loadModels() {
    try {
      const api = getAPI();

      await Promise.all([
        api.nets.tinyFaceDetector.loadFromUri("/models"),
        api.nets.faceLandmark68TinyNet.loadFromUri("/models"),
        api.nets.faceRecognitionNet.loadFromUri("/models")
      ]);

      setReady(true);
      setStatus("Ready to start");
    } catch {
      setStatus("Unable to load AI models");
    }
  }

  async function start() {
    if (!consentRef.current || !ready || starting || cameraOn) return;

    setStarting(true);

    try {
      const media = await navigator.mediaDevices.getUserMedia({
        video: { facingMode: "user" },
        audio: false
      });

      if (!consentRef.current || !video.current) {
        media.getTracks().forEach(track => track.stop());
        return;
      }

      stream.current = media;
      video.current.srcObject = media;
      await video.current.play();

      setCameraOn(true);
      setStatus("Looking for a familiar person...");

    } catch {
      stream.current?.getTracks().forEach(track => track.stop());
      stream.current = null;
      setStatus("Unable to access camera");
    } finally {
      setStarting(false);
    }
  }

  function stop() {
    consentRef.current = false;

    stream.current?.getTracks().forEach(track => track.stop());
    stream.current = null;

    if (video.current) video.current.srcObject = null;

    candidateRef.current = null;
    confirmedRef.current = null;
    rejectedRef.current = null;

    setConsent(false);
    setCameraOn(false);
    setCandidate(null);
    setProfile(null);
    setStatus("Camera stopped");
  }

  useEffect(() => {
    return () => {
      consentRef.current = false;
      stream.current?.getTracks().forEach(track => track.stop());
    };
  }, []);

  useEffect(() => {
    if (!cameraOn) return;

    let cancelled = false;
    let busy = false;
    let previousId: string | null = null;
    let matches = 0;

    const controller = new AbortController();

    function clearIdentity() {
      candidateRef.current = null;
      confirmedRef.current = null;
      setCandidate(null);
      setProfile(null);
    }

    async function scan() {
      if (cancelled || busy || !consentRef.current ||
          !video.current || video.current.readyState < 2) return;

      busy = true;

      try {
        const api = getAPI();

        const faces = await api
          .detectAllFaces(video.current, new api.TinyFaceDetectorOptions())
          .withFaceLandmarks(true)
          .withFaceDescriptors();

        if (cancelled || !consentRef.current) return;

        if (faces.length !== 1) {
          previousId = null;
          matches = 0;
          rejectedRef.current = null;
          clearIdentity();

          setStatus(faces.length > 1
            ? "Please show one person at a time."
            : "Waiting for a face...");

          return;
        }

        const response = await fetch("/api/recognize", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          signal: controller.signal,
          body: JSON.stringify({
            embedding: Array.from(faces[0].descriptor),
            consent: true
          })
        });

        if (!response.ok) throw new Error("Recognition failed");

        const result = await response.json();

        if (cancelled || !consentRef.current) return;

        if (result.status !== "candidate") {
          previousId = null;
          matches = 0;
          rejectedRef.current = null;
          clearIdentity();
          setStatus("Unknown person");
          return;
        }

        if (rejectedRef.current === result.personId) return;

        rejectedRef.current = null;

        if (previousId !== result.personId) {
          clearIdentity();
          previousId = result.personId;
          matches = 1;
          setStatus("Verifying familiar face...");
          return;
        }

        matches++;

        if (matches >= 2) {
          candidateRef.current = result.personId;
          setCandidate(result);

          if (confirmedRef.current !== result.personId) {
            setStatus("Possible match — please confirm");
          }
        }

      } catch {
        if (!cancelled && consentRef.current) {
          clearIdentity();
          setStatus("Recognition unavailable");
        }
      } finally {
        busy = false;
      }
    }

    const timer = window.setInterval(() => { void scan(); }, 1200);

    return () => {
      cancelled = true;
      controller.abort();
      window.clearInterval(timer);
    };
  }, [cameraOn]);

  async function confirmPerson() {
    if (!candidate || confirming) return;

    const id = candidate.personId;
    setConfirming(true);

    try {
      const response = await fetch(`/api/memories?personId=${id}`, {
        cache: "no-store"
      });

      if (!response.ok) throw new Error("Memory retrieval failed");

      const data = await response.json();

      if (candidateRef.current === id && consentRef.current) {
        confirmedRef.current = id;
        setProfile(data);
        setStatus("Identity confirmed");
      }

    } catch {
      setStatus("Unable to retrieve memories");
    } finally {
      setConfirming(false);
    }
  }

  function rejectPerson() {
    rejectedRef.current = candidateRef.current;
    candidateRef.current = null;
    confirmedRef.current = null;
    setCandidate(null);
    setProfile(null);
    setStatus("Match rejected");
  }

  return (
    <main className="min-h-dvh bg-slate-950 text-white">
      <Script src="/face-api.min.js" onReady={() => { void loadModels(); }} />

      <header className="flex flex-wrap items-center justify-between gap-4 p-5">
        <h1 className="text-2xl font-bold">Memory Assist</h1>

        <Link href="/caregiver/enroll"
          className="rounded-xl bg-teal-600 px-5 py-3 font-semibold">
          + Add Person
        </Link>
      </header>

      <section className="relative mx-4 min-h-[420px] h-[75dvh] overflow-hidden rounded-3xl bg-slate-900">

        <video ref={video} autoPlay muted playsInline
          className="absolute inset-0 h-full w-full object-cover" />

        {!cameraOn && (
          <div className="absolute inset-0 flex items-center justify-center bg-slate-900">
            <div className="max-w-sm space-y-6 p-6 text-center">

              <h2 className="text-3xl font-semibold">Welcome back</h2>

              <label className="flex items-center gap-3 text-left">
                <input type="checkbox" checked={consent}
                  onChange={e => {
                    if (!e.target.checked) stop();
                    else {
                      consentRef.current = true;
                      setConsent(true);
                    }
                  }}
                  className="h-5 w-5"
                />
                <span>I consent to local facial recognition.</span>
              </label>

              <button
                disabled={!ready || !consent || starting}
                onClick={start}
                className="w-full rounded-xl bg-teal-600 p-4 text-lg font-semibold disabled:opacity-40">
                {starting ? "Starting..." : "Start Camera"}
              </button>
            </div>
          </div>
        )}

        {cameraOn && candidate && (
          <div className="absolute bottom-5 right-5 w-[calc(100%-40px)] max-w-sm rounded-2xl border border-white/20 bg-slate-950/85 p-6 backdrop-blur-md">

            <p className="mb-2 text-sm text-teal-300">
              {profile ? "Identity confirmed" : "Possible familiar person"}
            </p>

            <h2 className="text-3xl font-bold">
              {candidate.name}
            </h2>

            <p className="mt-1 text-lg text-teal-200">
              {candidate.relationship}
            </p>

            {profile ? (
              <ul className="mt-4 space-y-3 text-lg">
                {profile.memories.slice(0, 3).map((memory, i) => (
                  <li key={i}>{memory}</li>
                ))}
              </ul>
            ) : (
              <div className="mt-5 space-y-3">
                <button onClick={confirmPerson} disabled={confirming}
                  className="w-full rounded-xl bg-teal-600 p-3 font-semibold">
                  {confirming ? "Loading..." : "Confirm identity"}
                </button>
                <button onClick={rejectPerson}
                  className="w-full rounded-xl border border-white/30 p-3">
                  Not this person
                </button>
              </div>
            )}

          </div>
        )}

      </section>

      <footer className="flex flex-wrap items-center justify-between gap-4 p-5">
        <p role="status" className="text-lg">{status}</p>

        {(cameraOn || starting) && (
          <button onClick={stop}
            className="rounded-xl bg-white/10 px-5 py-3">
            Stop Camera
          </button>
        )}
      </footer>
    </main>
  );
}
