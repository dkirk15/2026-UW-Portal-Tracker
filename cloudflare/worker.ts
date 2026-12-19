import type { D1Database } from "@cloudflare/workers-types";
import { authenticate } from "../src/lib/editor";
import { parseArrival, type Arrival } from "../src/lib/portal";
import { initialStatusMap, PLAYERS } from "../src/lib/roster";
import { SQUAD, SQUAD_BY_ID } from "../src/lib/squad";
import { summarize } from "../src/lib/summary";
import { isStatus, type StatusMap } from "../src/lib/types";

type Bindings = Record<string, unknown> & { DB: D1Database };
type Snapshot = { overrides: StatusMap; sources: Record<string, string>; arrivals: Arrival[] };
type Version = { snapshot: string; revision: number; changed_at: string };

const defaults: StatusMap = {
  ...Object.fromEntries(SQUAD.map(({ id }) => [id, "unmarked"])),
  ...initialStatusMap(),
};

function json(value: unknown, status = 200) {
  return Response.json(value, { status, headers: { "Cache-Control": "no-store", "X-Content-Type-Options": "nosniff" } });
}

function payload(version: Version) {
  const { overrides, arrivals, sources } = JSON.parse(version.snapshot) as Snapshot;
  const statuses = { ...defaults, ...overrides };
  return { revision: version.revision, updatedAt: version.changed_at, statuses, sources, arrivals, summary: summarize(statuses) };
}

class Invalid extends Error {
  constructor(message: string, readonly status = 400) { super(message); }
}

function transfer(state: Snapshot, body: Record<string, unknown>, nextId: number) {
  const { action, id, revision } = body;
  if (action !== "add" && action !== "edit" && action !== "remove") throw new Invalid("Unknown action.");
  const old = state.arrivals.find((p) => p.id === id);
  if (action !== "add" && (!old || old.revision !== revision)) throw new Invalid("Transfer changed. Reload first.", 409);
  if (action === "remove") {
    state.arrivals = state.arrivals.filter((p) => p.id !== id);
    return `Removed ${old!.name} from transfers`;
  }
  const player = parseArrival(body);
  if (!player) throw new Invalid("Check the player, date and HTTPS source link.");
  if (action === "edit") state.arrivals = state.arrivals.filter((p) => p.id !== id);
  if (state.arrivals.some((p) => p.name.toLowerCase() === player.name.toLowerCase() &&
      p.school.toLowerCase() === player.school.toLowerCase())) throw new Invalid("That transfer is already listed.", 409);
  state.arrivals.push({ ...player, id: action === "add" ? nextId : old!.id,
    revision: action === "add" ? 1 : old!.revision + 1 });
  state.arrivals.sort((a, b) => b.announced.localeCompare(a.announced) || a.name.localeCompare(b.name));
  return `${action === "add" ? "Added" : "Updated"} ${player.name} · ${player.school} · ${player.stage}`;
}

async function handle(request: Request, env: Bindings) {
  const path = new URL(request.url).pathname;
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
  if (!editor || (!editor.owner && (path === "/api/restore" || path === "/api/reset"))) {
    return json({ error: "You do not have permission for this change." }, 403);
  }
  if (request.method === "GET" && path === "/api/editor") {
    const { results } = await db.prepare("SELECT revision,editor,description,changed_at FROM versions WHERE revision>0 ORDER BY revision DESC").all();
    return json({ ...editor, history: results });
  }
  if (request.method !== "POST" || path === "/api/editor" || path === "/api/tracker") return json({ error: "Method not allowed." }, 405);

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
    description = `Restored all records to before change #${body.before}`;
  } else if (path === "/api/reset") {
    for (const { id } of PLAYERS) {
      delete state.overrides[id];
      delete state.sources[id];
    }
    description = "Reset 50 bowl chart statuses to the original snapshot";
  } else if (path === "/api/arrivals") {
    description = transfer(state, body, revision);
  } else {
    const { playerId, status, source } = body;
    const player = SQUAD_BY_ID.get(playerId);
    if (!player || !isStatus(status)) throw new Invalid("Invalid player or status.");
    if (typeof source !== "string" || source.length > 2048 || !URL.canParse(source)) throw new Invalid("Add a source.");
    const url = new URL(source);
    if (url.protocol !== "https:" || url.username || url.password) throw new Invalid("Use a public HTTPS link.");
    description = `${player.name} · ${state.overrides[playerId] ?? defaults[playerId]} → ${status}`;
    state.overrides[playerId] = status;
    state.sources[playerId] = url.href;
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
};
