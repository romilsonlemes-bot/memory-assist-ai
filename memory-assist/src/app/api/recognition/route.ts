import type { NextRequest } from "next/server";
import { currentAccount, failure, json } from "@/lib/auth";
import pool from "@/lib/db";
import { FACE_VERSION } from "@/lib/face-version";

// Euclidean distance, not a probability. Abstain if two candidates are close.
const MAX_DISTANCE = 0.48;
const MIN_GAP = 0.08;

async function ownerId(request: NextRequest) {
  if (request.headers.has("authorization")) return failure("Use an assisted user session.", 403);
  const account = await currentAccount(request);
  if (!account) return failure("Sign in first.", 401);
  if (account.role !== "assisted" || !account.assisted_user_id)
    return failure("Only assisted users can use recognition.", 403);
  return account.assisted_user_id;
}

export async function GET(request: NextRequest) {
  const owner = await ownerId(request);
  if (owner instanceof Response) return owner;
  const { rows } = await pool.query(
    `SELECT id, face_version=$2 AS active FROM people
     WHERE assisted_user_id=$1 AND face_embedding IS NOT NULL AND face_consent_at IS NOT NULL`,
    [owner, FACE_VERSION]);
  return json(rows);
}

export async function POST(request: NextRequest) {
  const origin = request.headers.get("origin");
  if ((origin && origin !== (process.env.APP_ORIGIN || `${request.nextUrl.protocol}//${request.headers.get("host")}`)) ||
      request.headers.get("content-type")?.split(";")[0] !== "application/json")
    return failure("Expected a same-origin JSON request.", 403);
  const owner = await ownerId(request);
  if (owner instanceof Response) return owner;
  const input = await request.json().catch(() => null);
  if (!input || typeof input !== "object") return failure("Invalid request.");
  const { action, personId, embedding } = input;
  if (action === "clear" || action === "forget") {
    if (action === "forget" && typeof personId !== "string") return failure("Choose a person.");
    const result = await pool.query(
      `UPDATE people SET face_embedding=NULL, face_consent_at=NULL, face_version=NULL
       WHERE assisted_user_id=$1 AND ($2::text IS NULL OR id::text=$2)`,
      [owner, action === "clear" ? null : personId]);
    if (action === "forget" && !result.rowCount) return failure("Person not found.", 404);
    return json({ ok: true });
  }
  if (action !== "enroll" && action !== "match") return failure("Unknown action.");
  if (input.consent !== true || input.version !== FACE_VERSION)
    return failure("Confirm permission for this recognition request.", 403);
  if (!Array.isArray(embedding) || embedding.length !== 128 ||
      !embedding.every(n => Number.isFinite(n) && Math.abs(n) <= 2) || Math.hypot(...embedding) < 0.01)
    return failure("Invalid face descriptor.");
  const vector = JSON.stringify(embedding);

  if (action === "enroll") {
    if (typeof personId !== "string" || typeof input.photoHash !== "string" ||
        typeof input.photoUrl !== "string" || typeof input.name !== "string")
      return failure("Choose a current photo.");
    const result = await pool.query(
      `UPDATE people SET face_embedding=$1::vector, face_consent_at=NOW(), face_version=$2
       WHERE assisted_user_id=$3 AND id::text=$4 AND encode(sha256(photo),'hex')=$5
         AND photo_url=$6 AND full_name=$7`,
      [vector, FACE_VERSION, owner, personId, input.photoHash, input.photoUrl, input.name]);
    if (!result.rowCount) return failure("Photo unavailable or changed. Refresh people and try again.", 409);
    return json({ ok: true });
  }

  const { rows } = await pool.query<{ id: string; distance: number }>(
    `SELECT id, face_embedding <-> $1::vector AS distance
     FROM people WHERE assisted_user_id=$2 AND face_version=$3
       AND face_embedding IS NOT NULL AND face_consent_at IS NOT NULL
     ORDER BY distance LIMIT 2`, [vector, owner, FACE_VERSION]);
  const [first, second] = rows;
  if (!first || first.distance > MAX_DISTANCE ||
      (second && second.distance - first.distance < MIN_GAP)) return json({ candidate: null });
  return json({ candidate: first.id });
}
