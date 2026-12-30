import { timingSafeEqual } from "node:crypto";
import { authenticate, canEditRoster } from "@/lib/editor";
import { pollGrokXSearch } from "@/lib/grokPoller";
import { getDefaultFromDate, ingestReports, listIngestionRuns } from "@/lib/ingest";
import { MONITORED_ACCOUNTS } from "@/lib/sources";

export const dynamic = "force-dynamic";

function isValidCronSecret(request: Request): boolean {
  const secret = process.env.CRON_SECRET?.trim();
  if (!secret) return false;
  const expected = Buffer.from("Bearer " + secret);
  const supplied = Buffer.from(request.headers.get("authorization") ?? "");
  return expected.length === supplied.length && timingSafeEqual(expected, supplied);
}

function authorizedIngest(request: Request): boolean {
  if (isValidCronSecret(request)) return true;
  return authenticate(request)?.owner === true;
}

function isIsoDate(value: unknown): value is string {
  if (typeof value !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
  const parsed = Date.parse(value);
  return Number.isFinite(parsed) && new Date(parsed).toISOString().slice(0, 10) === value;
}

export async function GET(request: Request) {
  const editor = authenticate(request);
  if (!canEditRoster(editor)) return Response.json({ error: "Invalid editor key." }, { status: 403 });
  try {
    const runs = await listIngestionRuns();
    return Response.json(
      {
        runs,
        autoPublishEnabled: process.env.AUTO_PUBLISH_ENABLED === "true",
        grokConfigured: Boolean(process.env.XAI_API_KEY?.trim()),
        monitoredAccounts: MONITORED_ACCOUNTS,
      },
      { headers: { "Cache-Control": "no-store" } },
    );
  } catch (error) {
    console.error("ingest status read failed", error);
    return Response.json({ error: "Could not load ingestion status." }, { status: 500 });
  }
}

export async function POST(request: Request) {
  if (!authorizedIngest(request)) {
    return Response.json({ error: "Owner or cron authorization required." }, { status: 403 });
  }
  const apiKey = process.env.XAI_API_KEY?.trim();
  if (!apiKey) {
    return Response.json({ error: "XAI_API_KEY is not configured." }, { status: 503 });
  }
  const body = (await request.json().catch(() => ({}))) as Record<string, unknown> | null;
  const dryRun = Boolean(body?.dryRun);
  const fromDate = isIsoDate(body?.fromDate) ? body.fromDate : await getDefaultFromDate();
  const toDate = isIsoDate(body?.toDate) ? body.toDate : undefined;

  try {
    const polled = await pollGrokXSearch({ apiKey, fromDate, toDate });
    const summary = await ingestReports(polled.reports, {
      dryRun,
      autoPublishEnabled: process.env.AUTO_PUBLISH_ENABLED === "true" && !dryRun,
      bucket: "uw_quorum",
      fromDate,
    });
    return Response.json(
      {
        ...summary,
        modelUsed: polled.modelUsed,
        droppedReports: polled.droppedCount,
        droppedSamples: polled.droppedSamples.slice(0, 5),
        postsFetched: polled.postsFetched,
        ...(polled.batchErrors?.length ? { batchErrors: polled.batchErrors } : {}),
      },
      { headers: { "Cache-Control": "no-store" } },
    );
  } catch (error) {
    console.error("ingest run failed", error);
    return Response.json(
      { error: error instanceof Error ? error.message : "Grok polling failed." },
      { status: 502 },
    );
  }
}
