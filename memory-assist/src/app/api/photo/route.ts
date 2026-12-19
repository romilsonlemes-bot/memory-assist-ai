import type { NextRequest } from "next/server";
import { authenticate, failure } from "@/lib/auth";
import pool from "@/lib/db";

export async function GET(request: NextRequest) {
  const owner = await authenticate(request);
  if (owner instanceof Response) return owner;
  const { rows } = await pool.query(
    "SELECT photo FROM people WHERE assisted_user_id=$1 AND id::text=$2",
    [owner, request.nextUrl.searchParams.get("personId")]
  );
  if (!rows[0]?.photo) return failure("Photo not found.", 404);
  return new Response(new Uint8Array(rows[0].photo), {
    headers: {
      "Content-Type": "image/jpeg",
      "Cache-Control": "private, no-store",
      "X-Content-Type-Options": "nosniff",
      "Cross-Origin-Resource-Policy": "same-origin",
    },
  });
}
