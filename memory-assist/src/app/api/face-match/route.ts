import pool from "@/lib/db";

export async function POST(request: Request) {
  try {
    const { embedding } = await request.json();

    if (
      !Array.isArray(embedding) ||
      embedding.length !== 128 ||
      !embedding.every(
        (value) =>
          typeof value === "number" &&
          Number.isFinite(value)
      )
    ) {
      return Response.json(
        { error: "A valid 128-dimensional embedding is required" },
        { status: 400 }
      );
    }

    const result = await pool.query(`
      SELECT
        p.id,
        p.full_name,
        MIN(f.embedding <-> $1::vector) AS distance
      FROM face_embeddings f
      JOIN people p ON f.person_id = p.id
      WHERE p.assisted_user_id = $2
        AND f.model_name = 'synthetic-test'
        AND f.model_version = '1'
      GROUP BY p.id, p.full_name
      ORDER BY distance ASC
      LIMIT 2
    `, [
      JSON.stringify(embedding),
      "00000000-0000-4000-8000-000000000301"
    ]);

    const best = result.rows[0];
    const second = result.rows[1];

    if (
      !best ||
      Number(best.distance) > 0.25 ||
      (second &&
        Number(second.distance) - Number(best.distance) < 0.1)
    ) {
      return Response.json({
        status: "unknown"
      });
    }

    return Response.json({
      status: "candidate",
      personId: best.id,
      name: best.full_name,
      distance: Number(best.distance),
      requiresConfirmation: true
    });

  } catch (error) {
    console.error("Face matching failed", error);

    return Response.json(
      { error: "Face matching failed" },
      { status: 500 }
    );
  }
}