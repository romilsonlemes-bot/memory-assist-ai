"use client";

import Script from "next/script";
import { useEffect, useRef, useState } from "react";

type FaceAPI = typeof import("face-api.js");
type Person = {
  id: string;
  full_name: string;
  relationship: string;
  memories: string[];
};

const getAPI = () =>
  (window as unknown as Window & { faceapi: FaceAPI }).faceapi;

export default function Demo() {
  const video = useRef<HTMLVideoElement>(null);
  const stream = useRef<MediaStream | null>(null);
  const references = useRef<Float32Array[]>([]);
  const consentRef = useRef(false);

  const [ready, setReady] = useState(false);
  const [consent, setConsent] = useState(false);
  const [cameraOn, setCameraOn] = useState(false);
  const [loading, setLoading] = useState(false);
  const [candidate, setCandidate] = useState(false);
  const [confirmed, setConfirmed] = useState(false);
  const [profile, setProfile] = useState<Person | null>(null);
  const [count, setCount] = useState(0);
  const [status, setStatus] = useState("Loading recognition models...");

  async function loadModels() {
    try {
      const api = getAPI();
      await Promise.all([
        api.nets.tinyFaceDetector.loadFromUri("/models"),
        api.nets.faceLandmark68TinyNet.loadFromUri("/models"),
        api.nets.faceRecognitionNet.loadFromUri("/models")
      ]);
      setReady(true);
      setStatus("Ready");
    } catch {
      setStatus("Failed to load recognition models");
    }
  }

  async function detect(input: HTMLImageElement | HTMLVideoElement) {
    return getAPI().detectAllFaces(
      input,
      new (getAPI().TinyFaceDetectorOptions)({
        inputSize: 320,
        scoreThreshold: 0.35
      })
    ).withFaceLandmarks(true).withFaceDescriptors();
  }

  async function start() {
    if (!consentRef.current) return;

    setLoading(true);
    setStatus("Loading private reference photographs...");

    try {
      const response = await fetch("/api/demo-references", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ consent: true })
      });

      const data = await response.json();
      if (!response.ok) throw new Error(data.error);

      const vectors: Float32Array[] = [];

      for (const source of data.images as string[]) {
        if (!consentRef.current) return;

        const image = new Image();
        image.src = source;
        await image.decode();

        const faces = await detect(image);

        if (faces.length === 1) {
          vectors.push(faces[0].descriptor);
        }
      }

      if (!vectors.length) {
        throw new Error("No valid reference faces detected.");
      }

      references.current = vectors;
      setCount(vectors.length);

      const memoryResponse = await fetch(
        `/api/memories?personId=${data.personId}`
      );

      if (!memoryResponse.ok) throw new Error("Profile unavailable");

      setProfile(await memoryResponse.json());

      if (!consentRef.current) return;

      const media = await navigator.mediaDevices.getUserMedia({
        video: true,
        audio: false
      });

      if (!consentRef.current) {
        media.getTracks().forEach(t => t.stop());
        return;
      }

      stream.current = media;

      if (video.current) {
        video.current.srcObject = media;
        await video.current.play();
      }

      setCameraOn(true);
      setStatus("Automatic recognition active");

    } catch (error) {
      setStatus(error instanceof Error ? error.message : "Camera failed");
    } finally {
      setLoading(false);
    }
  }

  function stop() {
    consentRef.current = false;
    stream.current?.getTracks().forEach(t => t.stop());
    stream.current = null;
    references.current = [];

    if (video.current) video.current.srcObject = null;

    setCameraOn(false);
    setCandidate(false);
    setConfirmed(false);
    setConsent(false);
    setCount(0);
    setStatus("Stopped");
  }

  useEffect(() => {
    if (!cameraOn || !consent) return;

    let active = true;
    let busy = false;
    let hits = 0;
    let misses = 0;

    const timer = setInterval(async () => {
      if (!active || busy || !video.current ||
          video.current.readyState < 2) return;

      busy = true;

      try {
        const faces = await getAPI().detectAllFaces(
          video.current,
          new (getAPI().TinyFaceDetectorOptions)({
            inputSize: 320,
            scoreThreshold: 0.35
          })
        ).withFaceLandmarks(true).withFaceDescriptors();

        if (!active || !consentRef.current) return;

        let matched = false;

        if (faces.length === 1 && references.current.length) {
          const live = faces[0].descriptor;

          const distance = Math.min(...references.current.map(ref =>
            Math.sqrt(live.reduce(
              (sum, value, i) => sum + (value - ref[i]) ** 2, 0
            ))
          ));

          matched = distance <= 0.45;
        }

        if (matched) {
          misses = 0;
          hits++;

          if (hits >= 2) {
            setCandidate(true);
            setStatus("Familiar face matched");
          }
        } else {
          hits = 0;
          misses++;

          if (misses >= 2) {
            setCandidate(false);
            setConfirmed(false);
            setStatus("Waiting for a confident match...");
          }
        }

      } catch {
        setStatus("Unable to process camera frame");
      } finally {
        busy = false;
      }

    }, 1000);

    return () => {
      active = false;
      clearInterval(timer);
    };
  }, [cameraOn, consent]);

  useEffect(() => {
    return () => {
      stream.current?.getTracks().forEach(t => t.stop());
    };
  }, []);

  return (
    <main className="relative h-dvh w-full overflow-hidden bg-slate-950 text-white">
      <Script src="/face-api.min.js" onReady={() => { void loadModels(); }}/>

      <video
        ref={video}
        autoPlay
        muted
        playsInline
        className="absolute inset-0 h-full w-full object-cover"
      />

      <div className="pointer-events-none absolute inset-0 bg-gradient-to-b from-black/40 via-transparent to-black/30"/>

      <header className="absolute inset-x-0 top-0 flex items-center justify-between p-6">
        <h1 className="text-xl font-semibold tracking-tight">
          Memory Assist
        </h1>

        <div role="status" className="flex items-center gap-2 rounded-full border border-white/20 bg-black/50 px-4 py-2 text-sm backdrop-blur-lg">
          <span className={`h-2 w-2 rounded-full ${cameraOn ? "bg-emerald-400" : "bg-amber-400"}`}/>
          {cameraOn ? "Recognition active" : status}
        </div>
      </header>

      {!cameraOn && (
        <div className="absolute inset-0 flex items-center justify-center p-6">
          <section className="w-full max-w-md rounded-3xl border border-white/10 bg-white/10 p-8 shadow-2xl backdrop-blur-xl">
            <h2 className="text-3xl font-semibold">Start recognition</h2>

            <p className="mt-3 text-slate-300">
              Your private reference photographs will load automatically.
            </p>

            <label className="my-6 flex items-start gap-3">
              <input
                type="checkbox"
                checked={consent}
                onChange={e => {
                  consentRef.current = e.target.checked;
                  setConsent(e.target.checked);
                  if (!e.target.checked) stop();
                }}
                className="mt-1 h-5 w-5"
              />
              Abhinand has consented to facial processing.
            </label>

            <button
              disabled={!ready || !consent || loading}
              onClick={start}
              className="w-full rounded-xl bg-teal-600 px-5 py-4 text-lg font-semibold text-white transition hover:bg-teal-500 disabled:opacity-40"
            >
              {loading ? "Preparing reference images..." : "Start camera"}
            </button>
          </section>
        </div>
      )}

      {cameraOn && candidate && profile && (
        <section className="absolute bottom-24 left-4 right-4 sm:bottom-auto sm:left-auto sm:right-8 sm:top-1/2 sm:w-96 sm:-translate-y-1/2">
          <div className="overflow-hidden rounded-3xl border border-white/20 bg-[#102f31]/85 shadow-2xl backdrop-blur-xl">
            <div className="p-6">
              <p className="mb-2 text-sm text-teal-300">
                {confirmed ? "Identity confirmed" : "Possible match"}
              </p>

              <h2 className="text-4xl font-bold">
                {profile.full_name}
              </h2>

              <p className="mt-2 text-xl font-medium text-teal-200">
                Your {profile.relationship.toLowerCase()}
              </p>

              {confirmed && profile.memories.length > 0 && (
                <p className="mt-5 border-t border-white/20 pt-5 text-xl leading-relaxed">
                  {profile.memories.at(-1)}
                </p>
              )}

              {!confirmed && (
                <div className="mt-5 flex gap-3">
                  <button onClick={() => setConfirmed(true)}
                    className="rounded-xl bg-teal-500 px-5 py-3 font-semibold">
                    Confirm
                  </button>

                  <button onClick={stop}
                    className="rounded-xl border border-white/30 px-5 py-3">
                    Not sure
                  </button>
                </div>
              )}
            </div>
          </div>
        </section>
      )}

      {cameraOn && (
        <footer className="absolute inset-x-0 bottom-0 flex items-center justify-between p-6">
          <span className="rounded-full bg-black/50 px-4 py-2 text-sm backdrop-blur">
            {count} references · {status}
          </span>

          <button onClick={stop}
            className="rounded-full border border-white/20 bg-black/50 px-5 py-3 backdrop-blur">
            Stop camera
          </button>
        </footer>
      )}
    </main>
  );
}

