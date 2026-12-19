import type { NextRequest } from "next/server";
import type { PoolClient } from "pg";
import { randomUUID } from "node:crypto";
import sharp from "sharp";
import { currentAccount, failure, json } from "@/lib/auth";
import pool from "@/lib/db";

async function manager(request: NextRequest) {
  if (request.headers.has("authorization")) return failure("Use a caregiver session.", 403);
  const account = await currentAccount(request);
  if (!account) return failure("Sign in first.", 401);
  const owner = request.nextUrl.searchParams.get("assistedUserId");
  if (!owner || account.role !== "caregiver") return failure("Editing access required.", 403);
  const { rows } = await pool.query(
    `SELECT assisted_user_id FROM caregiver_links
     WHERE caregiver_id=$1 AND assisted_user_id::text=$2 AND can_manage`, [account.id, owner]
  );
  if (!rows.length) return failure("Editing access required.", 403);
  return { owner, caregiver: account.id };
}

export async function GET(request: NextRequest) {
  const access = await manager(request);
  if (access instanceof Response) return access;
  const { rows } = await pool.query(
    `SELECT p.id, p.full_name, p.relationship, p.photo_url,
       COALESCE(json_agg(json_build_object('id', m.id, 'content', m.content, 'status', m.status)
         ORDER BY m.created_at) FILTER (WHERE m.id IS NOT NULL), '[]') AS entries
     FROM people p LEFT JOIN memories m ON m.person_id=p.id
     WHERE p.assisted_user_id=$1 GROUP BY p.id ORDER BY p.full_name, p.id`, [access.owner]
  );
  return json(rows);
}

async function readPhoto(file: File) {
  if (file.size > 5 * 1024 ** 2) return failure("Choose a photo up to 5 MB.", 413);
  try {
    const image = sharp(Buffer.from(await file.arrayBuffer()), { limitInputPixels: 25000000 });
    const info = await image.metadata();
    if (["jpeg", "png", "webp"].includes(info.format) && !info.pages) {
      return await image.rotate().resize(768, 768, { fit: "inside", withoutEnlargement: true })
        .jpeg({ quality: 85 }).toBuffer();
    }
  } catch {
    return failure("Could not read this photo. Try a smaller JPEG, PNG or WebP.");
  }
  return failure("Use a still JPEG, PNG or WebP photo.");
}

async function mutate(db: PoolClient, owner: string, form: FormData, photo: Buffer | null) {
  const field = (key: string) => String(form.get(key) ?? "").trim();
  const action = field("action");
  const person = field("personId");
  const memory = field("memoryId");
  const content = field("content");
  const changed = (count: number | null) => count ? json({ ok: true }) : failure("Record not found.", 404);

  if (action === "savePerson") {
    const name = field("name");
    const relationship = field("relationship");
    if (!name || name.length > 100 || !relationship || relationship.length > 100)
      return failure("Enter a name and relationship of up to 100 characters each.");
    const id = person || randomUUID();
    const url = photo ? `/api/photo?assistedUserId=${owner}&personId=${id}&v=${randomUUID()}` : null;
    const values = [name, relationship, photo, url, id, owner];
    const result = person
      ? await db.query(
          `UPDATE people SET full_name=$1, relationship=$2,
             face_embedding=CASE WHEN $7 OR full_name<>$1 THEN NULL ELSE face_embedding END,
             face_consent_at=CASE WHEN $7 OR full_name<>$1 THEN NULL ELSE face_consent_at END,
             face_version=CASE WHEN $7 OR full_name<>$1 THEN NULL ELSE face_version END,
             photo=CASE WHEN $7 THEN $3 ELSE photo END,
             photo_url=CASE WHEN $7 THEN $4 ELSE photo_url END
           WHERE id::text=$5 AND assisted_user_id=$6`,
          [...values, !!photo || form.has("removePhoto")])
      : await db.query(
          `INSERT INTO people(full_name,relationship,photo,photo_url,id,assisted_user_id)
           VALUES ($1,$2,$3,$4,$5,$6)`, values);
    return result.rowCount ? json({ id }) : failure("Person not found.", 404);
  }
  if (action === "deletePerson") {
    return changed((await db.query(
      "DELETE FROM people WHERE id::text=$1 AND assisted_user_id=$2", [person, owner])).rowCount);
  }
  const scope = `person_id IN (SELECT id FROM people WHERE id::text=$1 AND assisted_user_id=$2)`;
  if (action === "saveMemory") {
    if (!content || content.length > 2000) return failure("Enter a memory of up to 2,000 characters.");
    const result = memory
      ? await db.query(`UPDATE memories SET content=$4, status='pending'
          WHERE ${scope} AND id::text=$3`, [person, owner, memory, content])
      : await db.query(`INSERT INTO memories(person_id,content)
          SELECT id,$3 FROM people WHERE id::text=$1 AND assisted_user_id=$2`, [person, owner, content]);
    return changed(result.rowCount);
  }
  if (action === "deleteMemory") {
    return changed((await db.query(`DELETE FROM memories WHERE ${scope} AND id::text=$3`,
      [person, owner, memory])).rowCount);
  }
  if (action === "review" && ["approved", "rejected"].includes(field("status"))) {
    return changed((await db.query(`UPDATE memories SET status=$4
      WHERE ${scope} AND id::text=$3 AND content=$5`,
      [person, owner, memory, field("status"), field("content")])).rowCount);
  }
  return failure("Unknown action.");
}

export async function POST(request: NextRequest) {
  const origin = request.headers.get("origin");
  if (request.headers.get("X-Memory-Assist") !== "manage" ||
      (origin && origin !== (process.env.APP_ORIGIN || `${request.nextUrl.protocol}//${request.headers.get("host")}`)))
    return failure("Expected a same-origin request.", 403);
  const access = await manager(request);
  if (access instanceof Response) return access;
  if (Number(request.headers.get("content-length")) > 6 * 1024 ** 2)
    return failure("Upload too large.", 413);
  const form = await request.formData().catch(() => null);
  if (!form) return failure("Expected form data.");
  const file = form.get("photo");
  const photo = file instanceof File && file.size ? await readPhoto(file) : null;
  if (photo instanceof Response) return photo;

  const db = await pool.connect();
  try {
    await db.query("BEGIN");
    // Recheck after image processing and serialize edits with access revocation.
    const link = await db.query(
      `SELECT 1 FROM caregiver_links WHERE assisted_user_id=$1 AND caregiver_id=$2
       AND can_manage FOR SHARE`, [access.owner, access.caregiver]);
    const response = link.rowCount
      ? await mutate(db, access.owner, form, photo)
      : failure("Editing access required.", 403);
    await db.query("COMMIT");
    return response;
  } catch {
    await db.query("ROLLBACK");
    return failure("Unable to save changes.", 500);
  } finally {
    db.release();
  }
}
