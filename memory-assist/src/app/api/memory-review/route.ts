import pool from "@/lib/db";

const DEMO_USER = "00000000-0000-4000-8000-000000000201";

export async function GET() {
  const result = await pool.query(`
    SELECT m.id, m.content, m.status, p.full_name
    FROM memories m
    JOIN people p ON m.person_id = p.id
    WHERE p.assisted_user_id = $1
      AND m.status = 'pending'
      AND m.source = 'conversation'
    ORDER BY m.created_at DESC
  `, [DEMO_USER]);

  return Response.json({
    drafts: result.rows
  }, {
    headers: { "Cache-Control": "no-store" }
  });
}

export async function PATCH(request: Request) {
  try {
    const body = await request.json().catch(() => null);

    if (
      !body ||
      typeof body.memoryId !== "string" ||
      !["approved", "rejected"].includes(body.decision)
    ) {
      return Response.json(
        { error: "Invalid review request" },
        { status: 400 }
      );
    }

    if (
      body.decision === "approved" &&
      (typeof body.content !== "string" || !body.content.trim())
    ) {
      return Response.json(
        { error: "Reviewed memory content is required" },
        { status: 400 }
      );
    }

    const result = await pool.query(`
      UPDATE memories m
      SET status = $1,
          content = COALESCE($2::text, m.content),
          embedding = NULL,
          embedding_model = NULL
      FROM people p
      WHERE m.person_id = p.id
        AND m.id::text = $3
        AND p.assisted_user_id = $4
        AND m.status = 'pending'
        AND m.source = 'conversation'
        AND m.consented_at IS NOT NULL
      RETURNING m.id, m.content, m.status
    `, [
      body.decision,
      body.decision === "approved" ? body.content.trim() : null,
      body.memoryId,
      DEMO_USER
    ]);

    if (!result.rows.length) {
      return Response.json(
        { error: "Pending memory not found" },
        { status: 404 }
      );
    }

    return Response.json(result.rows[0]);

  } catch (error) {
    console.error("Memory review failed", error);
    return Response.json(
      { error: "Memory review failed" },
      { status: 500 }
    );
  }
}
