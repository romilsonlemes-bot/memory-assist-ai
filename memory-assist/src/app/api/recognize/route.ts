import pool from "@/lib/db";

const DEMO_USER = "00000000-0000-4000-8000-000000000201";
const MAX_DISTANCE = 0.45;
const MIN_MARGIN = 0.08;

export async function POST(request: Request) {
  const origin = request.headers.get("origin");

  if (origin !== "http://localhost:3000" &&
      origin !== "http://127.0.0.1:3000") {
    return Response.json({ error: "Local recognition only" }, { status: 403 });
  }

  try {
    const body = await request.json();

    if (body.consent !== true) {
      return Response.json({ error: "Consent required" }, { status: 400 });
    }

    const embedding = body.embedding;

    if (
      !Array.isArray(embedding) ||
      embedding.length !== 128 ||
      !embedding.every(n => typeof n === "number" &&
        Number.isFinite(n) && Math.abs(n) < 10) ||
      !embedding.some(n => Math.abs(n) > 0.001)
    ) {
      return Response.json({ error: "Invalid embedding" }, { status: 400 });
    }

    const result = await pool.query(`
      SELECT
        p.id,
        p.full_name,
        p.relationship,
        MIN(f.embedding <-> $1::vector) AS distance
      FROM face_embeddings f
      JOIN people p ON p.id = f.person_id
      WHERE p.assisted_user_id = $2
        AND f.model_name = 'face-api.js'
        AND f.model_version = '0.22.2'
        AND f.consented_at IS NOT NULL
      GROUP BY p.id, p.full_name, p.relationship
      ORDER BY distance ASC
      LIMIT 2
    `, [`[${embedding.join(",")}]`, DEMO_USER]);

    const first = result.rows[0];
    const second = result.rows[1];

    if (!first || Number(first.distance) > MAX_DISTANCE) {
      return Response.json({ status: "unknown" });
    }

    if (second &&
        Number(second.distance) - Number(first.distance) < MIN_MARGIN) {
      return Response.json({ status: "unknown" });
    }

    return Response.json({
      status: "candidate",
      personId: first.id,
      name: first.full_name,
      relationship: first.relationship,
      distance: Number(first.distance),
      requiresConfirmation: true
    });

  } catch {
    return Response.json({ error: "Recognition failed" }, { status: 500 });
  }
}
