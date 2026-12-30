import type { ExecutionContext, ScheduledController } from "@cloudflare/workers-types";
import { authenticate, canEditRoster } from "../src/lib/editor";
import { PLAYERS } from "../src/lib/roster";
import { review, runScheduledIngest } from "./review";
import { handleTargetsRequest, runScheduledTargetsSync } from "./targets";
import { Invalid, json, normalizeOverrides, payload, setStatus, transfer, type Bindings, type Snapshot, type Version } from "./tracker";

const REVIEW_PATHS = new Set([
  "/api/ingest",
  "/api/ingest/reports",
  "/api/candidates",
  "/api/bot/publish",
  "/api/bot/undo",
]);

async function handle(request: Request, env: Bindings) {
  const path = new URL(request.url).pathname;
  if (REVIEW_PATHS.has(path)) return review(request, env, path);
  if (path === "/api/targets" || path === "/api/targets/sync") return handleTargetsRequest(request, env, path);
  if (!["/api/status", "/api/arrivals", "/api/reset", "/api/restore", "/api/editor", "/api/tracker"].includes(path)) {
    return json({ error: "Not found" }, 404);
  }
  const db = env.DB;
  const latest = () => db.prepare("SELECT revision,changed_at,snapshot FROM versions ORDER BY revision DESC LIMIT 1").first<Version>();
  if (request.method === "GET" && (path === "/api/tracker" || path === "/api/arrivals")) {
    const current = payload((await latest())!);
    return json(path === "/api/tracker" ? current : { arrivals: current.arrivals });
  }

  const editor = authenticate(request, env);
  if (path === "/api/editor") {
    if (!editor) return json({ error: "You do not have permission for this change." }, 403);
    if (request.method !== "GET") return json({ error: "Method not allowed." }, 405);
    if (editor.role === "targets") return json({ ...editor, history: [] });
    const { results } = await db.prepare("SELECT revision,editor,description,changed_at FROM versions WHERE revision>0 ORDER BY revision DESC").all();
    return json({ ...editor, history: results });
  }
  if (!canEditRoster(editor) || (!editor.owner && (path === "/api/restore" || path === "/api/reset"))) {
    return json({ error: "You do not have permission for this change." }, 403);
  }
  if (request.method !== "POST" || path === "/api/tracker") return json({ error: "Method not allowed." }, 405);

  const body = await request.json().catch(() => null);
  if (!body || !Number.isSafeInteger(body.version)) throw new Invalid("Missing tracker version.");
  const current = (await latest())!;
  const stale = () => json({ error: "The tracker changed. Reload before saving." }, 409);
  if (body.version !== current.revision) return stale();
  const revision = current.revision + 1;
  let state = JSON.parse(current.snapshot) as Snapshot;
  let description: string;
  if (path === "/api/restore") {
    if (!Number.isSafeInteger(body.before) || body.before < 1 || body.before > current.revision) throw new Invalid("Choose a revision.");
    const row = await db.prepare("SELECT snapshot FROM versions WHERE revision=?").bind(body.before - 1).first<Version>();
    if (!row) throw new Invalid("Revision unavailable.", 404);
    state = JSON.parse(row.snapshot);
    state.overrides = normalizeOverrides(state.overrides);
    description = `Restored all records to before change #${body.before}`;
  } else if (path === "/api/reset") {
    for (const { id } of PLAYERS) {
      delete state.overrides[id];
      delete state.sources[id];
      delete state.statusMeta?.[id];
      delete state.portalPlans?.[id];
    }
    description = "Reset 50 bowl chart statuses to the original snapshot";
  } else if (path === "/api/arrivals") {
    description = transfer(state, body, revision);
  } else {
    description = setStatus(state, body);
  }

  const version = { revision, changed_at: new Date().toISOString(), snapshot: JSON.stringify(state) };
  // Atomically store both the audit record and the new state. Only one writer can win this revision.
  const result = await db.prepare(`INSERT INTO versions (revision,editor,description,changed_at,snapshot)
    VALUES (?,?,?,?,?) ON CONFLICT(revision) DO NOTHING`)
    .bind(revision, editor.name, description, version.changed_at, version.snapshot).run();
  return result.meta.changes === 1 ? json(payload(version)) : stale();
}

export default {
  async fetch(request: Request, env: Bindings) {
    try {
      return await handle(request, env);
    } catch (cause) {
      if (cause instanceof Invalid) return json({ error: cause.message }, cause.status);
      console.error("Tracker operation failed", cause instanceof Error ? cause.name : "Error");
      return json({ error: "Could not access the tracker." }, 500);
    }
  },
  scheduled(_controller: ScheduledController, env: Bindings, ctx: ExecutionContext) {
    ctx.waitUntil(Promise.allSettled([runScheduledIngest(env), runScheduledTargetsSync(env)]));
  },
};
