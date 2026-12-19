import pool from "@/lib/db";

export async function GET() {
  try {
    const result = await pool.query(`
      SELECT
        p.id,
        p.full_name,
        p.relationship,
        p.photo_url,
        COALESCE(
          jsonb_agg(m.content ORDER BY m.created_at)
          FILTER (WHERE m.id IS NOT NULL),
          '[]'::jsonb
        ) AS memories
      FROM people p
      LEFT JOIN memories m
        ON p.id = m.person_id
        AND m.status = 'approved'
      WHERE p.assisted_user_id = $1
      GROUP BY p.id
      ORDER BY p.full_name
    `, ["00000000-0000-4000-8000-000000000201"]);

    return Response.json(result.rows, {
      headers: { "Cache-Control": "no-store" }
    });
  } catch (error) {
    console.error(error);

    return Response.json(
      { error: "Failed to retrieve people" },
      { status: 500 }
    );
  }
}