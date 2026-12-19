import { connection } from "next/server";
import type { NextRequest } from "next/server";
import { authenticate } from "@/lib/auth";
import pool from "@/lib/db";

export async function GET(request: NextRequest) {
  await connection();
  try {
    const userId = await authenticate(request);
    if (userId instanceof Response) return userId;

    const personId = new URL(request.url).searchParams.get("personId");

    if (!personId) {
      return Response.json(
        { error: "Person ID is required" },
        { status: 400 }
      );
    }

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
      WHERE p.id::text = $1
        AND p.assisted_user_id = $2
      GROUP BY p.id
    `, [
      personId,
      userId
    ]);

    if (result.rows.length === 0) {
      return Response.json(
        { error: "Person not found" },
        { status: 404 }
      );
    }

    return Response.json(result.rows[0], {
      headers: { "Cache-Control": "no-store" }
    });

  } catch (error) {
    console.error(error);

    return Response.json(
      { error: "Memory retrieval failed" },
      { status: 500 }
    );
  }
}
