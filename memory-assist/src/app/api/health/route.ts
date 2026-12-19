import { connection } from "next/server";
import pool from "@/lib/db";

export async function GET() {
  await connection();
  try {
    await pool.query("SELECT 1");

    return Response.json({
      status: "healthy",
      database: "connected"
    });
  } catch (error) {
    console.error("Database connection failed", error);

    return Response.json(
      {
        status: "unhealthy",
        database: "disconnected"
      },
      { status: 503 }
    );
  }
}