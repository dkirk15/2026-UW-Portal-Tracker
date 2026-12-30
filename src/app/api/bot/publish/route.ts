import { authenticate, canEditRoster } from "@/lib/editor";
import { botPublish } from "@/lib/ingest";
import { Problem } from "@/lib/store";

export const dynamic = "force-dynamic";

export async function POST(request: Request) {
  const editor = authenticate(request);
  if (!canEditRoster(editor) || (!editor.owner && editor.name !== "PortalBot")) {
    return Response.json({ error: "Only the owner or PortalBot can publish directly." }, { status: 403 });
  }
  const body = (await request.json().catch(() => null)) as Record<string, unknown> | null;
  if (!body || typeof body !== "object" || Array.isArray(body)) {
    return Response.json({ error: "Expected a JSON object." }, { status: 400 });
  }
  try {
    const result = await botPublish(body, editor);
    return Response.json(result, { headers: { "Cache-Control": "no-store" } });
  } catch (cause) {
    if (cause instanceof Problem) {
      return Response.json({ error: cause.message }, { status: cause.status });
    }
    console.error("bot publish failed", cause);
    return Response.json({ error: "Could not publish update." }, { status: 500 });
  }
}
