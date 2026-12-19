import { useEffect, useState, useSyncExternalStore } from "react";

function subscribe(update: () => void) {
  window.addEventListener("reading-options", update);
  return () => window.removeEventListener("reading-options", update);
}

function usePreference(key: string) {
  const enabled = useSyncExternalStore(subscribe,
    () => document.documentElement.classList.contains(key), () => false);
  useEffect(() => {
    try {
      document.documentElement.classList.toggle(key, localStorage.getItem(key) === "true");
      window.dispatchEvent(new Event("reading-options"));
    } catch { /* Storage can be disabled. */ }
  }, [key]);

  function toggle() {
    document.documentElement.classList.toggle(key, !enabled);
    try { localStorage.setItem(key, String(!enabled)); } catch { /* Session only. */ }
    window.dispatchEvent(new Event("reading-options"));
  }
  return [enabled, toggle] as const;
}

export function ReadingOptions() {
  const [large, enlarge] = usePreference("large");
  const [contrast, enhance] = usePreference("contrast");
  return <details className="preferences">
    <summary>Reading options</summary>
    <div className="row">
      <button className="secondary" aria-pressed={large} onClick={enlarge}>Larger text</button>
      <button className="secondary" aria-pressed={contrast} onClick={enhance}>High contrast</button>
    </div>
  </details>;
}

export function ReadAloud({ memories }: { memories: string[] }) {
  const [speaking, setSpeaking] = useState(false);
  const [message, setMessage] = useState("");
  useEffect(() => {
    function stop() {
      window.speechSynthesis?.cancel();
      setSpeaking(false);
    }
    document.addEventListener("visibilitychange", stop);
    return () => {
      document.removeEventListener("visibilitychange", stop);
      window.speechSynthesis?.cancel();
    };
  }, [memories]);

  function read() {
    const synth = window.speechSynthesis;
    if (speaking) {
      setSpeaking(false);
      synth.cancel();
      return;
    }
    const voice = synth?.getVoices().find(v => v.localService && /^en/i.test(v.lang));
    if (!voice) {
      setMessage("An on-device English voice is unavailable. Check your device’s speech settings.");
      return;
    }
    setMessage("");
    setSpeaking(true);
    const parts = memories.flatMap(memory => memory.match(/[\s\S]{1,160}(?:\s|$)|[\s\S]{1,160}/g) ?? []);
    for (const [index, part] of parts.entries()) {
      const utterance = new SpeechSynthesisUtterance(part);
      utterance.voice = voice;
      utterance.rate = 0.9;
      if (index === parts.length - 1) utterance.onend = () => setSpeaking(false);
      utterance.onerror = event => {
        setSpeaking(false);
        if (!["canceled", "interrupted"].includes(event.error)) setMessage("Unable to read aloud.");
      };
      synth.speak(utterance);
    }
  }

  return <>
    <button className="secondary" onClick={read}>{speaking ? "Stop reading" : "Read memories aloud"}</button>
    <div role="status">{message}</div>
  </>;
}
