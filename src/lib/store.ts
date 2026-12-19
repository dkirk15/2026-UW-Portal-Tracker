import { type Arrival, parseArrival, SEASON } from "./portal";
import { SQUAD, SQUAD_BY_ID } from "./squad";
import { authenticate } from "./editor";
import { initialStatusMap, PLAYERS } from "./roster";
import { transaction, type Query } from "./db";
import { SEEDED_GRADUATING_IDS } from "./statusMeta";
import { summarize } from "./summary";
import { isStatus, type Status, type StatusMap } from "./types";

const SEEDED_GRADUATING = new Set<string>(SEEDED_GRADUATING_IDS);

export function normalizeDbStatus(playerId: string, raw: string): Status | null {
  if (isStatus(raw)) return raw;
  if (raw !== "gone") return null;
  return SEEDED_GRADUATING.has(playerId) ? "graduating" : "unmarked";
}

type StatusRow = { player_id: string; status: string; source: string | null };
type Saved = { rows: StatusRow[]; arrivals: Arrival[] };
type Action = "status" | "reset" | "arrivals" | "restore";

export async function readArrivals(query: Query) {
  return query<Arrival>(`select id, revision, name, school, position, stage,
    to_char(announced,'YYYY-MM-DD') as announced, source from portal_arrivals
    where season=$1 order by announced desc, name, id`, [SEASON]);
}

async function snapshot(query: Query, write: boolean) {
  const [meta] = await query<{ revision: number; updated_at: Date | string }>(
    "select revision, updated_at from tracker_meta where id=1 for " + (write ? "update" : "share"));
  const rows = await query<StatusRow>("select player_id, status, source from player_status");
  const arrivals = await readArrivals(query);
  const statuses: StatusMap = Object.fromEntries(SQUAD.map(({ id }) => [id, "unmarked"]));
  Object.assign(statuses, initialStatusMap());
  const sources: Record<string, string> = {};
  for (const row of rows) {
    if (!SQUAD_BY_ID.has(row.player_id)) continue;
    const status = normalizeDbStatus(row.player_id, row.status);
    if (status) statuses[row.player_id] = status;
    if (row.source) sources[row.player_id] = row.source;
  }
  return {
    saved: { rows, arrivals },
    payload: { statuses, arrivals, sources, revision: meta.revision,
      updatedAt: new Date(meta.updated_at).toISOString(), summary: summarize(statuses) },
  };
}

export async function getTracker() {
  return transaction(async (query) => (await snapshot(query, false)).payload);
}

class Problem extends Error {
  constructor(message: string, readonly status = 400) { super(message); }
}

async function changeArrival(query: Query, body: Record<string, unknown>, saved: Saved) {
  const { action, id, revision } = body;
  if (action !== "add" && action !== "edit" && action !== "remove") throw new Problem("Unknown action.");
  const old = saved.arrivals.find((row) => row.id === id);
  if (action !== "add" && (!old || old.revision !== revision)) throw new Problem("Transfer changed. Reload first.", 409);
  if (action === "remove") {
    await query("delete from portal_arrivals where season=$1 and id=$2", [SEASON, id]);
    return `Removed ${old!.name} from transfers`;
  }
  const player = parseArrival(body);
  if (!player) throw new Problem("Check the player, date and HTTPS source link.");
  const values = [SEASON, player.name, player.school, player.position, player.stage, player.announced, player.source];
  if (action === "add") {
    await query(`insert into portal_arrivals (season,name,school,position,stage,announced,source)
      values ($1,$2,$3,$4,$5,$6,$7)`, values);
  } else {
    await query(`update portal_arrivals set name=$2, school=$3, position=$4, stage=$5,
      announced=$6, source=$7, revision=revision+1 where season=$1 and id=$8`, [...values, id]);
  }
  return `${action === "add" ? "Added" : "Updated"} ${player.name} · ${player.school} · ${player.stage}`;
}

async function restore(query: Query, revision: unknown) {
  if (!Number.isSafeInteger(revision)) throw new Problem("Choose a revision.");
  const [entry] = await query<{ previous: Saved }>("select previous from tracker_changes where revision=$1", [revision]);
  if (!entry) throw new Problem("Revision not found.", 404);
  await query("delete from player_status");
  await query(`insert into player_status (player_id,status,source)
    select player_id,status,source from jsonb_to_recordset($1::jsonb) as r(player_id text,status text,source text)`,
    [JSON.stringify(entry.previous.rows)]);
  await query("delete from portal_arrivals where season=$1", [SEASON]);
  await query(`insert into portal_arrivals (id,season,name,school,position,stage,announced,source,revision)
    overriding system value select id,$1,name,school,position,stage,announced,source,revision
    from jsonb_to_recordset($2::jsonb) as r(id int,name text,school text,position text,stage text,
    announced date,source text,revision int)`, [SEASON, JSON.stringify(entry.previous.arrivals)]);
  return `Restored all records to before change #${revision}`;
}

async function apply(query: Query, action: Action, body: Record<string, unknown>, current: Awaited<ReturnType<typeof snapshot>>) {
  if (action === "restore") return restore(query, body.before);
  if (action === "reset") {
    await query("delete from player_status where player_id = any($1::text[])", [PLAYERS.map(({ id }) => id)]);
    return "Reset 50 bowl chart statuses to the original snapshot";
  }
  if (action === "arrivals") return changeArrival(query, body, current.saved);
  const { playerId, status, source } = body;
  if (typeof playerId !== "string" || !isStatus(status)) throw new Problem("Invalid player or status.");
  const player = SQUAD_BY_ID.get(playerId);
  if (!player) throw new Problem("Unknown player.", 404);
  if (typeof source !== "string" || source.length > 2048 || !URL.canParse(source)) throw new Problem("Add a source.");
  const url = new URL(source);
  if (url.protocol !== "https:" || url.username || url.password) throw new Problem("Use a public HTTPS link.");
  await query(`insert into player_status (player_id,status,source) values ($1,$2,$3)
    on conflict (player_id) do update set status=excluded.status, source=excluded.source, updated_at=now()`,
    [playerId, status, url.href]);
  return `${player.name} · ${current.payload.statuses[playerId]} → ${status}`;
}

export async function publish(request: Request, action: Action) {
  const editor = authenticate(request);
  if (!editor || ((action === "reset" || action === "restore") && !editor.owner)) {
    return Response.json({ error: "You do not have permission for this change." }, { status: 403 });
  }
  const body = await request.json().catch(() => null);
  if (!body || !Number.isSafeInteger(body.version)) return Response.json({ error: "Missing tracker version." }, { status: 400 });
  try {
    const result = await transaction(async (query) => {
      const current = await snapshot(query, true);
      if (current.payload.revision !== body.version) throw new Problem("The tracker changed. Reload before saving.", 409);
      const description = await apply(query, action, body, current);
      await query(`insert into tracker_changes (revision,editor,description,previous) values ($1,$2,$3,$4)`,
        [body.version + 1, editor.name, description, JSON.stringify(current.saved)]);
      await query("update tracker_meta set revision=revision+1, updated_at=clock_timestamp() where id=1");
      return (await snapshot(query, true)).payload;
    });
    return Response.json(result);
  } catch (cause) {
    if (cause instanceof Problem) return Response.json({ error: cause.message }, { status: cause.status });
    if ((cause as { code?: string }).code === "23505") {
      return Response.json({ error: "That transfer is already listed." }, { status: 409 });
    }
    console.error("Publish failed", action, (cause as { code?: string }).code);
    return Response.json({ error: "Could not save. Reload and check the tracker." }, { status: 500 });
  }
}
