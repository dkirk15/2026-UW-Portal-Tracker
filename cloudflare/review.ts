import { authenticate } from "../src/lib/editor";
import { pollGrokXSearch } from "../src/lib/grokPoller";
import type { CandidateView, IngestionRunView } from "../src/lib/ingest";
import { parseArrival, type Arrival } from "../src/lib/portal";
import {
  buildArrivalCandidatePayload, buildFingerprint, evaluateQuorum, isOpposingMove, matchRosterPlayer,
  moveTypeToStage, moveTypeToStatus, normalizeName, pickPrimaryReport, QUORUM_WINDOW_MS,
  STAGE_RANK, toCitation, type NormalizedReport,
} from "../src/lib/quorum";
import { ACCOUNT_BY_HANDLE, MONITORED_ACCOUNTS, type EvidenceMeta } from "../src/lib/sources";
import { canReportPlan, isPortalIntent, SQUAD_BY_ID } from "../src/lib/squad";
import { normalizeDbStatus } from "../src/lib/statusMeta";
import { Invalid, json, payload, setStatus, transfer, type Bindings, type Snapshot, type Version } from "./tracker";

type Item = Omit<CandidateView, "reports"> & { reports: (CandidateView["reports"][number] & NormalizedReport)[]; arrivalId?: number };
type Change = Version & { description: string; editor: string };
type Control = { token: string; counter: number; runs: string };

// Separate editorial state keeps private reports out of public roster snapshots.
// Idempotent setup supports existing databases with only the versions table.
async function load(db: Bindings["DB"]) {
  await db.batch([
    db.prepare("CREATE TABLE IF NOT EXISTS review_state (id INTEGER PRIMARY KEY, token TEXT, counter INTEGER, runs TEXT)"),
    db.prepare("INSERT OR IGNORE INTO review_state VALUES (1,'initial',0,'[]')"),
    db.prepare("CREATE TABLE IF NOT EXISTS review_items (id INTEGER PRIMARY KEY, item TEXT NOT NULL)"),
  ]);
  const [controls, items, versions] = await db.batch([
    db.prepare("SELECT * FROM review_state WHERE id=1"),
    db.prepare("SELECT item FROM review_items ORDER BY id DESC"),
    db.prepare("SELECT revision, changed_at, snapshot FROM versions ORDER BY revision DESC LIMIT 1"),
  ]);
  const control = controls.results[0] as Control;
  const current = versions.results[0] as Version;
  const queue = items.results.map(row => JSON.parse((row as { item: string }).item) as Item);
  const runs: IngestionRunView[] = JSON.parse(control.runs);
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
        .bind(token, control.counter, JSON.stringify(runs.slice(0,10)), control.token, current.revision),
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

function sameTransfer(player: Arrival, other: Pick<Arrival, "name" | "school">) {
  return normalizeName(player.name) === normalizeName(other.name) && normalizeName(player.school) === normalizeName(other.school);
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
    if (old && STAGE_RANK[old.stage] >= STAGE_RANK[player.stage]) throw new Invalid("Transfer already at this stage or later.", 409);
    item.arrivalId = old?.id ?? ctx.nextRevision();
    description = transfer(ctx.state, { ...player, source: primary.url, action: old ? "edit" : "add",
      id: old?.id, revision: old?.revision }, ctx.nextRevision(), evidence);
  } else {
    if (!item.proposedStatus || !item.playerId) throw new Invalid("Resolve this report manually before dismissing it.");
    description = setStatus(ctx.state, { playerId: item.playerId, status: item.proposedStatus, source: primary.url }, evidence);
  }
  item.publishedRevision = ctx.record(editor, description);
  item.state = automatic ? "auto_published" : "approved";
}

async function decide(ctx: Review, env: Bindings, body: Record<string, unknown>, editor: { name: string; owner: boolean }) {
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
  else if (item.state === "auto_published" && item.publishedRevision && (action === "verify" || action === "undo")) {
    const id = item.playerId;
    const arrivalId = item.arrivalId!;
    const meta = id ? ctx.state.statusMeta?.[id] : ctx.state.arrivalMeta?.[arrivalId];
    const published = await env.DB.prepare("SELECT snapshot FROM versions WHERE revision=?").bind(item.publishedRevision).first<Version>();
    const original: Snapshot = JSON.parse(published!.snapshot);
    if (isPortalIntent(item) && id && original.portalPlans?.[id]) {
      if (ctx.state.portalPlans?.[id] !== original.portalPlans[id]) {
        throw new Invalid("This portal report has since changed. Refresh the queue.", 409);
      }
      // Old revisions stored only a source link.
      if (action === "undo") delete ctx.state.portalPlans[id];
      item.state = action === "undo" ? "reverted" : "approved";
    } else if (meta?.verifiedBy !== "auto" || JSON.stringify(meta) !== JSON.stringify(id ? original.statusMeta?.[id] : original.arrivalMeta?.[arrivalId])) {
      throw new Invalid("This record has since changed. Refresh the queue.", 409);
    } else if (action === "verify") {
      meta.verifiedBy = "editor";
      item.state = "approved";
    } else {
      const row = await env.DB.prepare("SELECT snapshot FROM versions WHERE revision=?").bind(item.publishedRevision - 1).first<Version>();
      const before: Snapshot = JSON.parse(row!.snapshot);
      if (id) {
        const prevStatus = before.overrides[id] ? normalizeDbStatus(id, before.overrides[id]) : null;
        if (prevStatus) ctx.state.overrides[id] = prevStatus;
        else delete ctx.state.overrides[id];
        if (before.sources[id]) ctx.state.sources[id] = before.sources[id];
        else delete ctx.state.sources[id];
        if (before.statusMeta?.[id]) ctx.state.statusMeta![id] = before.statusMeta[id];
        else delete ctx.state.statusMeta![id];
        if (before.portalPlans?.[id]) (ctx.state.portalPlans ??= {})[id] = before.portalPlans[id];
        else delete ctx.state.portalPlans?.[id];
      } else {
        ctx.state.arrivals = ctx.state.arrivals.filter(p => p.id !== arrivalId);
        const old = before.arrivals.find(p => p.id === arrivalId);
        if (old) {
          if (ctx.state.arrivals.some(p => sameTransfer(p, old))) throw new Invalid("This transfer was re-added. Check the roster.", 409);
          ctx.state.arrivals.push(old);
          ctx.state.arrivals.sort((a,b) => b.announced.localeCompare(a.announced) || a.name.localeCompare(b.name));
        }
        if (before.arrivalMeta?.[arrivalId]) ctx.state.arrivalMeta![arrivalId] = before.arrivalMeta[arrivalId];
        else delete ctx.state.arrivalMeta![arrivalId];
      }
      item.state = "reverted";
    }
    ctx.record(editor.name, `${action === "undo" ? "Undid" : "Verified"} automatic change #${item.publishedRevision}`);
  } else throw new Invalid("Review action unavailable.", 409);
  item.reviewedBy = editor.name;
  item.updatedAt = item.reviewedAt = new Date().toISOString();
  ctx.dirty.add(item);
  await ctx.commit();
}

function processReports(ctx: Review, input: NormalizedReport[], auto: boolean, retry?: Item) {
  const prior = ctx.queue.flatMap(item => item.reports);
  const seen = new Set(prior.map(r => r.externalId));
  const fresh = input.filter(r => !seen.has(r.externalId) && r.moveType !== "ignore");
  const groups = new Map<string, NormalizedReport[]>();
  if (retry) groups.set(retry.fingerprint, []);
  for (const r of fresh) {
    const key = buildFingerprint(r) ?? `conflict:${r.externalId}`;
    if (!groups.has(key)) groups.set(key, []);
    groups.get(key)!.push(r);
  }

  const decisions = [];
  for (const [fingerprint, group] of groups) {
    const pending = retry ?? ctx.queue.find(item => item.fingerprint === fingerprint && item.state === "pending");
    const reports = [...(pending?.reports ?? []), ...group.map(r => ({
      ...r, rawJson: {}, id: ctx.nextId(), outletLabel: ACCOUNT_BY_HANDLE.get(r.handle)?.outletLabel ?? r.outlet,
    }))];
    const { playerId, moveType, rawPlayerName } = group[0] ?? reports[0];
    const kind = moveTypeToStage(moveType) ? "arrival" : "roster_status";
    const proposedStatus = moveTypeToStatus(moveType);
    const tracker = payload(ctx.changes.at(-1) ?? ctx.current);
    const meta = playerId ? tracker.statusMeta[playerId] : null;
    // A published report is no longer pending. Include its evidence in subsequent
    // checks while it still backs this player's current reported departure.
    const published = moveType === "portal_entry" && meta?.certainty === "reported"
      ? ctx.queue.find(item => item.fingerprint === fingerprint && item.certainty === "reported" &&
          (item.state === "auto_published" || item.state === "approved") &&
          item.reports.some(r => meta.citations.some(c => c.url === r.url)))
      : undefined;
    const evidence = [...(published?.reports ?? []), ...reports];
    const newest = Math.max(...evidence.map(r => Date.parse(r.postedAt)));
    const recent = evidence.filter(r => newest - Date.parse(r.postedAt) <= QUORUM_WINDOW_MS);
    const conflicts = [...prior, ...fresh].filter(r =>
      Math.abs(newest - Date.parse(r.postedAt)) <= QUORUM_WINDOW_MS &&
      (playerId ? r.playerId === playerId : normalizeName(rawPlayerName) === normalizeName(r.rawPlayerName)) &&
      isOpposingMove(moveType, r.moveType));
    const arrivalPayload = kind === "arrival" ? buildArrivalCandidatePayload(recent, moveType) : null;
    const evaluation = evaluateQuorum({ kind, moveType, playerId, proposedStatus, arrivalCandidate: arrivalPayload,
      reports: recent, conflictingReportsInWindow: conflicts, existingArrivals: tracker.arrivals,
      currentStatus: playerId ? tracker.statuses[playerId] : undefined,
      currentMeta: meta });
    const now = new Date().toISOString();
    const item: Item = {
      id: pending?.id ?? ctx.nextId(), fingerprint, kind, playerId, proposedStatus, arrivalPayload, reports,
      playerName: playerId ? SQUAD_BY_ID.get(playerId)?.name ?? null : null,
      firstSeenAt: pending?.firstSeenAt ?? now, updatedAt: now, reviewedAt: null, reviewedBy: null,
      publishedRevision: null, certainty: evaluation.certainty, state: "pending", decisionReason: evaluation.reason,
    };
    const transferDetails = arrivalPayload && parseArrival(arrivalPayload);
    const existing = transferDetails && tracker.arrivals.find(row => sameTransfer(row, transferDetails));
    const protectedRecord = (playerId && tracker.sources[playerId] && !tracker.statusMeta[playerId]) ||
      (existing && tracker.arrivalMeta[existing.id]?.verifiedBy !== "auto");
    if (moveType === "conflict") item.decisionReason = "Conflicting report. Check the current status manually.";
    else if (evaluation.decision === "ignore") item.state = "dismissed";
    else if (evaluation.decision === "auto_publish") {
      if (protectedRecord) item.decisionReason = "Existing editor record requires review.";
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
    ctx.queue.unshift(item);
    ctx.dirty.add(item);
    decisions.push({ fingerprint, kind, playerId, moveType, label: item.playerName ?? rawPlayerName, reason: item.decisionReason,
      decision: item.state === "dismissed" ? "ignore" : item.state === "auto_published" ? "auto_publish" : "queue_review",
      autoPublished: item.state === "auto_published", outlets: evaluation.outlets, urls: recent.map(r => r.url) });
  }
  return { newReports: fresh.length, candidatesUpdated: decisions.length, decisions,
    autoPublished: ctx.changes.length, queued: decisions.filter(d => d.decision === "queue_review").length };
}


function validDate(value: unknown): value is string {
  return typeof value === "string" && /^\d{4}-\d{2}-\d{2}$/.test(value) &&
    Number.isFinite(Date.parse(value)) && new Date(value).toISOString().slice(0,10) === value;
}

export async function review(request: Request, env: Bindings, path: string) {
  const ingest = path === "/api/ingest";
  const post = request.method === "POST";
  const editor = authenticate(request, env);
  const cron = ingest && post && authenticate(request, { PORTAL_OWNER_KEY: env.CRON_SECRET });
  if ((!editor && !cron) || (post && ingest && !editor?.owner && !cron)) throw new Invalid("Access denied.", 403);
  if (!post && request.method !== "GET") throw new Invalid("Method not allowed.", 405);
  const ctx = await load(env.DB);
  const apiKey = typeof env.XAI_API_KEY === "string" ? env.XAI_API_KEY.trim() : "";
  const autoPublishEnabled = env.AUTO_PUBLISH_ENABLED === "true";
  const body = post ? await request.json().catch(() => null) : {};
  if (!body || typeof body !== "object" || Array.isArray(body)) throw new Invalid("Expected a JSON object.");
  if (post && ingest) {
    if (!apiKey) throw new Invalid("XAI_API_KEY is not configured.", 503);
    const startedAt = new Date().toISOString();
    const last = ctx.runs.find(r => !r.error && r.finishedAt);
    const fromDate = validDate(body.fromDate) ? body.fromDate :
      new Date(Date.parse(last?.finishedAt ?? startedAt) - 86400000).toISOString().slice(0,10);
    if (body.dryRun !== undefined && typeof body.dryRun !== "boolean") throw new Invalid("Invalid dry-run setting.");
    const dryRun = body.dryRun === true;
    const toDate = validDate(body.toDate) ? body.toDate : undefined;
    const run: IngestionRunView = { id: ctx.nextId(), bucket: "uw_quorum", fromDate, dryRun,
      startedAt, finishedAt: null, reportsFound: 0, candidatesUpdated: 0, autoPublished: 0, error: null };
    let polled;
    try {
      polled = await pollGrokXSearch({ apiKey, fromDate, toDate, model: typeof env.XAI_MODEL === "string" ? env.XAI_MODEL : undefined });
    } catch {
      run.error = "X search failed. Check the model and API configuration.";
      run.finishedAt = new Date().toISOString();
      if (!dryRun) { ctx.runs.unshift(run); await ctx.commit(); }
      throw new Invalid(run.error, 502);
    }
    const summary = processReports(ctx, polled.reports, autoPublishEnabled && !dryRun);
    if (!dryRun) {
      run.finishedAt = new Date().toISOString();
      run.reportsFound = polled.reports.length;
      run.candidatesUpdated = summary.candidatesUpdated;
      run.autoPublished = summary.autoPublished;
      ctx.runs.unshift(run);
      await ctx.commit();
      if (typeof env.ALERT_WEBHOOK_URL === "string" && env.ALERT_WEBHOOK_URL.startsWith("https://")) {
        for (const d of summary.decisions.filter(d => d.decision !== "ignore")) {
          const text = [d.label, d.reason, ...d.urls].join("\n");
          await fetch(env.ALERT_WEBHOOK_URL, { method: "POST", headers: { "Content-Type": "application/json" },
            body: JSON.stringify({ text, content: text }) }).catch(() => undefined);
        }
      }
    }
    return json({ ...summary, dryRun, runId: dryRun ? null : run.id, reportsReceived: polled.reports.length,
      modelUsed: polled.modelUsed, droppedReports: polled.droppedCount, autoPublishEnabled: autoPublishEnabled && !dryRun });
  }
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
  return json({ runs: ctx.runs, autoPublishEnabled, grokConfigured: Boolean(apiKey), monitoredAccounts: MONITORED_ACCOUNTS,
    ...(!ingest && { candidates, targetedUndo: true }), ...(post && { tracker }) });
}
