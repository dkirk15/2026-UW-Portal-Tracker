import { timingSafeEqual } from "node:crypto";
import { authenticate, canSyncTargets } from "@/lib/editor";
import { getTargetsSyncMeta, syncTargets, TargetsError } from "@/lib/targetsStore";

export const dynamic = "force-dynamic";

function isValidCronSecret(request: Request): boolean {
  const secret = process.env.CRON_SECRET?.trim();
  if (!secret) return false;
  const expected = Buffer.from("Bearer " + secret);
  const supplied = Buffer.from(request.headers.get("authorization") ?? "");
  return expected.length === supplied.length && timingSafeEqual(expected, supplied);
}

export async function GET(request: Request) {
  const editor = authenticate(request);
  if (!canSyncTargets(editor)) {
    return Response.json({ error: "Sign in to view targets sync status." }, { status: 403 });
  }
  try {
    const meta = await getTargetsSyncMeta(process.env);
    return Response.json(meta, { headers: { "Cache-Control": "no-store" } });
  } catch (error) {
    console.error("targets sync meta read failed", error);
    return Response.json({ error: "Could not load targets sync status." }, { status: 500 });
  }
}

export async function POST(request: Request) {
  const editor = authenticate(request);
  if (!canSyncTargets(editor) && !isValidCronSecret(request)) {
    return Response.json({ error: "Sign in to sync portal targets." }, { status: 403 });
  }
  const body = (await request.json().catch(() => ({}))) as Record<string, unknown> | null;
  if (body && (typeof body !== "object" || Array.isArray(body))) {
    return Response.json({ error: "Expected a JSON object." }, { status: 400 });
  }
  const refreshPff = body?.refreshPff === true;
  const dryRun = body?.dryRun === true;
  try {
    const result = await syncTargets(process.env, { refreshPff, dryRun });
    return Response.json(
      { ok: true, dryRun, payload: result.payload, meta: result.meta },
      { headers: { "Cache-Control": "no-store" } },
    );
  } catch (cause) {
    if (cause instanceof TargetsError) {
      return Response.json({ error: cause.message }, { status: cause.status });
    }
    console.error("targets sync failed", cause);
    return Response.json({ error: "Could not sync portal targets." }, { status: 500 });
  }
}
