import type { D1Database } from "@cloudflare/workers-types";
import { inferSourceFromUrl, isCertainty, normalizeCitations, validateHttpsUrl, type EvidenceMeta } from "../src/lib/sources";
import { parseArrival, type Arrival } from "../src/lib/portal";
import { applySeededPortalEvidence, defaultStatusMap, SQUAD_BY_ID } from "../src/lib/squad";
import { normalizeDbStatus } from "../src/lib/statusMeta";
import { summarize } from "../src/lib/summary";
import { isStatus, type StatusMap } from "../src/lib/types";

export type Bindings = Record<string, unknown> & { DB: D1Database };
export type Snapshot = {
  statusMeta?: Record<string, EvidenceMeta>;
  arrivalMeta?: Record<number, EvidenceMeta>;
  portalPlans?: Record<string, string>;
  overrides: StatusMap;
  sources: Record<string, string>;
  arrivals: Arrival[];
};
export type Version = { snapshot: string; revision: number; changed_at: string };

const defaults: StatusMap = defaultStatusMap();

export function normalizeOverrides(overrides: Record<string, string> | undefined): StatusMap {
  const clean: StatusMap = {};
  for (const [id, raw] of Object.entries(overrides ?? {})) {
    if (!SQUAD_BY_ID.has(id)) continue;
    const status = normalizeDbStatus(id, raw);
    if (status) clean[id] = status;
  }
  return clean;
}

export function json(value: unknown, status = 200) {
  return Response.json(value, { status, headers: { "Cache-Control": "no-store", "X-Content-Type-Options": "nosniff" } });
}

export function payload(version: Version) {
  const { overrides, arrivals, sources, statusMeta = {}, arrivalMeta = {}, portalPlans = {} } = JSON.parse(version.snapshot) as Snapshot;
  const statuses = { ...defaults, ...normalizeOverrides(overrides) };
  const seededSources = { ...sources };
  const seededMeta = { ...statusMeta };
  applySeededPortalEvidence(statuses, seededSources, seededMeta);
  return { revision: version.revision, updatedAt: version.changed_at, statuses, sources: seededSources, statusMeta: seededMeta, arrivalMeta, portalPlans, arrivals, summary: summarize(statuses) };
}

export class Invalid extends Error {
  constructor(message: string, readonly status = 400) { super(message); }
}

export function transfer(state: Snapshot, body: Record<string, unknown>, nextId: number, evidence?: EvidenceMeta) {
  const { action, id, revision } = body;
  if (action !== "add" && action !== "edit" && action !== "remove") throw new Invalid("Unknown action.");
  const old = state.arrivals.find((p) => p.id === id);
  if (action !== "add" && (!old || old.revision !== revision)) throw new Invalid("Transfer changed. Reload first.", 409);
  if (action === "remove") {
    state.arrivals = state.arrivals.filter((p) => p.id !== id);
    delete state.arrivalMeta?.[old!.id];
    return `Removed ${old!.name} from transfers`;
  }
  const player = parseArrival(body);
  if (!player) throw new Invalid("Check the player, date and HTTPS source link.");
  if (action === "edit") state.arrivals = state.arrivals.filter((p) => p.id !== id);
  if (state.arrivals.some((p) => p.name.toLowerCase() === player.name.toLowerCase() &&
      p.school.toLowerCase() === player.school.toLowerCase())) throw new Invalid("That transfer is already listed.", 409);
  const arrivalId = action === "add" ? nextId : old!.id;
  (state.arrivalMeta ??= {})[arrivalId] = evidence ?? manualEvidence(player.source, body);
  state.arrivals.push({ ...player, id: arrivalId,
    revision: action === "add" ? 1 : old!.revision + 1 });
  state.arrivals.sort((a, b) => b.announced.localeCompare(a.announced) || a.name.localeCompare(b.name));
  return `${action === "add" ? "Added" : "Updated"} ${player.name} · ${player.school} · ${player.stage}`;
}

function manualEvidence(source: string, body: Record<string, unknown>): EvidenceMeta {
  if (body.certainty !== undefined && !isCertainty(body.certainty)) throw new Invalid("Invalid certainty.");
  const inferred = inferSourceFromUrl(source);
  const label = (typeof body.sourceLabel === "string" && body.sourceLabel.trim().slice(0, 120)) || inferred.label;
  const citations = normalizeCitations([], source);
  if (!citations.length) throw new Invalid("Check the source URL.");
  citations[0].label = label;
  return { sourceLabel: label, sourceTier: inferred.tier, certainty: body.certainty ?? "confirmed",
    verifiedBy: "editor", reportedAt: new Date().toISOString(), citations };
}

export function setStatus(state: Snapshot, body: Record<string, unknown>, evidence?: EvidenceMeta) {
  const { playerId, status } = body;
  if (typeof playerId !== "string" || !isStatus(status)) throw new Invalid("Invalid player or status.");
  const player = SQUAD_BY_ID.get(playerId);
  if (!player) throw new Invalid("Unknown player.");
  const url = validateHttpsUrl(body.source);
  if (!url) throw new Invalid("Use a public HTTPS link.");
  const previous = (state.overrides[playerId] ? normalizeDbStatus(playerId, state.overrides[playerId]) : null) ?? defaults[playerId];
  state.overrides[playerId] = status;
  delete state.portalPlans?.[playerId];
  state.sources[playerId] = url;
  const meta = evidence ?? manualEvidence(url, body);
  (state.statusMeta ??= {})[playerId] = meta;
  return `${player.name} · ${previous} → ${status} (${meta.certainty})`;
}
