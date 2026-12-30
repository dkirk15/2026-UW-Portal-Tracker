import { type Arrival, parseArrival, SEASON } from "./portal";
import { canReportPlan, SQUAD, SQUAD_BY_ID } from "./squad";
import { authenticate, canEditRoster } from "./editor";
import { initialStatusMap, PLAYERS } from "./roster";
import { transaction, type Query } from "./db";
import {
  inferSourceFromUrl,
  isCertainty,
  isSourceTier,
  isVerificationSource,
  normalizeCitations,
  validateHttpsUrl,
  type Certainty,
  type EvidenceMeta,
  type SourceCitation,
  type SourceTier,
  type VerificationSource,
} from "./sources";
import { normalizeDbStatus } from "./statusMeta";
import { summarize } from "./summary";
import { isStatus, type Status, type StatusMap } from "./types";

export { normalizeDbStatus };

type StatusRow = {
  player_id: string;
  status: string;
  source: string | null;
  source_tier: string | null;
  source_label: string | null;
  certainty: string | null;
  verified_by: string | null;
  reported_at: Date | string | null;
  sources: unknown;
};

type ArrivalMetaRow = {
  id: number;
  certainty: string | null;
  verified_by: string | null;
  sources: unknown;
};

type Saved = {
  portalPlans?: Record<string, string>;
  rows: StatusRow[];
  arrivals: Arrival[];
  arrivalMeta?: ArrivalMetaRow[];
};

export type Action = "status" | "reset" | "arrivals" | "restore" | "portal_intent";

export class Problem extends Error {
  constructor(message: string, readonly status = 400) {
    super(message);
  }
}

export type TrackerSnapshotPayload = {
  portalPlans: Record<string, string>;
  statuses: StatusMap;
  arrivals: Arrival[];
  sources: Record<string, string>;
  statusMeta: Record<string, EvidenceMeta>;
  arrivalMeta: Record<number, EvidenceMeta>;
  revision: number;
  updatedAt: string;
  summary: ReturnType<typeof summarize>;
};

export async function readArrivals(query: Query): Promise<Arrival[]> {
  return query<Arrival>(
    `select id, revision, name, school, position, stage,
      to_char(announced,'YYYY-MM-DD') as announced, source
     from portal_arrivals
     where season=$1
     order by announced desc, name, id`,
    [SEASON],
  );
}

async function readArrivalMetaRows(query: Query): Promise<ArrivalMetaRow[]> {
  return query<ArrivalMetaRow>(
    `select id, certainty, verified_by, sources
     from portal_arrivals
     where season=$1
     order by id`,
    [SEASON],
  );
}

function toIsoOrNull(value: Date | string | null | undefined): string | null {
  if (!value) return null;
  const date = value instanceof Date ? value : new Date(value);
  return Number.isNaN(date.getTime()) ? null : date.toISOString();
}

function buildStatusEvidence(row: StatusRow): EvidenceMeta {
  const inferred = row.source ? inferSourceFromUrl(row.source) : null;
  const sourceTier: SourceTier | null = isSourceTier(row.source_tier)
    ? row.source_tier
    : inferred?.tier ?? null;
  const sourceLabel = row.source_label?.trim() || inferred?.label || null;
  const certainty: Certainty = isCertainty(row.certainty) ? row.certainty : "confirmed";
  const verifiedBy: VerificationSource = isVerificationSource(row.verified_by) ? row.verified_by : "editor";
  const citations = normalizeCitations(row.sources, row.source);
  return {
    sourceTier,
    sourceLabel,
    certainty,
    verifiedBy,
    reportedAt: toIsoOrNull(row.reported_at),
    citations,
  };
}

function buildArrivalEvidence(arrival: Arrival, meta: ArrivalMetaRow | undefined): EvidenceMeta {
  const inferred = inferSourceFromUrl(arrival.source);
  const certainty: Certainty = isCertainty(meta?.certainty) ? meta.certainty : "confirmed";
  const rawVerified = meta?.verified_by;
  const verifiedBy: VerificationSource = rawVerified === "auto" ? "auto" : "editor";
  const citations = normalizeCitations(meta?.sources, arrival.source);
  return {
    sourceTier: citations[0]?.tier ?? inferred.tier,
    sourceLabel: citations[0]?.label ?? inferred.label,
    certainty,
    verifiedBy,
    reportedAt: citations[0]?.postedAt ?? arrival.announced,
    citations,
  };
}

export async function snapshot(query: Query, write: boolean): Promise<{ saved: Saved; payload: TrackerSnapshotPayload }> {
  const [meta] = await query<{ revision: number; updated_at: Date | string; portal_plans: Record<string, string> }>(
    "select revision, updated_at, portal_plans from tracker_meta where id=1 for " + (write ? "update" : "share"),
  );
  const rows = await query<StatusRow>(
    `select player_id, status, source, source_tier, source_label, certainty, verified_by, reported_at, sources
     from player_status`,
  );
  const arrivals = await readArrivals(query);
  const arrivalMetaRows = await readArrivalMetaRows(query);
  const arrivalMetaById = new Map(arrivalMetaRows.map((row) => [row.id, row]));

  const statuses: StatusMap = Object.fromEntries(SQUAD.map(({ id }) => [id, "waiting"]));
  Object.assign(statuses, initialStatusMap());
  const sources: Record<string, string> = {};
  const statusMeta: Record<string, EvidenceMeta> = {};

  for (const row of rows) {
    if (!SQUAD_BY_ID.has(row.player_id)) continue;
    const status = normalizeDbStatus(row.player_id, row.status);
    if (status) statuses[row.player_id] = status;
    if (row.source) sources[row.player_id] = row.source;
    statusMeta[row.player_id] = buildStatusEvidence(row);
  }

  const arrivalMeta: Record<number, EvidenceMeta> = {};
  for (const arrival of arrivals) {
    arrivalMeta[arrival.id] = buildArrivalEvidence(arrival, arrivalMetaById.get(arrival.id));
  }

  return {
    saved: { rows, arrivals, arrivalMeta: arrivalMetaRows, portalPlans: meta.portal_plans },
    payload: {
      portalPlans: meta.portal_plans,
      statuses,
      arrivals,
      sources,
      statusMeta,
      arrivalMeta,
      revision: meta.revision,
      updatedAt: new Date(meta.updated_at).toISOString(),
      summary: summarize(statuses),
    },
  };
}

export async function getTracker() {
  return transaction(async (query) => (await snapshot(query, false)).payload);
}

function resolveIncomingCitations(raw: unknown, fallbackUrl: string): SourceCitation[] {
  const normalized = normalizeCitations(raw, fallbackUrl);
  return normalized.length ? normalized : normalizeCitations([], fallbackUrl);
}

function parseReportedAt(raw: unknown): string | null {
  if (typeof raw !== "string" || !raw.trim()) return null;
  const ms = Date.parse(raw);
  if (!Number.isFinite(ms)) return null;
  return new Date(ms).toISOString();
}

async function changeArrival(
  query: Query,
  body: Record<string, unknown>,
  saved: Saved,
): Promise<{ description: string; arrivalId?: number }> {
  const { action, id, revision } = body;
  if (action !== "add" && action !== "edit" && action !== "remove") throw new Problem("Unknown action.");
  const old = saved.arrivals.find((row) => row.id === id);
  if (action !== "add" && (!old || old.revision !== revision)) {
    throw new Problem("Transfer changed. Reload first.", 409);
  }
  if (action === "remove") {
    await query("delete from portal_arrivals where season=$1 and id=$2", [SEASON, id]);
    return { description: `Removed ${old!.name} from transfers`, arrivalId: old!.id };
  }
  const player = parseArrival(body);
  if (!player) throw new Problem("Check the player, date and HTTPS source link.");
  const certainty: Certainty = isCertainty(body.certainty) ? body.certainty : "confirmed";
  const verifiedBy = body.verifiedBy === "auto" ? "auto" : "editor";
  const citations = resolveIncomingCitations(body.citations, player.source);
  const values = [
    SEASON,
    player.name,
    player.school,
    player.position,
    player.stage,
    player.announced,
    player.source,
    certainty,
    verifiedBy,
    JSON.stringify(citations),
  ];
  if (action === "add") {
    const [inserted] = await query<{ id: number }>(
      `insert into portal_arrivals (season,name,school,position,stage,announced,source,certainty,verified_by,sources)
       values ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10::jsonb)
       returning id`,
      values,
    );
    return {
      description: `Added ${player.name} · ${player.school} · ${player.stage}`,
      arrivalId: inserted?.id,
    };
  }
  await query(
    `update portal_arrivals
     set name=$2, school=$3, position=$4, stage=$5, announced=$6, source=$7,
         certainty=$8, verified_by=$9, sources=$10::jsonb, revision=revision+1
     where season=$1 and id=$11`,
    [...values, id],
  );
  return {
    description: `Updated ${player.name} · ${player.school} · ${player.stage}`,
    arrivalId: old!.id,
  };
}

export async function restoreSnapshot(
  query: Query,
  revision: unknown,
  onlyPlayer?: string,
  onlyArrival?: number,
): Promise<{ description: string }> {
  if (!Number.isSafeInteger(revision)) throw new Problem("Choose a revision.");
  const [entry] = await query<{ previous: Saved }>(
    "select previous from tracker_changes where revision=$1",
    [revision],
  );
  if (!entry) throw new Problem("Revision not found.", 404);

  if (onlyArrival !== undefined) {
    const metaById = new Map((entry.previous.arrivalMeta ?? []).map((row) => [row.id, row]));
    const oldArrival = (entry.previous.arrivals ?? []).find((arrival) => arrival.id === onlyArrival);
    await query("delete from portal_arrivals where season=$1 and id=$2", [SEASON, onlyArrival]);
    if (oldArrival) {
      const meta = metaById.get(oldArrival.id);
      const verifiedBy = meta?.verified_by === "auto" ? "auto" : "editor";
      const certainty = isCertainty(meta?.certainty) ? meta.certainty : "confirmed";
      const sources = meta?.sources ?? [];
      await query(
        `insert into portal_arrivals
           (id, season, name, school, position, stage, announced, source, revision, certainty, verified_by, sources)
         overriding system value
         select
           id, $1, name, school, position, stage, announced, source, revision,
           coalesce(certainty, 'confirmed'), coalesce(verified_by, 'editor'), coalesce(sources, '[]'::jsonb)
         from jsonb_to_recordset($2::jsonb) as r(
           id int, name text, school text, position text, stage text,
           announced date, source text, revision int, certainty text, verified_by text, sources jsonb
         )`,
        [SEASON, JSON.stringify([{ ...oldArrival, certainty, verified_by: verifiedBy, sources }])],
      );
    }
    return { description: `Undid change #${revision}` };
  }

  if (onlyPlayer) {
    const plan = entry.previous.portalPlans?.[onlyPlayer];
    await query("update tracker_meta set portal_plans=(portal_plans - $1::text) || $2::jsonb where id=1",
      [onlyPlayer, JSON.stringify(plan ? { [onlyPlayer]: plan } : {})]);
    await query("delete from player_status where player_id=$1", [onlyPlayer]);
  } else {
    await query("update tracker_meta set portal_plans=$1::jsonb where id=1", [JSON.stringify(entry.previous.portalPlans ?? {})]);
    await query("delete from player_status");
  }
  await query(
    `insert into player_status
       (player_id, status, source, source_tier, source_label, certainty, verified_by, reported_at, sources)
     select
       player_id,
       status,
       source,
       source_tier,
       source_label,
       coalesce(certainty, 'confirmed'),
       coalesce(verified_by, 'editor'),
       reported_at,
       coalesce(sources, '[]'::jsonb)
     from jsonb_to_recordset($1::jsonb) as r(
       player_id text,
       status text,
       source text,
       source_tier text,
       source_label text,
       certainty text,
       verified_by text,
       reported_at timestamptz,
       sources jsonb
     )`,
    [JSON.stringify((entry.previous.rows ?? [])
      .filter(row => !onlyPlayer || row.player_id === onlyPlayer)
      .map(row => ({ ...row, status: normalizeDbStatus(row.player_id, row.status) ?? "waiting" })))],
  );
  if (onlyPlayer) return { description: `Undid change #${revision} for ${SQUAD_BY_ID.get(onlyPlayer)!.name}` };

  const metaById = new Map((entry.previous.arrivalMeta ?? []).map((row) => [row.id, row]));
  const arrivalsWithMeta = (entry.previous.arrivals ?? []).map((arrival) => {
    const meta = metaById.get(arrival.id);
    const verifiedBy = meta?.verified_by === "auto" ? "auto" : "editor";
    const certainty = isCertainty(meta?.certainty) ? meta.certainty : "confirmed";
    const sources = meta?.sources ?? [];
    return {
      ...arrival,
      certainty,
      verified_by: verifiedBy,
      sources,
    };
  });

  await query("delete from portal_arrivals where season=$1", [SEASON]);
  await query(
    `insert into portal_arrivals
       (id, season, name, school, position, stage, announced, source, revision, certainty, verified_by, sources)
     overriding system value
     select
       id,
       $1,
       name,
       school,
       position,
       stage,
       announced,
       source,
       revision,
       coalesce(certainty, 'confirmed'),
       coalesce(verified_by, 'editor'),
       coalesce(sources, '[]'::jsonb)
     from jsonb_to_recordset($2::jsonb) as r(
       id int,
       name text,
       school text,
       position text,
       stage text,
       announced date,
       source text,
       revision int,
       certainty text,
       verified_by text,
       sources jsonb
     )`,
    [SEASON, JSON.stringify(arrivalsWithMeta)],
  );
  return { description: `Restored all records to before change #${revision}` };
}

async function apply(
  query: Query,
  action: Action,
  body: Record<string, unknown>,
  current: Awaited<ReturnType<typeof snapshot>>,
): Promise<{ description: string; arrivalId?: number }> {
  if (action === "restore") return restoreSnapshot(query, body.before);
  if (action === "reset") {
    await query("update tracker_meta set portal_plans=portal_plans - $1::text[] where id=1", [PLAYERS.map(p => p.id)]);
    await query("delete from player_status where player_id = any($1::text[])", [PLAYERS.map(({ id }) => id)]);
    return { description: "Reset 50 bowl chart statuses to the original snapshot" };
  }
  if (action === "arrivals") return changeArrival(query, body, current.saved);

  const { playerId, source } = body;
  const status = action === "portal_intent" ? "portal" : body.status;
  if (typeof playerId !== "string") throw new Problem("Invalid player.");
  const player = SQUAD_BY_ID.get(playerId);
  if (!player) throw new Problem("Unknown player.", 404);
  const href = validateHttpsUrl(source);
  if (!href) throw new Problem(typeof source === "string" && source.trim() ? "Use a public HTTPS link." : "Add a source.");

  if (action === "portal_intent") {
    if (body.review === "undo" || body.review === "verify") {
      if (current.payload.portalPlans[playerId] !== href) {
        const meta = current.payload.statusMeta[playerId];
        if (body.review !== "undo" || current.payload.statuses[playerId] !== "portal" ||
            current.payload.sources[playerId] !== href || meta?.verifiedBy !== "auto" || meta.certainty !== "reported") {
          throw new Problem("Refresh the review queue.", 409);
        }
        return restoreSnapshot(query, body.before, playerId);
      }
      if (body.review === "undo") await query("update tracker_meta set portal_plans=portal_plans - $1::text where id=1", [playerId]);
      return { description: `${body.review === "undo" ? "Undid" : "Verified"} reported portal intent for ${player.name}` };
    }
    if (!canReportPlan(current.payload.statuses[playerId])) {
      throw new Problem("The player already has a roster decision. Check the roster before dismissing this report.", 409);
    }
  }
  if (!isStatus(status)) throw new Problem("Invalid status.");
  await query("update tracker_meta set portal_plans=portal_plans - $1::text where id=1", [playerId]);
  const inferred = inferSourceFromUrl(href);
  const sourceTier: SourceTier = isSourceTier(body.sourceTier) ? body.sourceTier : inferred.tier;
  const sourceLabel =
    typeof body.sourceLabel === "string" && body.sourceLabel.trim()
      ? body.sourceLabel.trim().slice(0, 120)
      : inferred.label;
  const certainty: Certainty = action === "portal_intent" ? "reported" : isCertainty(body.certainty) ? body.certainty : "confirmed";
  const verifiedBy: VerificationSource = isVerificationSource(body.verifiedBy) ? body.verifiedBy : "editor";
  const reportedAt = parseReportedAt(body.reportedAt);
  const citations = resolveIncomingCitations(body.citations, href);

  await query(
    `insert into player_status
       (player_id, status, source, source_tier, source_label, certainty, verified_by, reported_at, sources)
     values ($1, $2, $3, $4, $5, $6, $7, $8, $9::jsonb)
     on conflict (player_id) do update set
       status = excluded.status,
       source = excluded.source,
       source_tier = excluded.source_tier,
       source_label = excluded.source_label,
       certainty = excluded.certainty,
       verified_by = excluded.verified_by,
       reported_at = excluded.reported_at,
       sources = excluded.sources,
       updated_at = now()`,
    [playerId, status, href, sourceTier, sourceLabel, certainty, verifiedBy, reportedAt, JSON.stringify(citations)],
  );
  return { description: `${player.name} · ${current.payload.statuses[playerId]} → ${status}` };
}

export async function commitInTransaction(
  query: Query,
  actor: string,
  action: Action,
  body: Record<string, unknown>,
  expectedVersion?: number,
): Promise<{ revision: number; description: string; arrivalId?: number; payload: TrackerSnapshotPayload }> {
  const current = await snapshot(query, true);
  if (expectedVersion !== undefined && current.payload.revision !== expectedVersion) {
    throw new Problem("The tracker changed. Reload before saving.", 409);
  }
  const { description, arrivalId } = await apply(query, action, body, current);
  const nextRevision = current.payload.revision + 1;
  await query(
    `insert into tracker_changes (revision, editor, description, previous) values ($1, $2, $3, $4)`,
    [nextRevision, actor, description, JSON.stringify(current.saved)],
  );
  await query("update tracker_meta set revision=revision+1, updated_at=clock_timestamp() where id=1");
  const next = await snapshot(query, true);
  return { revision: nextRevision, description, arrivalId, payload: next.payload };
}

export async function publishSystemChange(
  actor: string,
  action: "status" | "arrivals" | "restore",
  body: Record<string, unknown>,
): Promise<{ revision: number; description: string; arrivalId?: number; payload: TrackerSnapshotPayload }> {
  return transaction((query) => commitInTransaction(query, actor, action, body));
}

export async function markVerified(
  query: Query,
  actor: string,
  target: { kind: "roster_status"; playerId: string } | { kind: "arrival"; arrivalId: number },
): Promise<{ revision: number; payload: TrackerSnapshotPayload }> {
  const current = await snapshot(query, true);
  let description: string;
  if (target.kind === "roster_status") {
    const player = SQUAD_BY_ID.get(target.playerId);
    if (!player) throw new Problem("Unknown player.", 404);
    const updated = await query(
      "update player_status set verified_by = 'editor', updated_at = now() where player_id = $1 returning player_id",
      [target.playerId],
    );
    if (!updated.length) throw new Problem("Status record not found.", 404);
    description = `Verified ${player.name} (${current.payload.statuses[target.playerId]})`;
  } else {
    const arrival = current.saved.arrivals.find((row) => row.id === target.arrivalId);
    if (!arrival) throw new Problem("Transfer not found.", 404);
    await query(
      "update portal_arrivals set verified_by = 'editor' where season = $1 and id = $2",
      [SEASON, target.arrivalId],
    );
    description = `Verified transfer ${arrival.name} · ${arrival.school}`;
  }
  const nextRevision = current.payload.revision + 1;
  await query(
    `insert into tracker_changes (revision, editor, description, previous) values ($1, $2, $3, $4)`,
    [nextRevision, actor, description, JSON.stringify(current.saved)],
  );
  await query("update tracker_meta set revision=revision+1, updated_at=clock_timestamp() where id=1");
  const next = await snapshot(query, true);
  return { revision: nextRevision, payload: next.payload };
}

export async function publish(request: Request, action: Action) {
  const editor = authenticate(request);
  if (!canEditRoster(editor) || ((action === "reset" || action === "restore") && !editor.owner)) {
    return Response.json({ error: "You do not have permission for this change." }, { status: 403 });
  }
  const body = await request.json().catch(() => null);
  if (!body || !Number.isSafeInteger(body.version)) {
    return Response.json({ error: "Missing tracker version." }, { status: 400 });
  }
  try {
    const result = await transaction((query) =>
      commitInTransaction(query, editor.name, action, body, body.version),
    );
    return Response.json(result.payload);
  } catch (cause) {
    if (cause instanceof Problem) return Response.json({ error: cause.message }, { status: cause.status });
    if ((cause as { code?: string }).code === "23505") {
      return Response.json({ error: "That transfer is already listed." }, { status: 409 });
    }
    console.error("Publish failed", action, (cause as { code?: string }).code);
    return Response.json({ error: "Could not save. Reload and check the tracker." }, { status: 500 });
  }
}
