import { authenticate, canEditRoster, type Editor } from "../src/lib/editor";
import { pollGrokXSearch, validateRawReports, type DroppedReportSample } from "../src/lib/grokPoller";
import type { CandidateView, IngestionRunView } from "../src/lib/ingest";
import { parseArrival, type Arrival } from "../src/lib/portal";
import {
  buildArrivalCandidatePayload,
  buildConflictFingerprint,
  buildFingerprint,
  evaluateQuorum,
  isOpposingMove,
  matchRosterPlayer,
  moveTypeToStage,
  moveTypeToStatus,
  normalizeName,
  pickPrimaryReport,
  QUORUM_WINDOW_MS,
  STAGE_RANK,
  toCitation,
  type MoveType,
  type NormalizedReport,
} from "../src/lib/quorum";
import {
  ACCOUNT_BY_HANDLE,
  inferSourceFromUrl,
  isCertainty,
  MONITORED_ACCOUNTS,
  parseXStatusUrl,
  validateHttpsUrl,
  type Certainty,
  type EvidenceMeta,
} from "../src/lib/sources";
import { canReportPlan, isPortalIntent, SQUAD_BY_ID } from "../src/lib/squad";
import { normalizeDbStatus } from "../src/lib/statusMeta";
import { sendPortalWebhook } from "../src/lib/webhook";
import { isStatus } from "../src/lib/types";
import { Invalid, json, payload, setStatus, transfer, type Bindings, type Snapshot, type Version } from "./tracker";

type Item = Omit<CandidateView, "reports"> & {
  reports: (CandidateView["reports"][number] & NormalizedReport)[];
  arrivalId?: number;
  createdBy?: string;
};
type Change = Version & { description: string; editor: string };
type Control = { token: string; counter: number; runs: string };

type DecisionEntry = {
  fingerprint: string;
  kind: "roster_status" | "arrival";
  playerId: string | null;
  moveType: MoveType;
  label: string;
  reason: string;
  decision: "auto_publish" | "queue_review" | "ignore";
  autoPublished: boolean;
  outlets: string[];
  urls: string[];
  candidateId: number;
  certainty: Certainty;
  publishedRevision: number | null;
  highPriority?: boolean;
  isNewCandidate: boolean;
};

type RunMeta = IngestionRunView & {
  postsFetched?: number;
  droppedCount?: number;
  droppedSamples?: DroppedReportSample[];
  partialError?: string | null;
};

const INGEST_LEASE_TTL_MS = 120_000;
const CLEAN_LOOKBACK_MS = 4 * 60 * 60 * 1000;
const FALLBACK_LOOKBACK_MS = 24 * 60 * 60 * 1000;

function isBotEditor(editor: Editor): boolean {
  return editor.owner || editor.name === "PortalBot";
}

function pacificToday(date = new Date()): string {
  return new Intl.DateTimeFormat("en-CA", {
    timeZone: "America/Los_Angeles",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).format(date);
}

function parseMaxTurns(value: unknown): number | undefined {
  if (typeof value !== "string" || !value.trim()) return undefined;
  const parsed = Number.parseInt(value.trim(), 10);
  return Number.isFinite(parsed) && parsed > 0 ? Math.min(10, Math.max(1, parsed)) : undefined;
}

async function ensureReviewTables(db: Bindings["DB"]) {
  await db.batch([
    db.prepare("CREATE TABLE IF NOT EXISTS review_state (id INTEGER PRIMARY KEY, token TEXT, counter INTEGER, runs TEXT)"),
    db.prepare("INSERT OR IGNORE INTO review_state VALUES (1,'initial',0,'[]')"),
    db.prepare("CREATE TABLE IF NOT EXISTS review_items (id INTEGER PRIMARY KEY, item TEXT NOT NULL)"),
    db.prepare("CREATE TABLE IF NOT EXISTS review_lease (id INTEGER PRIMARY KEY, owner TEXT NOT NULL, expires_at INTEGER NOT NULL)"),
    db.prepare("INSERT OR IGNORE INTO review_lease VALUES (1,'',0)"),
  ]);
}

async function acquireIngestLease(db: Bindings["DB"], owner: string, ttlMs = INGEST_LEASE_TTL_MS): Promise<boolean> {
  await ensureReviewTables(db);
  const now = Date.now();
  const result = await db
    .prepare("UPDATE review_lease SET owner=?, expires_at=? WHERE id=1 AND (expires_at < ? OR owner=?)")
    .bind(owner, now + ttlMs, now, owner)
    .run();
  return Boolean(result.meta.changes);
}

async function releaseIngestLease(db: Bindings["DB"], owner: string): Promise<void> {
  await db
    .prepare("UPDATE review_lease SET owner='', expires_at=0 WHERE id=1 AND owner=?")
    .bind(owner)
    .run()
    .catch(() => undefined);
}

async function readDefaultFromDate(db: Bindings["DB"], nowIso: string): Promise<string> {
  await ensureReviewTables(db);
  const row = await db.prepare("SELECT runs FROM review_state WHERE id=1").first<{ runs: string }>();
  const runs: RunMeta[] = row ? JSON.parse(row.runs) : [];
  // Ignore portal_bot push runs so a failed xAI cron poll is never masked by a bot submission.
  const last = runs.find(r => r.bucket !== "portal_bot" && !r.error && r.finishedAt);
  const baseMs = last?.finishedAt ? Date.parse(last.finishedAt) : Date.parse(nowIso);
  const overlapMs = last?.finishedAt ? CLEAN_LOOKBACK_MS : FALLBACK_LOOKBACK_MS;
  return new Date(baseMs - overlapMs).toISOString().slice(0, 10);
}

// Separate editorial state keeps private reports out of public roster snapshots.
// Idempotent setup supports existing databases with only the versions table.
async function load(db: Bindings["DB"]) {
  await ensureReviewTables(db);
  const [controls, items, versions] = await db.batch([
    db.prepare("SELECT * FROM review_state WHERE id=1"),
    db.prepare("SELECT item FROM review_items ORDER BY id DESC"),
    db.prepare("SELECT revision, changed_at, snapshot FROM versions ORDER BY revision DESC LIMIT 1"),
  ]);
  const control = controls.results[0] as Control;
  const current = versions.results[0] as Version;
  const queue = items.results.map(row => JSON.parse((row as { item: string }).item) as Item);
  const runs: RunMeta[] = JSON.parse(control.runs);
  const state: Snapshot = JSON.parse(current.snapshot);
  const changes: Change[] = [];
  const dirty = new Set<Item>();
  const nextRevision = () => current.revision + changes.length + 1;
  function record(editor: string, description: string) {
    const revision = nextRevision();
    changes.push({ revision, editor, description, changed_at: new Date().toISOString(), snapshot: JSON.stringify(state) });
    return revision;
  }

  async function commit() {
    // D1 batches are atomic. Only the winning writer can use its new token for subsequent writes.
    const token = crypto.randomUUID();
    const guard = " WHERE (SELECT token FROM review_state WHERE id=1)=?";
    const [result] = await db.batch([
      db.prepare(`UPDATE review_state SET token=?,counter=?,runs=? WHERE id=1 AND token=?
        AND (SELECT MAX(revision) FROM versions)=?`)
        .bind(token, control.counter, JSON.stringify(runs.slice(0, 10)), control.token, current.revision),
      ...Array.from(dirty, item => db.prepare("INSERT OR REPLACE INTO review_items SELECT ?,?" + guard)
        .bind(item.id, JSON.stringify(item), token)),
      ...changes.map(v => db.prepare("INSERT INTO versions (revision,editor,description,changed_at,snapshot) SELECT ?,?,?,?,?" + guard)
        .bind(v.revision, v.editor, v.description, v.changed_at, v.snapshot, token)),
    ]);
    if (!result.meta.changes) throw new Invalid("The queue or roster changed. Refresh before retrying.", 409);
  }
  return { current, state, queue, runs, changes, dirty, record, nextRevision, commit, nextId: () => ++control.counter };
}

type Review = Awaited<ReturnType<typeof load>>;

async function commitWithFreshRetry<T>(env: Bindings, work: (ctx: Review) => T): Promise<T> {
  for (let attempt = 0; attempt < 2; attempt += 1) {
    const ctx = await load(env.DB);
    const result = work(ctx);
    try {
      await ctx.commit();
      return result;
    } catch (cause) {
      if (attempt === 0 && cause instanceof Invalid && cause.status === 409) {
        continue;
      }
      throw cause;
    }
  }
  throw new Invalid("Could not commit after retry.", 409);
}

function sameTransfer(player: Pick<Arrival, "name" | "school">, other: Pick<Arrival, "name" | "school">) {
  return normalizeName(player.name) === normalizeName(other.name) && normalizeName(player.school) === normalizeName(other.school);
}

function webhookConfig(env: Bindings) {
  return {
    url: typeof env.ALERT_WEBHOOK_URL === "string" ? env.ALERT_WEBHOOK_URL : undefined,
    secret: typeof env.ALERT_WEBHOOK_SECRET === "string" ? env.ALERT_WEBHOOK_SECRET : undefined,
    headerName: typeof env.ALERT_WEBHOOK_HEADER === "string" ? env.ALERT_WEBHOOK_HEADER : undefined,
  };
}

async function notifyDecisions(env: Bindings, decisions: DecisionEntry[]) {
  const cfg = webhookConfig(env);
  if (!cfg.url?.trim().startsWith("https://")) return;
  for (const d of decisions) {
    if (d.decision === "ignore") continue;
    if (d.decision === "queue_review") {
      if (d.highPriority) {
        await sendPortalWebhook(cfg, {
          event: "high_priority_change",
          priority: "high",
          revision: d.publishedRevision,
          candidateId: d.candidateId,
          label: d.label,
          playerId: d.playerId,
          moveType: d.moveType,
          certainty: d.certainty,
          reason: d.reason,
          outlets: d.outlets,
          urls: d.urls,
          actions: ["undo", "dismiss"],
        });
      } else if (d.isNewCandidate) {
        await sendPortalWebhook(cfg, {
          event: "review_queued",
          priority: "normal",
          candidateId: d.candidateId,
          label: d.label,
          playerId: d.playerId,
          moveType: d.moveType,
          certainty: d.certainty,
          reason: d.reason,
          outlets: d.outlets,
          urls: d.urls,
          actions: ["approve", "dismiss"],
        });
      }
      continue;
    }
    const isHigh = Boolean(d.highPriority);
    await sendPortalWebhook(cfg, {
      event: isHigh ? "high_priority_change" : "auto_published",
      priority: isHigh ? "high" : "normal",
      revision: d.publishedRevision,
      candidateId: d.candidateId,
      label: d.label,
      playerId: d.playerId,
      moveType: d.moveType,
      certainty: d.certainty,
      reason: d.reason,
      outlets: d.outlets,
      urls: d.urls,
      actions: ["undo"],
    });
  }
}

function publish(ctx: Review, item: Item, editor: string, automaticReports?: NormalizedReport[]) {
  const automatic = Boolean(automaticReports);
  const evidenceReports = automaticReports ?? item.reports;
  const primary = pickPrimaryReport(evidenceReports);
  const citation = toCitation(primary);
  const evidence: EvidenceMeta = {
    sourceTier: primary.tier, sourceLabel: citation.label ?? null, reportedAt: primary.postedAt,
    verifiedBy: automatic ? "auto" : "editor", certainty: item.certainty,
    citations: [citation, ...evidenceReports.filter(r => r.url !== primary.url).map(toCitation)],
  };
  let description: string;
  if (isPortalIntent(item)) {
    const id = item.playerId;
    if (!id || !SQUAD_BY_ID.has(id)) throw new Invalid("Check the player before publishing intent.");
    if (!canReportPlan(payload(ctx.changes.at(-1) ?? ctx.current).statuses[id])) {
      throw new Invalid("The player already has a roster decision. Check the roster before dismissing this report.", 409);
    }
    item.proposedStatus = "portal";
    item.certainty = "reported";
    evidence.certainty = "reported";
  }
  if (item.kind === "arrival") {
    const player = item.arrivalPayload && parseArrival(item.arrivalPayload);
    if (!player) throw new Invalid("Add the missing transfer details manually and dismiss this report.");
    const old = ctx.state.arrivals.find(row => sameTransfer(row, player));
    const upgradingArrival = Boolean(
      old && old.stage === player.stage && ctx.state.arrivalMeta?.[old.id]?.certainty === "reported" && item.certainty === "confirmed",
    );
    if (old && STAGE_RANK[old.stage] >= STAGE_RANK[player.stage] && !upgradingArrival) {
      throw new Invalid("Transfer already at this stage or later.", 409);
    }
    item.arrivalId = old?.id ?? ctx.nextRevision();
    description = transfer(ctx.state, { ...player, source: primary.url, action: old ? "edit" : "add",
      id: old?.id, revision: old?.revision }, ctx.nextRevision(), evidence);
  } else {
    if (!item.proposedStatus || !item.playerId) throw new Invalid("Resolve this report manually before dismissing it.");
    description = setStatus(ctx.state, { playerId: item.playerId, status: item.proposedStatus, source: primary.url }, evidence);
  }
  item.publishedRevision = ctx.record(editor, description);
  item.createdBy = editor;
  item.state = automatic ? "auto_published" : "approved";
}

async function revertSingleRecord(
  ctx: Review,
  env: Bindings,
  item: Item,
  editor: Editor,
  allowEditorVerified: boolean,
): Promise<{ undoneRevision: number; newRevision: number; description: string }> {
  if (!item.publishedRevision) throw new Invalid("This item has no published revision to undo.", 409);
  const id = item.playerId;
  const arrivalId = item.arrivalId!;
  const meta = id ? ctx.state.statusMeta?.[id] : ctx.state.arrivalMeta?.[arrivalId];
  const published = await env.DB.prepare("SELECT snapshot FROM versions WHERE revision=?").bind(item.publishedRevision).first<Version>();
  if (!published) throw new Invalid("Published revision unavailable.", 404);
  const original: Snapshot = JSON.parse(published.snapshot);
  const originalMeta = id ? original.statusMeta?.[id] : original.arrivalMeta?.[arrivalId];

  if (isPortalIntent(item) && id && original.portalPlans?.[id]) {
    if (ctx.state.portalPlans?.[id] !== original.portalPlans[id]) {
      throw new Invalid("This portal report has since changed. Refresh the queue.", 409);
    }
    delete ctx.state.portalPlans[id];
  } else {
    const allowedVerification = allowEditorVerified
      ? meta?.verifiedBy === "auto" || meta?.verifiedBy === "editor"
      : meta?.verifiedBy === "auto";
    if (!allowedVerification || JSON.stringify(meta) !== JSON.stringify(originalMeta)) {
      throw new Invalid("This record has since changed. Refresh the queue.", 409);
    }
    const row = await env.DB.prepare("SELECT snapshot FROM versions WHERE revision=?").bind(item.publishedRevision - 1).first<Version>();
    if (!row) throw new Invalid("Previous revision unavailable.", 404);
    const before: Snapshot = JSON.parse(row.snapshot);
    if (id) {
      const prevStatus = before.overrides[id] ? normalizeDbStatus(id, before.overrides[id]) : null;
      if (prevStatus) ctx.state.overrides[id] = prevStatus;
      else delete ctx.state.overrides[id];
      if (before.sources[id]) ctx.state.sources[id] = before.sources[id];
      else delete ctx.state.sources[id];
      if (before.statusMeta?.[id]) (ctx.state.statusMeta ??= {})[id] = before.statusMeta[id];
      else delete ctx.state.statusMeta?.[id];
      if (before.portalPlans?.[id]) (ctx.state.portalPlans ??= {})[id] = before.portalPlans[id];
      else delete ctx.state.portalPlans?.[id];
    } else {
      ctx.state.arrivals = ctx.state.arrivals.filter(p => p.id !== arrivalId);
      const old = before.arrivals.find(p => p.id === arrivalId);
      if (old) {
        if (ctx.state.arrivals.some(p => sameTransfer(p, old))) {
          throw new Invalid("This transfer was re-added. Check the roster.", 409);
        }
        ctx.state.arrivals.push(old);
        ctx.state.arrivals.sort((a, b) => b.announced.localeCompare(a.announced) || a.name.localeCompare(b.name));
      }
      if (before.arrivalMeta?.[arrivalId]) (ctx.state.arrivalMeta ??= {})[arrivalId] = before.arrivalMeta[arrivalId];
      else delete ctx.state.arrivalMeta?.[arrivalId];
    }
  }

  const undoneRevision = item.publishedRevision;
  const description = `Undid ${item.state === "auto_published" ? "automatic " : ""}change #${undoneRevision}`;
  item.state = "reverted";
  item.reviewedBy = editor.name;
  item.updatedAt = item.reviewedAt = new Date().toISOString();
  ctx.dirty.add(item);
  const newRevision = ctx.record(editor.name, description);
  return { undoneRevision, newRevision, description };
}

async function decide(ctx: Review, env: Bindings, body: Record<string, unknown>, editor: Editor) {
  if (body.version !== ctx.current.revision) throw new Invalid("Roster changed. Reload before reviewing.", 409);
  const item = ctx.queue.find(row => row.id === body.candidateId);
  if (!item || (body.updatedAt && body.updatedAt !== item.updatedAt)) throw new Invalid("Refresh the review queue.", 409);
  const action = body.action;
  if (action === "reprocess") {
    if (!editor.owner) throw new Invalid("Owner access required.", 403);
    if (env.AUTO_PUBLISH_ENABLED !== "true" || item.state !== "pending" || body.updatedAt !== item.updatedAt ||
        !item.playerId || !item.reports.length || !item.reports.every(r =>
          r.moveType === "portal_entry" && r.playerId === item.playerId && buildFingerprint(r) === item.fingerprint)) {
      throw new Invalid("Refresh the pending portal entry and check automatic publishing.", 409);
    }
    // Only reevaluate saved evidence. Never accept caller-supplied reports or bypass review checks.
    processReports(ctx, [], true, item);
    await ctx.commit();
    return;
  }
  if (action === "undo" && !editor.owner) throw new Invalid("Owner access required.", 403);
  if (item.state === "pending" && action === "dismiss") item.state = "dismissed";
  else if (item.state === "pending" && action === "approve") publish(ctx, item, editor.name);
  else if (item.state === "auto_published" && item.publishedRevision && action === "verify") {
    const id = item.playerId;
    const arrivalId = item.arrivalId!;
    const meta = id ? ctx.state.statusMeta?.[id] : ctx.state.arrivalMeta?.[arrivalId];
    const published = await env.DB.prepare("SELECT snapshot FROM versions WHERE revision=?").bind(item.publishedRevision).first<Version>();
    const original: Snapshot = JSON.parse(published!.snapshot);
    if (isPortalIntent(item) && id && original.portalPlans?.[id]) {
      if (ctx.state.portalPlans?.[id] !== original.portalPlans[id]) {
        throw new Invalid("This portal report has since changed. Refresh the queue.", 409);
      }
      item.state = "approved";
    } else if (meta?.verifiedBy !== "auto" || JSON.stringify(meta) !== JSON.stringify(id ? original.statusMeta?.[id] : original.arrivalMeta?.[arrivalId])) {
      throw new Invalid("This record has since changed. Refresh the queue.", 409);
    } else {
      meta.verifiedBy = "editor";
      item.state = "approved";
    }
    ctx.record(editor.name, `Verified automatic change #${item.publishedRevision}`);
  } else if (item.state === "auto_published" && item.publishedRevision && action === "undo") {
    await revertSingleRecord(ctx, env, item, editor, false);
    await ctx.commit();
    return;
  } else throw new Invalid("Review action unavailable.", 409);
  item.reviewedBy = editor.name;
  item.updatedAt = item.reviewedAt = new Date().toISOString();
  ctx.dirty.add(item);
  await ctx.commit();
}

function mergeDismissedReports(existing: Item["reports"], incoming: Item["reports"]): Item["reports"] {
  const map = new Map<string, Item["reports"][number]>();
  for (const r of existing) map.set(r.externalId, r);
  for (const r of incoming) if (!map.has(r.externalId)) map.set(r.externalId, r);
  return [...map.values()];
}

function processReports(ctx: Review, input: NormalizedReport[], auto: boolean, retry?: Item) {
  // Deduplicate against all historical reports (including reverted/dismissed tweets),
  // but exclude reverted and non-conflict dismissed items from 48h conflict detection.
  const allPrior = ctx.queue.flatMap(item => item.reports);
  const seen = new Set(allPrior.map(r => r.externalId));
  const conflictPrior = ctx.queue
    .filter(item => item.state !== "reverted" && (item.state !== "dismissed" || item.reports.some(r => r.moveType === "conflict")))
    .flatMap(item => item.reports);
  const fresh = input.filter(r => !seen.has(r.externalId) && r.moveType !== "ignore");
  const groups = new Map<string, NormalizedReport[]>();
  if (retry) groups.set(retry.fingerprint, []);
  for (const r of fresh) {
    const key = r.moveType === "conflict" ? buildConflictFingerprint(r) : buildFingerprint(r) ?? buildConflictFingerprint(r);
    if (!groups.has(key)) groups.set(key, []);
    groups.get(key)!.push(r);
  }

  const decisions: DecisionEntry[] = [];
  for (const [fingerprint, group] of groups) {
    const pending = retry ?? ctx.queue.find(item => item.fingerprint === fingerprint && item.state === "pending");
    const reports = [...(pending?.reports ?? []), ...group.map(r => ({
      ...r,
      rawJson: {},
      id: ctx.nextId(),
      outletLabel: ACCOUNT_BY_HANDLE.get(r.handle)?.outletLabel ?? (r.tier === "player" ? `@${r.handle}` : r.outlet),
    }))];
    const { playerId, moveType, rawPlayerName } = group[0] ?? reports[0];
    const kind = moveTypeToStage(moveType) ? "arrival" : "roster_status";
    const proposedStatus = moveTypeToStatus(moveType);
    const tracker = payload(ctx.changes.at(-1) ?? ctx.current);
    const meta = playerId ? tracker.statusMeta[playerId] : null;
    const tentativeArrival = kind === "arrival" ? buildArrivalCandidatePayload(reports, moveType) : null;
    const parsedTentative = tentativeArrival ? parseArrival(tentativeArrival) : null;
    const existingTentativeArrival = parsedTentative
      ? tracker.arrivals.find(row => sameTransfer(row, parsedTentative))
      : undefined;
    const existingArrivalMeta = existingTentativeArrival ? tracker.arrivalMeta[existingTentativeArrival.id] : null;

    // A published "reported" item is no longer pending; retain its evidence while it backs
    // the current reported status or arrival stage so a second source upgrades it to confirmed.
    const published =
      kind === "roster_status" && moveType !== "portal_intent" && proposedStatus && playerId &&
      tracker.statuses[playerId] === proposedStatus && meta?.certainty === "reported"
        ? ctx.queue.find(item => item.fingerprint === fingerprint && item.certainty === "reported" &&
            (item.state === "auto_published" || item.state === "approved") &&
            item.reports.some(r => meta.citations.some(c => c.url === r.url)))
        : kind === "arrival" && existingTentativeArrival &&
            existingTentativeArrival.stage === moveTypeToStage(moveType) && existingArrivalMeta?.certainty === "reported"
          ? ctx.queue.find(item => item.fingerprint === fingerprint && item.certainty === "reported" &&
              (item.state === "auto_published" || item.state === "approved") &&
              item.reports.some(r => existingArrivalMeta.citations.some(c => c.url === r.url)))
          : undefined;

    const evidence = [...(published?.reports ?? []), ...reports];
    const newest = Math.max(...evidence.map(r => Date.parse(r.postedAt)));
    const recent = evidence.filter(r => newest - Date.parse(r.postedAt) <= QUORUM_WINDOW_MS);
    const conflicts = [...conflictPrior, ...fresh].filter(r =>
      Math.abs(newest - Date.parse(r.postedAt)) <= QUORUM_WINDOW_MS &&
      (playerId ? r.playerId === playerId : normalizeName(rawPlayerName) === normalizeName(r.rawPlayerName)) &&
      isOpposingMove(moveType, r.moveType));
    const arrivalPayload = kind === "arrival" ? buildArrivalCandidatePayload(recent, moveType) : null;
    const evaluation = evaluateQuorum({
      kind,
      moveType,
      playerId,
      proposedStatus,
      arrivalCandidate: arrivalPayload,
      reports: recent,
      conflictingReportsInWindow: conflicts,
      existingArrivals: tracker.arrivals,
      existingArrivalMeta: tracker.arrivalMeta,
      currentStatus: playerId ? tracker.statuses[playerId] : undefined,
      currentMeta: meta,
    });
    const now = new Date().toISOString();
    const isNewCandidate = !pending;
    let item: Item = {
      id: pending?.id ?? ctx.nextId(),
      fingerprint,
      kind,
      playerId,
      proposedStatus,
      arrivalPayload,
      reports,
      playerName: playerId ? SQUAD_BY_ID.get(playerId)?.name ?? null : null,
      firstSeenAt: pending?.firstSeenAt ?? now,
      updatedAt: now,
      reviewedAt: null,
      reviewedBy: null,
      publishedRevision: null,
      certainty: evaluation.certainty,
      state: "pending",
      decisionReason: evaluation.reason,
    };
    const transferDetails = arrivalPayload && parseArrival(arrivalPayload);
    const existing = transferDetails && tracker.arrivals.find(row => sameTransfer(row, transferDetails));
    const protectedRecord = (playerId && tracker.sources[playerId] && !tracker.statusMeta[playerId]) ||
      (existing && tracker.arrivalMeta[existing.id]?.verifiedBy !== "auto" && tracker.arrivalMeta[existing.id]?.certainty !== "reported");
    const blockProtected = Boolean(protectedRecord) && evaluation.certainty === "reported";

    let highPriority = Boolean(evaluation.highPriority);
    if (moveType === "conflict") {
      const hasLiveRecord =
        Boolean(playerId && tracker.statuses[playerId] && tracker.statuses[playerId] !== "waiting") ||
        tracker.arrivals.some(row => normalizeName(row.name) === normalizeName(rawPlayerName));
      const monitored = reports.some(r => ACCOUNT_BY_HANDLE.has(r.handle));
      item.state = "pending";
      item.decisionReason =
        hasLiveRecord && monitored
          ? "Disputing report received for live record — verify or undo manually."
          : "Conflicting report. Check the current status manually.";
      highPriority = hasLiveRecord && monitored;
    } else if (evaluation.decision === "ignore") {
      item.state = "dismissed";
    } else if (evaluation.decision === "auto_publish") {
      if (blockProtected) item.decisionReason = "Existing editor record requires review.";
      else if (playerId && recent.some(r => matchRosterPlayer(r.rawPlayerName) !== playerId)) item.decisionReason = "Check the player identity.";
      else if (!auto) item.decisionReason += " · Automatic publishing disabled";
      else if (newest < Date.now() - QUORUM_WINDOW_MS || newest > Date.now() + 300000) {
        item.decisionReason = "Check the report date before publishing.";
      } else {
        if (kind === "arrival") item.arrivalPayload = buildArrivalCandidatePayload(evaluation.independentReports, moveType);
        if (kind === "arrival" && (!item.arrivalPayload || !parseArrival(item.arrivalPayload))) {
          item.arrivalPayload = arrivalPayload;
          item.decisionReason = "Check missing details in confirmed transfer reports.";
        } else publish(ctx, item, "Grok Bot (auto)", evaluation.independentReports);
      }
    }

    if (pending) ctx.queue.splice(ctx.queue.indexOf(pending), 1);
    if (item.state === "dismissed") {
      // Reuse existing dismissed row per fingerprint so repeated already-tracked tweets don't bloat D1.
      const priorDismissed = ctx.queue.find(row => row.fingerprint === fingerprint && row.state === "dismissed");
      if (priorDismissed) {
        priorDismissed.reports = mergeDismissedReports(priorDismissed.reports, item.reports);
        priorDismissed.updatedAt = now;
        priorDismissed.decisionReason = item.decisionReason;
        item = priorDismissed;
        ctx.dirty.add(item);
      } else {
        ctx.queue.unshift(item);
        ctx.dirty.add(item);
      }
    } else {
      ctx.queue.unshift(item);
      ctx.dirty.add(item);
    }

    decisions.push({
      fingerprint,
      kind,
      playerId,
      moveType,
      label: item.playerName ?? rawPlayerName,
      reason: item.decisionReason,
      decision: item.state === "dismissed" ? "ignore" : item.state === "auto_published" ? "auto_publish" : "queue_review",
      autoPublished: item.state === "auto_published",
      outlets: evaluation.outlets,
      urls: recent.map(r => r.url),
      candidateId: item.id,
      certainty: item.certainty,
      publishedRevision: item.publishedRevision,
      highPriority,
      isNewCandidate,
    });
  }
  return {
    newReports: fresh.length,
    candidatesUpdated: decisions.length,
    decisions,
    autoPublished: decisions.filter(d => d.autoPublished).length,
    queued: decisions.filter(d => d.decision === "queue_review").length,
  };
}

function validDate(value: unknown): value is string {
  return typeof value === "string" && /^\d{4}-\d{2}-\d{2}$/.test(value) &&
    Number.isFinite(Date.parse(value)) && new Date(value).toISOString().slice(0, 10) === value;
}

function statusToMoveType(status: string): MoveType {
  switch (status) {
    case "back": return "back";
    case "portal": return "portal_entry";
    case "draft": return "draft";
    case "graduating": return "graduating";
    default: return "ignore";
  }
}

function stageToMoveType(stage: string): MoveType {
  switch (stage) {
    case "Signed": return "transfer_in_signed";
    case "Enrolled": return "transfer_in_enrolled";
    default: return "transfer_in_commit";
  }
}

async function handleBotPublish(ctx: Review, env: Bindings, body: Record<string, unknown>, editor: Editor) {
  if (!isBotEditor(editor)) {
    throw new Invalid("Only the owner or PortalBot can publish directly.", 403);
  }
  const rawSource = typeof body.source === "string" ? body.source : typeof body.url === "string" ? body.url : "";
  const validUrl = validateHttpsUrl(rawSource);
  if (!validUrl) throw new Invalid("Provide a valid HTTPS source URL.");
  const parsedX = parseXStatusUrl(validUrl);
  const source = parsedX?.normalizedUrl ?? validUrl;
  // Default omitted certainty to "reported" so rumors aren't accidentally locked as confirmed.
  const certainty: Certainty = body.certainty === undefined ? "reported" : isCertainty(body.certainty) ? body.certainty : (() => {
    throw new Invalid("Invalid certainty. Use 'confirmed' or 'reported'.");
  })();
  const inferred = inferSourceFromUrl(source);
  const nowDate = new Date();
  const now = nowDate.toISOString();
  const reportedAt =
    typeof body.reportedAt === "string" && Number.isFinite(Date.parse(body.reportedAt))
      ? new Date(body.reportedAt).toISOString()
      : now;
  const sourceLabel =
    typeof body.sourceLabel === "string" && body.sourceLabel.trim()
      ? body.sourceLabel.trim().slice(0, 120)
      : inferred.label;

  const isArrival =
    body.kind === "arrival" ||
    (body.kind !== "roster_status" && !body.status && (Boolean(body.school) || Boolean(body.stage)));

  const currentTracker = payload(ctx.current);

  if (isArrival) {
    const rawName = typeof body.name === "string" ? body.name : typeof body.playerName === "string" ? body.playerName : "";
    const announced = validDate(body.announced) ? body.announced : pacificToday(nowDate);
    const parsedArrival = parseArrival({
      name: rawName,
      school: body.school,
      position: body.position,
      stage: body.stage,
      announced,
      source,
    });
    if (!parsedArrival) {
      const missing = [
        !rawName.trim() ? "name" : null,
        typeof body.school !== "string" || !body.school.trim() ? "school" : null,
        !body.position ? "position" : null,
        !body.stage ? "stage" : null,
      ].filter(Boolean);
      throw new Invalid(
        missing.length
          ? `Missing required transfer fields: ${missing.join(", ")}.`
          : "Check transfer player name, previous school, position, stage, date, and source URL.",
      );
    }

    const old = ctx.state.arrivals.find(row => sameTransfer(row, parsedArrival));
    const oldMeta = old ? ctx.state.arrivalMeta?.[old.id] : undefined;
    if (
      old &&
      old.stage === parsedArrival.stage &&
      old.position === parsedArrival.position &&
      oldMeta?.certainty === certainty &&
      (parseXStatusUrl(old.source)?.normalizedUrl ?? old.source) === source
    ) {
      return json({
        ok: true,
        alreadyCurrent: true,
        kind: "arrival",
        revision: ctx.current.revision,
        arrivalId: old.id,
        certainty,
        source,
        summary: currentTracker.summary,
      });
    }

    const evidence: EvidenceMeta = {
      sourceTier: inferred.tier,
      sourceLabel,
      certainty,
      verifiedBy: "editor",
      reportedAt,
      citations: [{
        url: source,
        label: sourceLabel,
        ...(inferred.handle ? { handle: inferred.handle } : {}),
        ...(inferred.outlet ? { outlet: inferred.outlet } : {}),
        tier: inferred.tier,
        postedAt: reportedAt,
      }],
    };
    const nextRev = ctx.nextRevision();
    const arrivalId = old?.id ?? nextRev;
    const description = transfer(
      ctx.state,
      { ...parsedArrival, source, action: old ? "edit" : "add", id: old?.id, revision: old?.revision },
      nextRev,
      evidence,
    );
    const revision = ctx.record(editor.name, description);
    const moveType = stageToMoveType(parsedArrival.stage);

    // Dismiss any stale pending queue items for this same transfer at equal or earlier stage.
    for (const row of ctx.queue) {
      if (row.state !== "pending" || row.kind !== "arrival" || !row.arrivalPayload) continue;
      const pendingArrival = parseArrival(row.arrivalPayload);
      if (
        pendingArrival &&
        sameTransfer(pendingArrival, parsedArrival) &&
        STAGE_RANK[pendingArrival.stage] <= STAGE_RANK[parsedArrival.stage]
      ) {
        row.state = "dismissed";
        row.reviewedBy = editor.name;
        row.reviewedAt = row.updatedAt = now;
        ctx.dirty.add(row);
      }
    }

    const reports: Item["reports"] = parsedX
      ? [{
          id: ctx.nextId(),
          externalId: `x:${parsedX.tweetId}`,
          url: source,
          handle: parsedX.handle,
          outlet: inferred.outlet ?? `unmonitored:${parsedX.handle}`,
          outletLabel: sourceLabel,
          tier: inferred.tier,
          postedAt: reportedAt,
          verbatimText: description,
          isCitationEcho: false,
          citedHandle: null,
          moveType,
          certainty,
          playerId: null,
          rawPlayerName: parsedArrival.name,
          previousSchool: parsedArrival.school,
          position: parsedArrival.position,
          reasoning: `Direct publish by ${editor.name}`,
          rawJson: {},
        }]
      : [];
    const standardFingerprint = buildFingerprint({
      moveType,
      playerId: null,
      rawPlayerName: parsedArrival.name,
      previousSchool: parsedArrival.school,
    });
    const item: Item = {
      id: ctx.nextId(),
      fingerprint: certainty === "reported" && standardFingerprint ? standardFingerprint : `arrival:direct:${arrivalId}:${revision}`,
      kind: "arrival",
      playerId: null,
      playerName: null,
      proposedStatus: null,
      certainty,
      arrivalPayload: { ...parsedArrival },
      arrivalId,
      state: "approved",
      decisionReason: `Direct publish by ${editor.name}`,
      publishedRevision: revision,
      firstSeenAt: now,
      updatedAt: now,
      reviewedBy: editor.name,
      reviewedAt: now,
      createdBy: editor.name,
      reports,
    };
    ctx.queue.unshift(item);
    ctx.dirty.add(item);
    await ctx.commit();

    const updated = payload(ctx.changes.at(-1)!);
    if (body.notify === true) {
      await sendPortalWebhook(webhookConfig(env), {
        event: "bot_published",
        priority: "normal",
        revision,
        candidateId: item.id,
        label: description,
        moveType,
        certainty,
        reason: `Published directly by ${editor.name}`,
        urls: [source],
        actions: ["undo"],
      });
    }
    return json({
      ok: true,
      alreadyCurrent: false,
      kind: "arrival",
      revision,
      undoId: revision,
      description,
      arrivalId,
      certainty,
      source,
      summary: updated.summary,
    });
  }

  // Roster status update
  const rawPlayerId = typeof body.playerId === "string" ? body.playerId.trim() : "";
  const rawPlayerName = typeof body.playerName === "string" ? body.playerName.trim() : "";
  const playerId = SQUAD_BY_ID.has(rawPlayerId) ? rawPlayerId : matchRosterPlayer(rawPlayerName || rawPlayerId);
  if (!playerId || !SQUAD_BY_ID.has(playerId)) {
    throw new Invalid(`Could not match UW roster player${rawPlayerName || rawPlayerId ? `: ${rawPlayerName || rawPlayerId}` : "."}`);
  }
  if (!isStatus(body.status)) {
    throw new Invalid("Invalid status. Use back, waiting, graduating, draft, or portal.");
  }
  const targetStatus = body.status;
  const existingSource = currentTracker.sources[playerId];
  const existingMeta = currentTracker.statusMeta[playerId];
  if (
    currentTracker.statuses[playerId] === targetStatus &&
    existingMeta?.certainty === certainty &&
    existingSource &&
    (parseXStatusUrl(existingSource)?.normalizedUrl ?? existingSource) === source
  ) {
    return json({
      ok: true,
      alreadyCurrent: true,
      kind: "roster_status",
      revision: ctx.current.revision,
      playerId,
      status: targetStatus,
      certainty,
      source,
      summary: currentTracker.summary,
    });
  }

  const evidence: EvidenceMeta = {
    sourceTier: inferred.tier,
    sourceLabel,
    certainty,
    verifiedBy: "editor",
    reportedAt,
    citations: [{
      url: source,
      label: sourceLabel,
      ...(inferred.handle ? { handle: inferred.handle } : {}),
      ...(inferred.outlet ? { outlet: inferred.outlet } : {}),
      tier: inferred.tier,
      postedAt: reportedAt,
    }],
  };
  const description = setStatus(ctx.state, { playerId, status: targetStatus, source }, evidence);
  const revision = ctx.record(editor.name, description);
  const player = SQUAD_BY_ID.get(playerId)!;
  const moveType = statusToMoveType(targetStatus);

  // Dismiss any stale pending queue items for this same player and target status.
  for (const row of ctx.queue) {
    if (row.state !== "pending" || row.kind !== "roster_status" || row.playerId !== playerId) continue;
    if (row.proposedStatus === targetStatus) {
      row.state = "dismissed";
      row.reviewedBy = editor.name;
      row.reviewedAt = row.updatedAt = now;
      ctx.dirty.add(row);
    }
  }

  const reports: Item["reports"] = parsedX
    ? [{
        id: ctx.nextId(),
        externalId: `x:${parsedX.tweetId}`,
        url: source,
        handle: parsedX.handle,
        outlet: inferred.outlet ?? `unmonitored:${parsedX.handle}`,
        outletLabel: sourceLabel,
        tier: inferred.tier,
        postedAt: reportedAt,
        verbatimText: description,
        isCitationEcho: false,
        citedHandle: null,
        moveType,
        certainty,
        playerId,
        rawPlayerName: player.name,
        previousSchool: null,
        position: null,
        reasoning: `Direct publish by ${editor.name}`,
        rawJson: {},
      }]
    : [];
  const standardFingerprint = buildFingerprint({
    moveType,
    playerId,
    rawPlayerName: player.name,
    previousSchool: null,
  });
  const item: Item = {
    id: ctx.nextId(),
    fingerprint: certainty === "reported" && standardFingerprint ? standardFingerprint : `roster:direct:${playerId}:${revision}`,
    kind: "roster_status",
    playerId,
    playerName: player.name,
    proposedStatus: targetStatus,
    certainty,
    arrivalPayload: null,
    state: "approved",
    decisionReason: `Direct publish by ${editor.name}`,
    publishedRevision: revision,
    firstSeenAt: now,
    updatedAt: now,
    reviewedBy: editor.name,
    reviewedAt: now,
    createdBy: editor.name,
    reports,
  };
  ctx.queue.unshift(item);
  ctx.dirty.add(item);
  await ctx.commit();

  const updated = payload(ctx.changes.at(-1)!);
  if (body.notify === true) {
    await sendPortalWebhook(webhookConfig(env), {
      event: "bot_published",
      priority: "normal",
      revision,
      candidateId: item.id,
      label: description,
      playerId,
      moveType,
      certainty,
      reason: `Published directly by ${editor.name}`,
      urls: [source],
      actions: ["undo"],
    });
  }
  return json({
    ok: true,
    alreadyCurrent: false,
    kind: "roster_status",
    revision,
    undoId: revision,
    description,
    playerId,
    status: targetStatus,
    certainty,
    source,
    summary: updated.summary,
  });
}

async function handleBotUndo(ctx: Review, env: Bindings, body: Record<string, unknown>, editor: Editor) {
  const canUndoItem = (item: Item) =>
    editor.owner ||
    (editor.name === "PortalBot" && (item.state === "auto_published" || item.createdBy === "Grok Bot (auto)")) ||
    item.createdBy === editor.name;

  let item: Item | undefined;
  if (Number.isSafeInteger(body.revision)) {
    item = ctx.queue.find(
      row => row.publishedRevision === body.revision && (row.state === "auto_published" || row.state === "approved"),
    );
    if (!item) throw new Invalid(`No undoable revision #${body.revision} found.`, 404);
    if (!canUndoItem(item)) throw new Invalid("You do not have permission to undo this revision.", 403);
  } else if (Number.isSafeInteger(body.candidateId)) {
    item = ctx.queue.find(
      row => row.id === body.candidateId && (row.state === "auto_published" || row.state === "approved"),
    );
    if (!item) throw new Invalid("No undoable item found for that candidateId.", 404);
    if (!canUndoItem(item)) throw new Invalid("You do not have permission to undo this item.", 403);
  } else {
    item = ctx.queue
      .filter(row => row.publishedRevision != null && (row.state === "auto_published" || row.state === "approved") && canUndoItem(row))
      .sort((a, b) => (b.publishedRevision ?? 0) - (a.publishedRevision ?? 0))[0];
    if (!item) throw new Invalid("No recent undoable revision found.", 404);
  }

  const result = await revertSingleRecord(ctx, env, item, editor, true);
  await ctx.commit();
  const updated = payload(ctx.changes.at(-1)!);
  if (body.notify === true) {
    await sendPortalWebhook(webhookConfig(env), {
      event: "bot_undone",
      priority: "normal",
      revision: result.newRevision,
      candidateId: item.id,
      label: result.description,
      playerId: item.playerId,
      certainty: item.certainty,
      reason: `Undone by ${editor.name}`,
    });
  }
  return json({
    ok: true,
    undoneRevision: result.undoneRevision,
    newRevision: result.newRevision,
    description: result.description,
    summary: updated.summary,
  });
}

export async function runScheduledIngest(env: Bindings): Promise<void> {
  if (env.CRON_INGEST_DISABLED === "true") {
    console.info("Scheduled ingest skipped: CRON_INGEST_DISABLED is true.");
    return;
  }
  const apiKey = typeof env.XAI_API_KEY === "string" ? env.XAI_API_KEY.trim() : "";
  if (!apiKey) {
    console.warn("Scheduled ingest skipped: XAI_API_KEY is not configured.");
    return;
  }
  const leaseOwner = `cron:${crypto.randomUUID()}`;
  let leased = false;
  try {
    leased = await acquireIngestLease(env.DB, leaseOwner);
    if (!leased) {
      console.info("Scheduled ingest skipped: another poll holds the lease.");
      return;
    }
    const autoPublishEnabled = env.AUTO_PUBLISH_ENABLED === "true";
    const startedAt = new Date().toISOString();
    const fromDate = await readDefaultFromDate(env.DB, startedAt);
    let polled;
    try {
      polled = await pollGrokXSearch({
        apiKey,
        fromDate,
        model: typeof env.XAI_MODEL === "string" ? env.XAI_MODEL : undefined,
        maxTurns: parseMaxTurns(env.XAI_MAX_TURNS),
      });
    } catch (cause) {
      const errorMsg = cause instanceof Error ? cause.message.slice(0, 300) : "Scheduled X search failed.";
      await commitWithFreshRetry(env, ctx => {
        ctx.runs.unshift({
          id: ctx.nextId(),
          bucket: "uw_quorum_cron",
          fromDate,
          dryRun: false,
          startedAt,
          finishedAt: new Date().toISOString(),
          reportsFound: 0,
          candidatesUpdated: 0,
          autoPublished: 0,
          error: errorMsg,
        });
      });
      console.error("Scheduled ingest failed:", errorMsg);
      return;
    }

    const summary = await commitWithFreshRetry(env, ctx => {
      const result = processReports(ctx, polled.reports, autoPublishEnabled);
      const run: RunMeta = {
        id: ctx.nextId(),
        bucket: "uw_quorum_cron",
        fromDate,
        dryRun: false,
        startedAt,
        finishedAt: new Date().toISOString(),
        reportsFound: polled.reports.length,
        candidatesUpdated: result.candidatesUpdated,
        autoPublished: result.autoPublished,
        error: null,
        partialError: polled.batchErrors?.length ? polled.batchErrors.join("; ").slice(0, 300) : null,
        postsFetched: polled.postsFetched,
        droppedCount: polled.droppedCount,
        droppedSamples: polled.droppedSamples.slice(0, 5),
      };
      ctx.runs.unshift(run);
      return result;
    });
    await notifyDecisions(env, summary.decisions);
  } catch (cause) {
    console.error("Scheduled ingest error:", cause instanceof Error ? cause.message : cause);
  } finally {
    if (leased) await releaseIngestLease(env.DB, leaseOwner);
  }
}

export async function review(request: Request, env: Bindings, path: string) {
  const post = request.method === "POST";
  const rawEditor = authenticate(request, env);
  const editor = canEditRoster(rawEditor) ? rawEditor : null;
  const cron =
    (path === "/api/ingest" || path === "/api/ingest/reports") &&
    post &&
    authenticate(request, { PORTAL_OWNER_KEY: env.CRON_SECRET });

  if (path === "/api/bot/publish" || path === "/api/bot/undo") {
    if (!post) throw new Invalid("Method not allowed.", 405);
    if (!editor) throw new Invalid("Editor or owner authorization required.", 403);
    const body = await request.json().catch(() => null);
    if (!body || typeof body !== "object" || Array.isArray(body)) throw new Invalid("Expected a JSON object.");
    const ctx = await load(env.DB);
    return path === "/api/bot/publish"
      ? handleBotPublish(ctx, env, body as Record<string, unknown>, editor)
      : handleBotUndo(ctx, env, body as Record<string, unknown>, editor);
  }

  if (path === "/api/ingest/reports") {
    if (!post) throw new Invalid("Method not allowed.", 405);
    if (!editor && !cron) throw new Invalid("Access denied.", 403);
    const body = await request.json().catch(() => null);
    if (!body || typeof body !== "object" || Array.isArray(body)) throw new Invalid("Expected a JSON object.");
    const payloadBody = body as Record<string, unknown>;
    if (payloadBody.dryRun !== undefined && typeof payloadBody.dryRun !== "boolean") {
      throw new Invalid("Invalid dry-run setting.");
    }
    const dryRun = payloadBody.dryRun === true;
    const rawReports = payloadBody.reports;
    if (!Array.isArray(rawReports)) throw new Invalid("Expected a reports array.");
    const autoPublishEnabled = env.AUTO_PUBLISH_ENABLED === "true";
    const validated = validateRawReports(rawReports);
    const startedAt = new Date().toISOString();
    const fromDate = validDate(payloadBody.fromDate) ? payloadBody.fromDate : pacificToday();

    if (dryRun) {
      const ctx = await load(env.DB);
      const summary = processReports(ctx, validated.reports, false);
      return json({
        ...summary,
        dryRun: true,
        runId: null,
        reportsReceived: validated.reports.length,
        droppedReports: validated.droppedCount,
        droppedSamples: validated.droppedSamples.slice(0, 5),
        autoPublishEnabled: false,
      });
    }

    const { runId, summary } = await commitWithFreshRetry(env, ctx => {
      const result = processReports(ctx, validated.reports, autoPublishEnabled);
      const run: RunMeta = {
        id: ctx.nextId(),
        bucket: "portal_bot",
        fromDate,
        dryRun: false,
        startedAt,
        finishedAt: new Date().toISOString(),
        reportsFound: validated.reports.length,
        candidatesUpdated: result.candidatesUpdated,
        autoPublished: result.autoPublished,
        error: null,
        droppedCount: validated.droppedCount,
        droppedSamples: validated.droppedSamples.slice(0, 5),
      };
      ctx.runs.unshift(run);
      return { runId: run.id, summary: result };
    });
    await notifyDecisions(env, summary.decisions);
    return json({
      ...summary,
      dryRun: false,
      runId,
      reportsReceived: validated.reports.length,
      droppedReports: validated.droppedCount,
      droppedSamples: validated.droppedSamples.slice(0, 5),
      autoPublishEnabled,
    });
  }

  const ingest = path === "/api/ingest";
  if ((!editor && !cron) || (post && ingest && !editor?.owner && !cron)) throw new Invalid("Access denied.", 403);
  if (!post && request.method !== "GET") throw new Invalid("Method not allowed.", 405);
  const apiKey = typeof env.XAI_API_KEY === "string" ? env.XAI_API_KEY.trim() : "";
  const autoPublishEnabled = env.AUTO_PUBLISH_ENABLED === "true";
  const body = post ? await request.json().catch(() => null) : {};
  if (!body || typeof body !== "object" || Array.isArray(body)) throw new Invalid("Expected a JSON object.");

  if (post && ingest) {
    if (!apiKey) throw new Invalid("XAI_API_KEY is not configured.", 503);
    if (body.dryRun !== undefined && typeof body.dryRun !== "boolean") throw new Invalid("Invalid dry-run setting.");
    const dryRun = body.dryRun === true;
    const toDate = validDate(body.toDate) ? body.toDate : undefined;
    const startedAt = new Date().toISOString();
    const fromDate = validDate(body.fromDate) ? body.fromDate : await readDefaultFromDate(env.DB, startedAt);
    const leaseOwner = `ingest:${crypto.randomUUID()}`;
    let leased = false;
    if (!dryRun) {
      leased = await acquireIngestLease(env.DB, leaseOwner);
      if (!leased) throw new Invalid("Another ingestion poll is already running. Try again shortly.", 409);
    }
    try {
      let polled;
      try {
        // Poll xAI BEFORE loading D1 so concurrent bot publishes never cause a wasted 409.
        polled = await pollGrokXSearch({
          apiKey,
          fromDate,
          toDate,
          model: typeof env.XAI_MODEL === "string" ? env.XAI_MODEL : undefined,
          maxTurns: parseMaxTurns(env.XAI_MAX_TURNS),
        });
      } catch {
        const errorMsg = "X search failed. Check the model and API configuration.";
        if (!dryRun) {
          await commitWithFreshRetry(env, ctx => {
            ctx.runs.unshift({
              id: ctx.nextId(),
              bucket: "uw_quorum",
              fromDate,
              dryRun: false,
              startedAt,
              finishedAt: new Date().toISOString(),
              reportsFound: 0,
              candidatesUpdated: 0,
              autoPublished: 0,
              error: errorMsg,
            });
          });
        }
        throw new Invalid(errorMsg, 502);
      }

      if (dryRun) {
        const ctx = await load(env.DB);
        const summary = processReports(ctx, polled.reports, false);
        return json({
          ...summary,
          dryRun: true,
          runId: null,
          reportsReceived: polled.reports.length,
          modelUsed: polled.modelUsed,
          droppedReports: polled.droppedCount,
          droppedSamples: polled.droppedSamples.slice(0, 5),
          postsFetched: polled.postsFetched,
          ...(polled.batchErrors?.length ? { batchErrors: polled.batchErrors } : {}),
          autoPublishEnabled: false,
        });
      }

      const { runId, summary } = await commitWithFreshRetry(env, ctx => {
        const result = processReports(ctx, polled.reports, autoPublishEnabled);
        const run: RunMeta = {
          id: ctx.nextId(),
          bucket: "uw_quorum",
          fromDate,
          dryRun: false,
          startedAt,
          finishedAt: new Date().toISOString(),
          reportsFound: polled.reports.length,
          candidatesUpdated: result.candidatesUpdated,
          autoPublished: result.autoPublished,
          error: null,
          partialError: polled.batchErrors?.length ? polled.batchErrors.join("; ").slice(0, 300) : null,
          postsFetched: polled.postsFetched,
          droppedCount: polled.droppedCount,
          droppedSamples: polled.droppedSamples.slice(0, 5),
        };
        ctx.runs.unshift(run);
        return { runId: run.id, summary: result };
      });
      await notifyDecisions(env, summary.decisions);
      return json({
        ...summary,
        dryRun: false,
        runId,
        reportsReceived: polled.reports.length,
        modelUsed: polled.modelUsed,
        droppedReports: polled.droppedCount,
        droppedSamples: polled.droppedSamples.slice(0, 5),
        postsFetched: polled.postsFetched,
        ...(polled.batchErrors?.length ? { batchErrors: polled.batchErrors } : {}),
        autoPublishEnabled,
      });
    } finally {
      if (leased) await releaseIngestLease(env.DB, leaseOwner);
    }
  }

  const ctx = await load(env.DB);
  if (post) await decide(ctx, env, body, editor!);
  const tracker = payload(ctx.changes.at(-1) ?? ctx.current);
  const candidates = ctx.queue.filter(item => {
    if (item.state === "pending") return true;
    if (item.state !== "auto_published") return false;
    if (isPortalIntent(item) && item.playerId && tracker.portalPlans[item.playerId]) {
      const link = tracker.portalPlans[item.playerId];
      return item.reports.some(r => r.url === link);
    }
    const meta = item.playerId ? tracker.statusMeta[item.playerId] : tracker.arrivalMeta[item.arrivalId!];
    return meta?.verifiedBy === "auto" && meta.certainty === item.certainty &&
      meta.citations.some(c => item.reports.some(r => r.url === c.url));
  });
  return json({
    runs: ctx.runs,
    autoPublishEnabled,
    grokConfigured: Boolean(apiKey),
    monitoredAccounts: MONITORED_ACCOUNTS,
    ...(!ingest && { candidates, targetedUndo: true }),
    ...(post && { tracker }),
  });
}
