import pool from "@/lib/db";
import type { PoolClient } from "pg";

const DEMO_USER = "00000000-0000-4000-8000-000000000201";

const origins = new Set([
  "http://localhost:3000",
  "http://127.0.0.1:3000"
]);

function validEmbedding(value: unknown): value is number[] {
  return Array.isArray(value) &&
    value.length === 128 &&
    value.every(n => typeof n === "number" && Number.isFinite(n) && Math.abs(n) < 10) &&
    value.some(n => Math.abs(n) > 0.001);
}

export async function POST(request: Request) {
  if (!origins.has(request.headers.get("origin") ?? "")) {
    return Response.json({ error: "Local enrollment only" }, { status: 403 });
  }

  const body = await request.json().catch(() => null);

  if (!body || body.consent !== true) {
    return Response.json({ error: "Enrollment consent is required" }, { status: 400 });
  }

  const fullName = typeof body.fullName === "string" ? body.fullName.trim() : "";
  const relationship = typeof body.relationship === "string" ? body.relationship.trim() : "";
  const personId = typeof body.personId === "string" ? body.personId : null;
  const embeddings = body.embeddings;
  const memories = body.memories ?? [];

  if (
    !Array.isArray(embeddings) ||
    embeddings.length < 1 ||
    embeddings.length > 8 ||
    !embeddings.every(validEmbedding)
  ) {
    return Response.json({ error: "Valid facial embeddings are required" }, { status: 400 });
  }

  if (!personId && (!fullName || !relationship || fullName.length > 100 || relationship.length > 100)) {
    return Response.json({ error: "Valid name and relationship are required" }, { status: 400 });
  }

  if (personId && !/^[0-9a-f-]{36}$/i.test(personId)) {
    return Response.json({ error: "Invalid person ID" }, { status: 400 });
  }

  if (
    !Array.isArray(memories) ||
    memories.length > 5 ||
    !memories.every(m => typeof m === "string" && m.trim().length > 0 && m.length <= 500)
  ) {
    return Response.json({ error: "Invalid memories" }, { status: 400 });
  }

  let client: PoolClient | undefined;

  try {
    client = await pool.connect();
    await client.query("BEGIN");

    let id = personId;

    if (id) {
      const existing = await client.query(`
        SELECT id FROM people
        WHERE id = $1 AND assisted_user_id = $2
        FOR UPDATE
      `, [id, DEMO_USER]);

      if (!existing.rowCount) {
        await client.query("ROLLBACK");
        return Response.json({ error: "Person not found" }, { status: 404 });
      }
    } else {
      const person = await client.query(`
        INSERT INTO people (assisted_user_id, full_name, relationship)
        VALUES ($1, $2, $3)
        RETURNING id
      `, [DEMO_USER, fullName, relationship]);

      id = person.rows[0].id;
    }

    const count = await client.query(`
      SELECT COUNT(*) FROM face_embeddings
      WHERE person_id = $1 AND model_name = 'face-api.js'
    `, [id]);

    if (Number(count.rows[0].count) + embeddings.length > 24) {
      await client.query("ROLLBACK");
      return Response.json({ error: "Too many enrolled reference photos" }, { status: 400 });
    }

    for (const embedding of embeddings) {
      await client.query(`
        INSERT INTO face_embeddings
          (person_id, embedding, model_name, model_version, consented_at)
        VALUES ($1, $2::vector, 'face-api.js', '0.22.2', NOW())
      `, [id, `[${embedding.join(",")}]`]);
    }

    for (const memory of memories) {
      await client.query(`
        INSERT INTO memories
          (person_id, content, status, source, consented_at)
        VALUES ($1, $2, $3, 'manual', NOW())
      `, [
        id,
        memory.trim(),
        body.approveMemories === true ? "approved" : "pending"
      ]);
    }

    await client.query("COMMIT");

    return Response.json({
      status: "enrolled",
      personId: id,
      referenceCount: embeddings.length
    }, { status: 201 });

  } catch {
    if (client) await client.query("ROLLBACK").catch(() => {});
    return Response.json({ error: "Enrollment failed" }, { status: 500 });
  } finally {
    client?.release();
  }
}
