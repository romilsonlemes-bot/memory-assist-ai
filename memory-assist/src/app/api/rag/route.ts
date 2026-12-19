import { generateText } from "@/lib/local-ai";
import pool from "@/lib/db";
import { pipeline } from "@huggingface/transformers";

const MODEL = "Xenova/all-MiniLM-L6-v2";

const loadModel = () => pipeline("feature-extraction", MODEL);
let modelPromise: ReturnType<typeof loadModel> | undefined;

async function embedText(text: string) {
  modelPromise ??= loadModel();

  const model = await modelPromise;

  const result = await model(text, {
    pooling: "mean",
    normalize: true
  });

  return JSON.stringify(Array.from(result.data as Float32Array));
}

export async function POST(request: Request) {
  try {
    const { personId, query } = await request.json();

    if (typeof personId !== "string" || typeof query !== "string" || !query.trim()) {
      return Response.json({ error: "Person ID and query required" }, { status: 400 });
    }

    const demoUserId = "00000000-0000-4000-8000-000000000201";

    const memories = await pool.query(`
      SELECT m.id, m.content
      FROM memories m
      JOIN people p ON p.id = m.person_id
      WHERE p.id::text = $1
        AND p.assisted_user_id = $2
        AND m.status = 'approved'
    `, [personId, demoUserId]);

    for (const memory of memories.rows) {
      const embedding = await embedText(memory.content);

      await pool.query(`
        UPDATE memories
        SET embedding = $1::vector, embedding_model = $2
        WHERE id = $3 AND status = 'approved' AND content = $4
      `, [embedding, MODEL, memory.id, memory.content]);
    }

    const queryVector = await embedText(query);

    const result = await pool.query(`
      SELECT m.id, m.content,
        1 - (m.embedding <=> $1::vector) AS similarity
      FROM memories m
      JOIN people p ON p.id = m.person_id
      WHERE p.id::text = $2
        AND p.assisted_user_id = $3
        AND m.status = 'approved'
        AND m.embedding_model = $4
      ORDER BY m.embedding <=> $1::vector
      LIMIT 3
    `, [queryVector, personId, demoUserId, MODEL]);

    const source = result.rows[0]?.content ?? "";

const generated = source
  ? await generateText(
      "Answer by quoting the provided memory. Do not invent facts.",
      `Approved memory: ${source}\nQuestion: ${query}`
    )
  : "";

const grounded = generated.length > 0 &&
  source.toLowerCase().includes(generated.toLowerCase());

return Response.json({
  memories: result.rows,
  draftAnswer: grounded ? generated : source || "No approved memories found.",
  closestApprovedMemory: source,
  requiresReview: true
});
} catch (error) {
    console.error("Memory retrieval failed", error);
    return Response.json({ error: "Retrieval failed" }, { status: 500 });
  }
}

