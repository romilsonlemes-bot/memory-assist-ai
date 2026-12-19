import pool from "@/lib/db";
import { generateText } from "@/lib/local-ai";
import { pipeline } from "@huggingface/transformers";
import { WaveFile } from "wavefile";

const DEMO_USER = "00000000-0000-4000-8000-000000000201";

const loadWhisper = () => pipeline(
  "automatic-speech-recognition",
  "Xenova/whisper-tiny.en",
  { dtype: "q8" }
);

let whisperPromise: ReturnType<typeof loadWhisper> | undefined;

export async function POST(request: Request) {
  try {
    const form = await request.formData();
    const personId = form.get("personId");
    const audio = form.get("audio");

    if (form.get("consent") !== "true") {
      return Response.json(
        { error: "Recording consent is required" },
        { status: 400 }
      );
    }

    if (
      typeof personId !== "string" ||
      !(audio instanceof File) ||
      audio.size > 5000000
    ) {
      return Response.json(
        { error: "A valid WAV file and person ID are required" },
        { status: 400 }
      );
    }

    const person = await pool.query(
      "SELECT id FROM people WHERE id::text = $1 AND assisted_user_id = $2",
      [personId, DEMO_USER]
    );

    if (!person.rows.length) {
      return Response.json(
        { error: "Person not found" },
        { status: 404 }
      );
    }

    const wav = new WaveFile(
      new Uint8Array(await audio.arrayBuffer())
    );

    wav.toBitDepth("32f");
    wav.toSampleRate(16000);

    const samples = wav.getSamples();
    const channel = Array.isArray(samples) ? samples[0] : samples;
    const pcm = Float32Array.from(channel as unknown as ArrayLike<number>);

    if (!pcm.length || pcm.length > 480000) {
      return Response.json(
        { error: "Use an audio clip of 30 seconds or less" },
        { status: 400 }
      );
    }

    whisperPromise ??= loadWhisper();
    const whisper = await whisperPromise;
    const result = await whisper(pcm);

    const transcript = (
      Array.isArray(result) ? result[0].text : result.text
    ).trim();

    if (!transcript) {
      return Response.json(
        { error: "No speech detected" },
        { status: 400 }
      );
    }

    const summary = await generateText(
      "Summarize this conversation into one concise personal memory. Do not invent information.",
      transcript
    );

    if (!summary.trim()) {
      return Response.json(
        { error: "No summary generated" },
        { status: 422 }
      );
    }

    const saved = await pool.query(`
      INSERT INTO memories
        (person_id, content, status, source, consented_at)
      VALUES ($1, $2, 'pending', 'conversation', NOW())
      RETURNING id, content, status
    `, [personId, summary]);

    return Response.json({
      transcript,
      memory: saved.rows[0],
      requiresApproval: true
    });

  } catch (error) {
    console.error("Conversation processing failed", error);

    return Response.json(
      { error: "Conversation processing failed" },
      { status: 500 }
    );
  }
}

