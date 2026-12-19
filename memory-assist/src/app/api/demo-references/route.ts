import { readdir, readFile, stat } from "node:fs/promises";
import { homedir } from "node:os";
import path from "node:path";

export async function POST(request: Request) {
  const origin = request.headers.get("origin");

  if (!["http://localhost:3000", "http://127.0.0.1:3000"].includes(origin ?? "")) {
    return Response.json({ error: "Local access only" }, { status: 403 });
  }

  const body = await request.json().catch(() => null);

  if (body?.consent !== true) {
    return Response.json({ error: "Consent required" }, { status: 400 });
  }

  try {
    const folder = path.join(
      homedir(), "Desktop", "MemoryAssistReferences", "Abhinand"
    );

    const files = await readdir(folder, { withFileTypes: true });
    const images: string[] = [];

    for (const file of files) {
      if (!file.isFile() || !/\.jpe?g$/i.test(file.name)) continue;

      const location = path.join(folder, file.name);
      if ((await stat(location)).size > 5000000) continue;

      const bytes = await readFile(location);
      images.push(`data:image/jpeg;base64,${bytes.toString("base64")}`);
    }

    return Response.json({
      personId: "00000000-0000-4000-8000-000000000203",
      images
    }, {
      headers: { "Cache-Control": "no-store" }
    });

  } catch {
    return Response.json(
      { error: "Reference folder unavailable" },
      { status: 404 }
    );
  }
}
