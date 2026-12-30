import { timingSafeEqual } from "node:crypto";
import { authenticate, canEditRoster } from "@/lib/editor";
import { validateRawReports } from "@/lib/grokPoller";
import { ingestReports } from "@/lib/ingest";

export const dynamic = "force-dynamic";

function isValidCronSecret(request: Request): boolean {
  const secret = process.env.CRON_SECRET?.trim();
  if (!secret) return false;
  const expected = Buffer.from("Bearer " + secret);
  const supplied = Buffer.from(request.headers.get("authorization") ?? "");
  return expected.length === supplied.length && timingSafeEqual(expected, supplied);
}

export async function POST(request: Request) {
  const editor = authenticate(request);
  if (!canEditRoster(editor) && !isValidCronSecret(request)) {
    return Response.json({ error: "Access denied." }, { status: 403 });
  }
  const body = (await request.json().catch(() => null)) as Record<string, unknown> | null;
  if (!body || typeof body !== "object" || Array.isArray(body)) {
    return Response.json({ error: "Expected a JSON object." }, { status: 400 });
  }
  if (body.dryRun !== undefined && typeof body.dryRun !== "boolean") {
    return Response.json({ error: "Invalid dry-run setting." }, { status: 400 });
  }
  if (!Array.isArray(body.reports)) {
    return Response.json({ error: "Expected a reports array." }, { status: 400 });
  }

  const dryRun = body.dryRun === true;
  const fromDate =
    typeof body.fromDate === "string" && /^\d{4}-\d{2}-\d{2}$/.test(body.fromDate)
      ? body.fromDate
      : new Date().toISOString().slice(0, 10);
  const validated = validateRawReports(body.reports);
  try {
    const summary = await ingestReports(validated.reports, {
      dryRun,
      autoPublishEnabled: process.env.AUTO_PUBLISH_ENABLED === "true" && !dryRun,
      bucket: "portal_bot",
      fromDate,
    });
    return Response.json(
      {
        ...summary,
        droppedReports: validated.droppedCount,
        droppedSamples: validated.droppedSamples.slice(0, 5),
      },
      { headers: { "Cache-Control": "no-store" } },
    );
  } catch (error) {
    console.error("ingest reports failed", error);
    return Response.json(
      { error: error instanceof Error ? error.message : "Could not process reports." },
      { status: 500 },
    );
  }
}
