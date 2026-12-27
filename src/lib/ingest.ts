import { sql, transaction, type Query } from "./db";
import { authenticate, type Editor } from "./editor";
import type { DroppedReportSample } from "./grokPoller";
import { parseArrival, SEASON, type Arrival } from "./portal";
import {
  buildConflictFingerprint, buildFingerprint, buildArrivalCandidatePayload, isEchoStance, isOpposingMove, matchRosterPlayer,
  pickPrimaryReport, evaluateQuorum, moveTypeToStage, moveTypeToStatus, normalizeAmplifiers, normalizeName,
  QUORUM_WINDOW_MS, STAGE_RANK, toCitation, type MoveType, type NormalizedReport, type QuorumResult,
} from "./quorum";
import {
  ACCOUNT_BY_HANDLE,
  inferSourceFromUrl,
  isCertainty,
  parseXStatusUrl,
  validateHttpsUrl,
  type Certainty,
  type SourceCitation,
  type SourceTier,
} from "./sources";
import { SQUAD_BY_ID } from "./squad";
import { commitInTransaction, getTracker, Problem, restoreSnapshot, snapshot } from "./store";
import { isStatus, type Status } from "./types";
import { sendPortalWebhook } from "./webhook";

export type IngestOptions = {
  dryRun: boolean;
  autoPublishEnabled: boolean;
  bucket?: string;
  fromDate?: string;
  notifyWebhookUrl?: string;
  notifyWebhookSecret?: string;
  notifyWebhookHeader?: string;
  fetchImpl?: typeof fetch;
};

export type IngestDecisionPreview = {
  fingerprint: string;
  kind: "roster_status" | "arrival";
  moveType: MoveType;
  playerId: string | null;
  label: string;
  decision: QuorumResult["decision"];
  reason: string;
  outlets: string[];
  autoPublished: boolean;
  urls: string[];
  highPriority?: boolean;
};

export type IngestSummary = {
  runId: number | null;
  dryRun: boolean;
  autoPublishEnabled: boolean;
  reportsReceived: number;
  newReports: number;
  candidatesUpdated: number;
  autoPublished: number;
  queued: number;
  decisions: IngestDecisionPreview[];
};

type StoredReportRow = {
  id: number;
  external_id: string;
  url: string;
  handle: string;
  outlet: string;
  tier: SourceTier;
  posted_at: Date | string;
  verbatim_text: string;
  is_citation_echo: boolean;
  cited_handle: string | null;
  move_type: MoveType;
  certainty: Certainty;
  player_id: string | null;
  raw_player_name: string;
  previous_school: string | null;
  position: NormalizedReport["position"];
  reasoning: string;
  raw_json: Record<string, unknown>;
};

export type CandidateReportView = {
  id: number;
  externalId: string;
  url: string;
  handle: string;
  outlet: string;
  outletLabel: string;
  tier: SourceTier;
  postedAt: string;
  verbatimText: string;
  isCitationEcho: boolean;
  citedHandle: string | null;
  moveType: MoveType;
  certainty: Certainty;
  rawPlayerName: string;
  previousSchool: string | null;
  position: string | null;
  reasoning: string;
};

export type CandidateView = {
  id: number;
  fingerprint: string;
  kind: "roster_status" | "arrival";
  playerId: string | null;
  playerName: string | null;
  proposedStatus: Status | null;
  certainty: Certainty;
  arrivalPayload: Record<string, unknown> | null;
  state: "pending" | "auto_published" | "approved" | "dismissed" | "reverted";
  decisionReason: string;
  publishedRevision: number | null;
  firstSeenAt: string;
  updatedAt: string;
  reviewedBy: string | null;
  reviewedAt: string | null;
  reports: CandidateReportView[];
};

export type IngestionRunView = {
  id: number;
  bucket: string;
  fromDate: string;
  dryRun: boolean;
  startedAt: string;
  finishedAt: string | null;
  reportsFound: number;
  candidatesUpdated: number;
  autoPublished: number;
  error: string | null;
  partialError?: string | null;
  postsFetched?: number;
  droppedCount?: number;
  droppedSamples?: DroppedReportSample[];
};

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

function rowToReport(row: StoredReportRow): NormalizedReport {
  const raw = row.raw_json ?? {};
  const amplifiedByHandles = normalizeAmplifiers(raw.amplifiedByHandles);
  const amplifyingUrls = Array.isArray(raw.amplifyingUrls)
    ? raw.amplifyingUrls.filter((u): u is string => typeof u === "string")
    : [];
  const echoStance = isEchoStance(raw.echoStance) ? raw.echoStance : "neutral";
  const imageText = typeof raw.imageText === "string" && raw.imageText.trim() ? raw.imageText.trim() : null;
  return {
    externalId: row.external_id,
    url: row.url,
    handle: row.handle,
    outlet: row.outlet,
    tier: row.tier,
    postedAt: new Date(row.posted_at).toISOString(),
    verbatimText: row.verbatim_text,
    imageText,
    isCitationEcho: row.is_citation_echo,
    citedHandle: row.cited_handle,
    amplifiedByHandles,
    amplifyingUrls,
    echoStance,
    moveType: row.move_type,
    certainty: row.certainty,
    playerId: row.player_id,
    rawPlayerName: row.raw_player_name,
    previousSchool: row.previous_school,
    position: row.position,
    reasoning: row.reasoning,
    rawJson: raw,
  };
}

function candidateLabel(
  kind: "roster_status" | "arrival",
  playerId: string | null,
  moveType: MoveType,
  reports: NormalizedReport[],
): string {
  if (kind === "arrival") {
    const stage = moveTypeToStage(moveType) ?? moveType;
    const first = reports[0];
    return `${first?.rawPlayerName ?? "Unknown"} (${first?.previousSchool ?? "Unknown school"}) → ${stage}`;
  }
  const name = (playerId && SQUAD_BY_ID.get(playerId)?.name) || reports[0]?.rawPlayerName || "Unknown";
  return `${name} → ${moveTypeToStatus(moveType) ?? moveType}`;
}

export async function getDefaultFromDate(query: Query = sql): Promise<string> {
  const [last] = await query<{ finished_at: Date | string | null }>(
    `select finished_at
     from ingestion_runs
     where dry_run = false and bucket <> 'portal_bot' and error is null and finished_at is not null
     order by finished_at desc
     limit 1`,
  );
  const baseMs = last?.finished_at ? new Date(last.finished_at).getTime() : Date.now();
  const overlapMs = last?.finished_at ? baseMs - 4 * 60 * 60 * 1000 : baseMs - 24 * 60 * 60 * 1000;
  return new Date(overlapMs).toISOString().slice(0, 10);
}

export async function ingestReports(reports: NormalizedReport[], options: IngestOptions): Promise<IngestSummary> {
  const bucket = options.bucket ?? "uw_quorum";
  const fromDate = options.fromDate ?? new Date(Date.now() - 24 * 60 * 60 * 1000).toISOString().slice(0, 10);
  const fetchImpl = options.fetchImpl ?? fetch;
  const notifyWebhookUrl = options.notifyWebhookUrl ?? process.env.ALERT_WEBHOOK_URL;
  const notifyWebhookSecret = options.notifyWebhookSecret ?? process.env.ALERT_WEBHOOK_SECRET;
  const notifyWebhookHeader = options.notifyWebhookHeader ?? process.env.ALERT_WEBHOOK_HEADER;
  const webhookCfg = {
    url: notifyWebhookUrl,
    secret: notifyWebhookSecret,
    headerName: notifyWebhookHeader,
    fetchImpl,
  };

  const grouped = new Map<string, NormalizedReport[]>();
  for (const report of reports) {
    const fingerprint =
      report.moveType === "conflict" ? buildConflictFingerprint(report) : buildFingerprint(report);
    if (!fingerprint) continue;
    const list = grouped.get(fingerprint) ?? [];
    list.push(report);
    grouped.set(fingerprint, list);
  }

  if (options.dryRun) {
    const tracker = await getTracker();
    const decisions: IngestDecisionPreview[] = [];
    for (const [fingerprint, groupReports] of grouped.entries()) {
      const moveType = groupReports[0].moveType;
      const kind: "roster_status" | "arrival" = moveTypeToStage(moveType) ? "arrival" : "roster_status";
      const playerId = groupReports.find((r) => r.playerId)?.playerId ?? null;
      const proposedStatus = kind === "roster_status" ? moveTypeToStatus(moveType) : null;
      const arrivalCandidate = kind === "arrival" ? buildArrivalCandidatePayload(groupReports, moveType) : null;
      const newestMs = Math.max(...groupReports.map((r) => Date.parse(r.postedAt)));
      const normName = normalizeName(groupReports[0].rawPlayerName);
      const conflicts = reports.filter((other) => {
        if (Math.abs(newestMs - Date.parse(other.postedAt)) > QUORUM_WINDOW_MS) return false;
        const samePlayer = playerId
          ? other.playerId === playerId
          : normalizeName(other.rawPlayerName) === normName;
        return samePlayer && isOpposingMove(moveType, other.moveType);
      });
      const result = evaluateQuorum({
        kind,
        moveType,
        playerId,
        proposedStatus,
        arrivalCandidate,
        reports: groupReports,
        conflictingReportsInWindow: conflicts,
        currentStatus: playerId ? tracker.statuses[playerId] : undefined,
        currentMeta: playerId ? tracker.statusMeta[playerId] ?? null : null,
        existingArrivals: tracker.arrivals,
        existingArrivalMeta: tracker.arrivalMeta,
      });
      decisions.push({
        fingerprint,
        kind,
        moveType,
        playerId,
        label: candidateLabel(kind, playerId, moveType, groupReports),
        decision: result.decision,
        reason: result.reason,
        outlets: result.outlets,
        autoPublished: false,
        urls: groupReports.map((r) => r.url),
        highPriority: result.highPriority,
      });
    }
    const [runRow] = await sql<{ id: number }>(
      `insert into ingestion_runs (bucket, from_date, dry_run, finished_at, reports_found, candidates_updated, auto_published)
       values ($1, $2, true, now(), $3, $4, 0)
       returning id`,
      [bucket, fromDate, reports.length, decisions.filter((d) => d.decision !== "ignore").length],
    );
    return {
      runId: runRow?.id ?? null,
      dryRun: true,
      autoPublishEnabled: false,
      reportsReceived: reports.length,
      newReports: 0,
      candidatesUpdated: decisions.filter((d) => d.decision !== "ignore").length,
      autoPublished: 0,
      queued: decisions.filter((d) => d.decision === "queue_review" || d.decision === "auto_publish").length,
      decisions,
    };
  }

  const [runRow] = await sql<{ id: number }>(
    `insert into ingestion_runs (bucket, from_date, dry_run) values ($1, $2, false) returning id`,
    [bucket, fromDate],
  );
  const runId = runRow.id;
  let newReports = 0;
  let candidatesUpdated = 0;
  let autoPublished = 0;
  let queued = 0;
  const decisions: IngestDecisionPreview[] = [];

  try {
    const reportIdByExternal = new Map<string, number>();
    for (const report of reports) {
      const inserted = await sql<{ id: number }>(
        `insert into source_reports
           (external_id, url, handle, outlet, tier, posted_at, verbatim_text, is_citation_echo, cited_handle,
            move_type, certainty, player_id, raw_player_name, previous_school, position, reasoning, raw_json)
         values ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16,$17::jsonb)
         on conflict (external_id) do nothing
         returning id`,
        [
          report.externalId,
          report.url,
          report.handle,
          report.outlet,
          report.tier,
          report.postedAt,
          report.verbatimText,
          report.isCitationEcho,
          report.citedHandle,
          report.moveType,
          report.certainty,
          report.playerId,
          report.rawPlayerName,
          report.previousSchool,
          report.position,
          report.reasoning,
          JSON.stringify(report.rawJson),
        ],
      );
      if (inserted.length) {
        newReports += 1;
        reportIdByExternal.set(report.externalId, inserted[0].id);
      } else {
        const [existing] = await sql<{ id: number }>(
          "select id from source_reports where external_id = $1",
          [report.externalId],
        );
        if (existing) reportIdByExternal.set(report.externalId, existing.id);
      }
    }

    for (const [fingerprint, incomingGroup] of grouped.entries()) {
      const incomingIds = incomingGroup
        .map((r) => reportIdByExternal.get(r.externalId))
        .filter((id): id is number => typeof id === "number");
      if (!incomingIds.length) continue;

      const moveType = incomingGroup[0].moveType;
      const kind: "roster_status" | "arrival" = moveTypeToStage(moveType) ? "arrival" : "roster_status";
      const playerId = incomingGroup.find((r) => r.playerId)?.playerId ?? null;
      const proposedStatus = kind === "roster_status" ? moveTypeToStatus(moveType) : null;

      let candidateId: number | null = null;
      let candidateState: CandidateView["state"] = "pending";
      let isNewCandidate = false;

      const active = await sql<{ id: number; state: CandidateView["state"] }>(
        `select id, state from portal_candidates
         where fingerprint = $1 and state in ('pending', 'auto_published')
         order by id desc
         limit 1`,
        [fingerprint],
      );

      if (active.length) {
        candidateId = active[0].id;
        candidateState = active[0].state;
      } else {
        // Avoid recreating a candidate if every report in this batch already belongs to a closed candidate.
        const alreadyLinked = await sql<{ report_id: number }>(
          `select distinct cr.report_id
           from candidate_reports cr
           join portal_candidates pc on pc.id = cr.candidate_id
           where pc.fingerprint = $1 and cr.report_id = any($2::int[])`,
          [fingerprint, incomingIds],
        );
        const linkedSet = new Set(alreadyLinked.map((r) => r.report_id));
        if (incomingIds.every((id) => linkedSet.has(id))) continue;

        const [created] = await sql<{ id: number }>(
          `insert into portal_candidates
             (fingerprint, kind, player_id, proposed_status, certainty, state, decision_reason)
           values ($1, $2, $3, $4, 'reported', 'pending', 'Evaluating reports')
           returning id`,
          [fingerprint, kind, playerId, proposedStatus],
        );
        candidateId = created.id;
        candidateState = "pending";
        isNewCandidate = true;
      }

      for (const reportId of incomingIds) {
        await sql(
          "insert into candidate_reports (candidate_id, report_id) values ($1, $2) on conflict do nothing",
          [candidateId, reportId],
        );
      }

      const linkedRows = await sql<StoredReportRow>(
        `select sr.*
         from source_reports sr
         join candidate_reports cr on cr.report_id = sr.id
         where cr.candidate_id = $1
         order by sr.posted_at asc, sr.id asc`,
        [candidateId],
      );
      const linkedReports = linkedRows.map(rowToReport);
      const newestMs = Math.max(...linkedReports.map((r) => Date.parse(r.postedAt)));
      const windowStartIso = new Date(newestMs - QUORUM_WINDOW_MS).toISOString();
      const windowEndIso = new Date(newestMs + QUORUM_WINDOW_MS).toISOString();
      const normName = normalizeName(linkedReports[0]?.rawPlayerName ?? "");

      // Exclude reports linked only to reverted or non-conflict dismissed candidates so undone mistakes never poison 48h conflict checks.
      const recentRows = playerId
        ? await sql<StoredReportRow>(
            `select sr.* from source_reports sr
             where sr.player_id = $1 and sr.posted_at >= $2 and sr.posted_at <= $3
               and (not exists (select 1 from candidate_reports cr where cr.report_id = sr.id)
                    or exists (
                      select 1 from candidate_reports cr
                      join portal_candidates pc on pc.id = cr.candidate_id
                      where cr.report_id = sr.id
                        and pc.state <> 'reverted'
                        and (pc.state <> 'dismissed' or sr.move_type = 'conflict')
                    ))`,
            [playerId, windowStartIso, windowEndIso],
          )
        : await sql<StoredReportRow>(
            `select sr.* from source_reports sr
             where sr.posted_at >= $1 and sr.posted_at <= $2
               and (not exists (select 1 from candidate_reports cr where cr.report_id = sr.id)
                    or exists (
                      select 1 from candidate_reports cr
                      join portal_candidates pc on pc.id = cr.candidate_id
                      where cr.report_id = sr.id
                        and pc.state <> 'reverted'
                        and (pc.state <> 'dismissed' or sr.move_type = 'conflict')
                    ))`,
            [windowStartIso, windowEndIso],
          );
      const conflictingReportsInWindow = recentRows
        .map(rowToReport)
        .filter((other) => {
          const samePlayer = playerId ? other.playerId === playerId : normalizeName(other.rawPlayerName) === normName;
          return samePlayer && isOpposingMove(moveType, other.moveType);
        });

      const tracker = await getTracker();
      const arrivalCandidate = kind === "arrival" ? buildArrivalCandidatePayload(linkedReports, moveType) : null;
      const evaluation = evaluateQuorum({
        kind,
        moveType,
        playerId,
        proposedStatus,
        arrivalCandidate,
        reports: linkedReports,
        conflictingReportsInWindow,
        currentStatus: playerId ? tracker.statuses[playerId] : undefined,
        currentMeta: playerId ? tracker.statusMeta[playerId] ?? null : null,
        existingArrivals: tracker.arrivals,
        existingArrivalMeta: tracker.arrivalMeta,
      });

      let didAutoPublish = false;
      const label = candidateLabel(kind, playerId, moveType, linkedReports);
      const parsedArrivalCandidate = arrivalCandidate ? parseArrival(arrivalCandidate) : null;
      const existingArrivalMatch = parsedArrivalCandidate
        ? tracker.arrivals.find(
            (row: Arrival) =>
              normalizeName(row.name) === normalizeName(parsedArrivalCandidate.name) &&
              normalizeName(row.school) === normalizeName(parsedArrivalCandidate.school),
          )
        : undefined;

      const upgradeRoster =
        candidateState === "auto_published" &&
        kind === "roster_status" &&
        moveType !== "portal_intent" &&
        Boolean(playerId && proposedStatus) &&
        tracker.statuses[playerId!] === proposedStatus &&
        tracker.statusMeta[playerId!]?.certainty === "reported" &&
        evaluation.decision === "auto_publish" &&
        evaluation.certainty === "confirmed" &&
        options.autoPublishEnabled;
      const upgradeArrival =
        candidateState === "auto_published" &&
        kind === "arrival" &&
        Boolean(existingArrivalMatch && parsedArrivalCandidate) &&
        existingArrivalMatch!.stage === parsedArrivalCandidate!.stage &&
        tracker.arrivalMeta[existingArrivalMatch!.id]?.certainty === "reported" &&
        evaluation.decision === "auto_publish" &&
        evaluation.certainty === "confirmed" &&
        options.autoPublishEnabled;
      const upgrade = upgradeRoster || upgradeArrival;
      if (moveType === "conflict") {
        const hasLiveRecord =
          Boolean(playerId && tracker.statuses[playerId] && tracker.statuses[playerId] !== "waiting") ||
          tracker.arrivals.some((row: Arrival) => normalizeName(row.name) === normName);
        const monitored = linkedReports.some((r) => ACCOUNT_BY_HANDLE.has(r.handle));
        const reason =
          hasLiveRecord && monitored
            ? "Disputing report received for live record — verify or undo manually."
            : "Conflicting report. Check the current status manually.";
        await sql(
          `update portal_candidates
           set state = 'pending', certainty = 'reported', decision_reason = $2, updated_at = now()
           where id = $1`,
          [candidateId, reason],
        );
        candidatesUpdated += 1;
        queued += 1;
        if (hasLiveRecord && monitored) {
          await sendPortalWebhook(webhookCfg, {
            event: "high_priority_change",
            priority: "high",
            candidateId,
            label,
            playerId,
            moveType,
            certainty: "reported",
            reason,
            outlets: evaluation.outlets,
            urls: linkedReports.map((r) => r.url),
            actions: ["undo", "dismiss"],
          });
        } else if (isNewCandidate) {
          await sendPortalWebhook(webhookCfg, {
            event: "review_queued",
            priority: "normal",
            candidateId,
            label,
            playerId,
            moveType,
            certainty: "reported",
            reason,
            outlets: evaluation.outlets,
            urls: linkedReports.map((r) => r.url),
            actions: ["approve", "dismiss"],
          });
        }
        decisions.push({
          fingerprint,
          kind,
          moveType,
          playerId,
          label,
          decision: "queue_review",
          reason,
          outlets: evaluation.outlets,
          autoPublished: false,
          urls: linkedReports.map((r) => r.url),
          highPriority: hasLiveRecord && monitored,
        });
        continue;
      }
      if (candidateState === "auto_published" && !upgrade) {
        // Keep a reported record's certainty until a confirmed upgrade actually publishes.
        await sql(
          `update portal_candidates
           set certainty = coalesce($2, certainty), arrival_payload = $3::jsonb, updated_at = now()
           where id = $1`,
          [candidateId, moveType === "portal_intent" ? evaluation.certainty : null,
            arrivalCandidate ? JSON.stringify(arrivalCandidate) : null],
        );
      } else if (evaluation.decision === "ignore") {
        await sql(
          `update portal_candidates
           set state = 'dismissed', certainty = $2, arrival_payload = $3::jsonb,
               decision_reason = $4, updated_at = now()
           where id = $1`,
          [candidateId, evaluation.certainty, arrivalCandidate ? JSON.stringify(arrivalCandidate) : null, evaluation.reason],
        );
      } else if (evaluation.decision === "auto_publish" && options.autoPublishEnabled) {
        const primary = pickPrimaryReport(evaluation.independentReports.length ? evaluation.independentReports : linkedReports);
        const citations: SourceCitation[] = evaluation.citations.length
          ? evaluation.citations
          : linkedReports.map(toCitation);
        const primaryCitation = toCitation(primary);
        let publishedRevision: number | null = null;
        const publish = (action: "status" | "arrivals", body: Record<string, unknown>) => transaction(async query => {
          const { revision } = await commitInTransaction(query, "Grok Bot (auto)", action, body, tracker.revision);
          const changed = await query(
            `update portal_candidates
             set state = 'auto_published', certainty = $2, arrival_payload = $3::jsonb,
                 decision_reason = $4, published_revision = $5, updated_at = now()
             where id = $1 and state = $6 returning id`,
            [candidateId, evaluation.certainty, arrivalCandidate ? JSON.stringify(arrivalCandidate) : null,
              evaluation.reason, revision, candidateState],
          );
          if (!changed.length) throw new Error("The review item has already changed.");
          return revision;
        });

        if (kind === "roster_status" && playerId && proposedStatus) {
          publishedRevision = await publish("status", {
            playerId,
            status: proposedStatus,
            source: primary.url,
            sourceTier: primary.tier,
            sourceLabel: primaryCitation.label,
            certainty: evaluation.certainty,
            verifiedBy: "auto",
            reportedAt: primary.postedAt,
            citations,
          });
        } else if (kind === "arrival" && arrivalCandidate) {
          const parsedArrival = parseArrival(arrivalCandidate);
          if (!parsedArrival) {
            throw new Error(`Invalid arrival payload for auto-publish: ${fingerprint}`);
          }
          const existingArrival = tracker.arrivals.find(
            (row: Arrival) =>
              normalizeName(row.name) === normalizeName(parsedArrival.name) &&
              normalizeName(row.school) === normalizeName(parsedArrival.school),
          );
          publishedRevision = await publish("arrivals", {
            action: existingArrival ? "edit" : "add",
            ...(existingArrival ? { id: existingArrival.id, revision: existingArrival.revision } : {}),
            ...parsedArrival,
            certainty: evaluation.certainty,
            verifiedBy: "auto",
            citations,
          });
        }

        if (publishedRevision !== null) {
          didAutoPublish = true;
          autoPublished += 1;
          candidatesUpdated += 1;
          await sendPortalWebhook(webhookCfg, {
            event: evaluation.highPriority ? "high_priority_change" : "auto_published",
            priority: evaluation.highPriority ? "high" : "normal",
            revision: publishedRevision,
            candidateId,
            label,
            playerId,
            moveType,
            certainty: evaluation.certainty,
            reason: evaluation.reason,
            outlets: evaluation.outlets,
            urls: citations.map((c) => c.url),
            actions: ["undo"],
          });
        }
      } else {
        const queuedReason =
          evaluation.decision === "auto_publish" && !options.autoPublishEnabled
            ? `${evaluation.reason} (auto-publish disabled; queued for review)`
            : evaluation.reason;
        await sql(
          `update portal_candidates
           set state = 'pending', certainty = $2, arrival_payload = $3::jsonb,
               decision_reason = $4, updated_at = now()
           where id = $1`,
          [candidateId, evaluation.certainty, arrivalCandidate ? JSON.stringify(arrivalCandidate) : null, queuedReason],
        );
        candidatesUpdated += 1;
        queued += 1;
        if (isNewCandidate) {
          await sendPortalWebhook(webhookCfg, {
            event: "review_queued",
            priority: "normal",
            candidateId,
            label,
            playerId,
            moveType,
            certainty: evaluation.certainty,
            reason: queuedReason,
            outlets: evaluation.outlets,
            urls: linkedReports.map((r) => r.url),
            actions: ["approve", "dismiss"],
          });
        }
      }

      decisions.push({
        fingerprint,
        kind,
        moveType,
        playerId,
        label,
        decision: evaluation.decision,
        reason:
          evaluation.decision === "auto_publish" && !options.autoPublishEnabled
            ? `${evaluation.reason} (auto-publish disabled; queued for review)`
            : evaluation.reason,
        outlets: evaluation.outlets,
        autoPublished: didAutoPublish,
        urls: linkedReports.map((r) => r.url),
        highPriority: evaluation.highPriority,
      });
    }

    await sql(
      `update ingestion_runs
       set finished_at = now(), reports_found = $2, candidates_updated = $3, auto_published = $4
       where id = $1`,
      [runId, reports.length, candidatesUpdated, autoPublished],
    );

    return {
      runId,
      dryRun: false,
      autoPublishEnabled: options.autoPublishEnabled,
      reportsReceived: reports.length,
      newReports,
      candidatesUpdated,
      autoPublished,
      queued,
      decisions,
    };
  } catch (error) {
    await sql(
      "update ingestion_runs set finished_at = now(), error = $2 where id = $1",
      [runId, error instanceof Error ? error.message.slice(0, 500) : "Ingestion failed"],
    ).catch(() => undefined);
    throw error;
  }
}

export async function listCandidates(query: Query = sql): Promise<CandidateView[]> {
  const rows = await query<{
    id: number;
    fingerprint: string;
    kind: "roster_status" | "arrival";
    player_id: string | null;
    proposed_status: Status | null;
    certainty: Certainty;
    arrival_payload: Record<string, unknown> | null;
    state: CandidateView["state"];
    decision_reason: string;
    published_revision: number | null;
    first_seen_at: Date | string;
    updated_at: Date | string;
    reviewed_by: string | null;
    reviewed_at: Date | string | null;
  }>(
    `select id, fingerprint, kind, player_id, proposed_status, certainty, arrival_payload,
            state, decision_reason, published_revision, first_seen_at, updated_at, reviewed_by, reviewed_at
     from portal_candidates pc
     where state in ('pending', 'auto_published')
       and (state <> 'auto_published' or fingerprint not like 'roster:%:portal_intent' or exists (
         select 1 from candidate_reports cr join source_reports sr on sr.id = cr.report_id
         join tracker_meta tm on tm.id = 1
         left join player_status ps on ps.player_id = pc.player_id
         where cr.candidate_id = pc.id and (sr.url = tm.portal_plans ->> pc.player_id
           or (ps.status='portal' and ps.verified_by='auto' and ps.certainty='reported' and ps.source=sr.url))
       ))
     order by case when state = 'pending' then 0 else 1 end, updated_at desc, id desc`,
  );
  if (!rows.length) return [];

  const candidateIds = rows.map((row) => row.id);
  const reportRows = await query<StoredReportRow & { candidate_id: number }>(
    `select cr.candidate_id, sr.*
     from candidate_reports cr
     join source_reports sr on sr.id = cr.report_id
     where cr.candidate_id = any($1::int[])
     order by sr.posted_at asc, sr.id asc`,
    [candidateIds],
  );
  const reportsByCandidate = new Map<number, CandidateReportView[]>();
  for (const row of reportRows) {
    const account = ACCOUNT_BY_HANDLE.get(row.handle.toLowerCase());
    const list = reportsByCandidate.get(row.candidate_id) ?? [];
    list.push({
      id: row.id,
      externalId: row.external_id,
      url: row.url,
      handle: row.handle,
      outlet: row.outlet,
      outletLabel: account?.outletLabel ?? row.outlet,
      tier: row.tier,
      postedAt: new Date(row.posted_at).toISOString(),
      verbatimText: row.verbatim_text,
      isCitationEcho: row.is_citation_echo,
      citedHandle: row.cited_handle,
      moveType: row.move_type,
      certainty: row.certainty,
      rawPlayerName: row.raw_player_name,
      previousSchool: row.previous_school,
      position: row.position,
      reasoning: row.reasoning,
    });
    reportsByCandidate.set(row.candidate_id, list);
  }

  return rows.map((row) => ({
    id: row.id,
    fingerprint: row.fingerprint,
    kind: row.kind,
    playerId: row.player_id,
    playerName: row.player_id ? SQUAD_BY_ID.get(row.player_id)?.name ?? null : null,
    proposedStatus: row.proposed_status,
    certainty: row.certainty,
    arrivalPayload: row.arrival_payload,
    state: row.state,
    decisionReason: row.decision_reason,
    publishedRevision: row.published_revision,
    firstSeenAt: new Date(row.first_seen_at).toISOString(),
    updatedAt: new Date(row.updated_at).toISOString(),
    reviewedBy: row.reviewed_by,
    reviewedAt: row.reviewed_at ? new Date(row.reviewed_at).toISOString() : null,
    reports: reportsByCandidate.get(row.id) ?? [],
  }));
}

export async function listIngestionRuns(query: Query = sql, limit = 10): Promise<IngestionRunView[]> {
  const rows = await query<{
    id: number;
    bucket: string;
    from_date: string;
    dry_run: boolean;
    started_at: Date | string;
    finished_at: Date | string | null;
    reports_found: number;
    candidates_updated: number;
    auto_published: number;
    error: string | null;
  }>(
    `select id, bucket, to_char(from_date, 'YYYY-MM-DD') as from_date, dry_run,
            started_at, finished_at, reports_found, candidates_updated, auto_published, error
     from ingestion_runs
     order by started_at desc, id desc
     limit $1`,
    [limit],
  );
  return rows.map((row) => ({
    id: row.id,
    bucket: row.bucket,
    fromDate: row.from_date,
    dryRun: row.dry_run,
    startedAt: new Date(row.started_at).toISOString(),
    finishedAt: row.finished_at ? new Date(row.finished_at).toISOString() : null,
    reportsFound: row.reports_found,
    candidatesUpdated: row.candidates_updated,
    autoPublished: row.auto_published,
    error: row.error,
  }));
}

export async function findLiveArrivalIdForCandidate(
  query: Query,
  arrivalPayload: Record<string, unknown> | null,
): Promise<number | null> {
  if (!arrivalPayload) return null;
  const parsed = parseArrival(arrivalPayload);
  if (!parsed) return null;
  const rows = await query<{ id: number; name: string; school: string }>(
    "select id, name, school from portal_arrivals where season = $1",
    [SEASON],
  );
  const match = rows.find(
    (row) =>
      normalizeName(row.name) === normalizeName(parsed.name) &&
      normalizeName(row.school) === normalizeName(parsed.school),
  );
  return match?.id ?? null;
}

export function buildCitationsFromCandidate(candidate: CandidateView): SourceCitation[] {
  return candidate.reports.map((report) => ({
    url: report.url,
    label: report.tier === "official" ? `@${report.handle}` : `@${report.handle} (${report.outletLabel})`,
    handle: report.handle,
    outlet: report.outlet,
    tier: report.tier,
    postedAt: report.postedAt,
    excerpt: report.verbatimText.slice(0, 400),
  }));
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

function isIsoDate(value: unknown): value is string {
  return (
    typeof value === "string" &&
    /^\d{4}-\d{2}-\d{2}$/.test(value) &&
    Number.isFinite(Date.parse(value)) &&
    new Date(value).toISOString().slice(0, 10) === value
  );
}

export async function botPublish(body: Record<string, unknown>, editor: Editor) {
  if (!isBotEditor(editor)) {
    throw new Problem("Only the owner or PortalBot can publish directly.", 403);
  }
  const rawSource = typeof body.source === "string" ? body.source : typeof body.url === "string" ? body.url : "";
  const validUrl = validateHttpsUrl(rawSource);
  if (!validUrl) throw new Problem("Provide a valid HTTPS source URL.", 400);
  const parsedX = parseXStatusUrl(validUrl);
  const source = parsedX?.normalizedUrl ?? validUrl;
  if (body.certainty !== undefined && !isCertainty(body.certainty)) {
    throw new Problem("Invalid certainty. Use 'confirmed' or 'reported'.", 400);
  }
  // Default omitted certainty to "reported" so rumors aren't accidentally locked as confirmed.
  const certainty: Certainty = body.certainty ?? "reported";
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

  const citations: SourceCitation[] = [{
    url: source,
    label: sourceLabel,
    ...(inferred.handle ? { handle: inferred.handle } : {}),
    ...(inferred.outlet ? { outlet: inferred.outlet } : {}),
    tier: inferred.tier,
    postedAt: reportedAt,
  }];

  const recordDedupeReport = async (
    query: Query,
    candidateId: number,
    moveType: MoveType,
    playerId: string | null,
    rawPlayerName: string,
    previousSchool: string | null,
    position: NormalizedReport["position"],
    description: string,
  ) => {
    if (!parsedX) return;
    const externalId = `x:${parsedX.tweetId}`;
    const inserted = await query<{ id: number }>(
      `insert into source_reports
         (external_id, url, handle, outlet, tier, posted_at, verbatim_text, is_citation_echo, cited_handle,
          move_type, certainty, player_id, raw_player_name, previous_school, position, reasoning, raw_json)
       values ($1,$2,$3,$4,$5,$6,$7,false,null,$8,$9,$10,$11,$12,$13,$14,'{}'::jsonb)
       on conflict (external_id) do nothing
       returning id`,
      [
        externalId,
        source,
        parsedX.handle,
        inferred.outlet ?? `unmonitored:${parsedX.handle}`,
        inferred.tier,
        reportedAt,
        description,
        moveType,
        certainty,
        playerId,
        rawPlayerName,
        previousSchool,
        position,
        `Direct publish by ${editor.name}`,
      ],
    );
    const reportId =
      inserted[0]?.id ??
      (await query<{ id: number }>("select id from source_reports where external_id = $1", [externalId]))[0]?.id;
    if (reportId) {
      await query(
        "insert into candidate_reports (candidate_id, report_id) values ($1, $2) on conflict do nothing",
        [candidateId, reportId],
      );
    }
  };

  if (isArrival) {
    const rawName = typeof body.name === "string" ? body.name : typeof body.playerName === "string" ? body.playerName : "";
    const announced = isIsoDate(body.announced) ? body.announced : pacificToday(nowDate);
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
      throw new Problem(
        missing.length
          ? `Missing required transfer fields: ${missing.join(", ")}.`
          : "Check transfer player name, previous school, position, stage, date, and source URL.",
        400,
      );
    }

    const result = await transaction(async (query) => {
      const current = (await snapshot(query, true)).payload;
      const old = current.arrivals.find(
        (row) =>
          normalizeName(row.name) === normalizeName(parsedArrival.name) &&
          normalizeName(row.school) === normalizeName(parsedArrival.school),
      );
      const oldMeta = old ? current.arrivalMeta[old.id] : undefined;
      if (
        old &&
        old.stage === parsedArrival.stage &&
        old.position === parsedArrival.position &&
        oldMeta?.certainty === certainty &&
        (parseXStatusUrl(old.source)?.normalizedUrl ?? old.source) === source
      ) {
        return {
          ok: true,
          alreadyCurrent: true,
          kind: "arrival" as const,
          revision: current.revision,
          arrivalId: old.id,
          certainty,
          source,
          summary: current.summary,
        };
      }
      const committed = await commitInTransaction(
        query,
        editor.name,
        "arrivals",
        {
          action: old ? "edit" : "add",
          ...(old ? { id: old.id, revision: old.revision } : {}),
          ...parsedArrival,
          certainty,
          verifiedBy: "editor",
          citations,
        },
        current.revision,
      );
      const moveType = stageToMoveType(parsedArrival.stage);
      const standardFingerprint = buildFingerprint({
        moveType,
        playerId: null,
        rawPlayerName: parsedArrival.name,
        previousSchool: parsedArrival.school,
      });
      // Auto-dismiss stale pending candidates for the same transfer at equal or earlier stage.
      const pendingArrivals = await query<{ id: number; arrival_payload: Record<string, unknown> | null }>(
        "select id, arrival_payload from portal_candidates where state = 'pending' and kind = 'arrival'",
      );
      for (const pRow of pendingArrivals) {
        const parsedPending = pRow.arrival_payload ? parseArrival(pRow.arrival_payload) : null;
        if (
          parsedPending &&
          normalizeName(parsedPending.name) === normalizeName(parsedArrival.name) &&
          normalizeName(parsedPending.school) === normalizeName(parsedArrival.school) &&
          STAGE_RANK[parsedPending.stage] <= STAGE_RANK[parsedArrival.stage]
        ) {
          await query(
            "update portal_candidates set state = 'dismissed', reviewed_by = $2, reviewed_at = now(), updated_at = now() where id = $1",
            [pRow.id, editor.name],
          );
        }
      }
      const [cand] = await query<{ id: number }>(
        `insert into portal_candidates
           (fingerprint, kind, player_id, proposed_status, certainty, arrival_payload, state,
            decision_reason, published_revision, reviewed_by, reviewed_at)
         values ($1, 'arrival', null, null, $2, $3::jsonb, 'approved', $4, $5, $6, now())
         returning id`,
        [
          certainty === "reported" && standardFingerprint
            ? standardFingerprint
            : `arrival:direct:${committed.arrivalId ?? committed.revision}:${committed.revision}`,
          certainty,
          JSON.stringify(parsedArrival),
          `Direct publish by ${editor.name}`,
          committed.revision,
          editor.name,
        ],
      );
      if (cand) {
        await recordDedupeReport(
          query,
          cand.id,
          moveType,
          null,
          parsedArrival.name,
          parsedArrival.school,
          parsedArrival.position,
          committed.description,
        );
      }
      return {
        ok: true,
        alreadyCurrent: false,
        kind: "arrival" as const,
        revision: committed.revision,
        undoId: committed.revision,
        description: committed.description,
        arrivalId: committed.arrivalId,
        certainty,
        source,
        summary: committed.payload.summary,
        candidateId: cand?.id ?? null,
      };
    });

    if (!result.alreadyCurrent && body.notify === true) {
      await sendPortalWebhook(
        {
          url: process.env.ALERT_WEBHOOK_URL,
          secret: process.env.ALERT_WEBHOOK_SECRET,
          headerName: process.env.ALERT_WEBHOOK_HEADER,
        },
        {
          event: "bot_published",
          priority: "normal",
          revision: result.revision,
          candidateId: result.candidateId,
          label: result.description ?? parsedArrival.name,
          moveType: stageToMoveType(parsedArrival.stage),
          certainty,
          reason: `Published directly by ${editor.name}`,
          urls: [source],
          actions: ["undo"],
        },
      );
    }
    return result;
  }

  const rawPlayerId = typeof body.playerId === "string" ? body.playerId.trim() : "";
  const rawPlayerName = typeof body.playerName === "string" ? body.playerName.trim() : "";
  const playerId = SQUAD_BY_ID.has(rawPlayerId) ? rawPlayerId : matchRosterPlayer(rawPlayerName || rawPlayerId);
  if (!playerId || !SQUAD_BY_ID.has(playerId)) {
    throw new Problem(`Could not match UW roster player${rawPlayerName || rawPlayerId ? `: ${rawPlayerName || rawPlayerId}` : "."}`, 400);
  }
  if (!isStatus(body.status)) {
    throw new Problem("Invalid status. Use back, waiting, graduating, draft, or portal.", 400);
  }
  const targetStatus = body.status;
  const player = SQUAD_BY_ID.get(playerId)!;

  const result = await transaction(async (query) => {
    const current = (await snapshot(query, true)).payload;
    const existingSource = current.sources[playerId];
    const existingMeta = current.statusMeta[playerId];
    if (
      current.statuses[playerId] === targetStatus &&
      existingMeta?.certainty === certainty &&
      existingSource &&
      (parseXStatusUrl(existingSource)?.normalizedUrl ?? existingSource) === source
    ) {
      return {
        ok: true,
        alreadyCurrent: true,
        kind: "roster_status" as const,
        revision: current.revision,
        playerId,
        status: targetStatus,
        certainty,
        source,
        summary: current.summary,
      };
    }

    const committed = await commitInTransaction(
      query,
      editor.name,
      "status",
      {
        playerId,
        status: targetStatus,
        source,
        sourceTier: inferred.tier,
        sourceLabel,
        certainty,
        verifiedBy: "editor",
        reportedAt,
        citations,
      },
      current.revision,
    );
    const moveType = statusToMoveType(targetStatus);
    const standardFingerprint = buildFingerprint({
      moveType,
      playerId,
      rawPlayerName: player.name,
      previousSchool: null,
    });
    // Auto-dismiss stale pending candidates for the same player and target status.
    await query(
      `update portal_candidates
       set state = 'dismissed', reviewed_by = $3, reviewed_at = now(), updated_at = now()
       where state = 'pending' and kind = 'roster_status' and player_id = $1 and proposed_status = $2`,
      [playerId, targetStatus, editor.name],
    );
    const [cand] = await query<{ id: number }>(
      `insert into portal_candidates
         (fingerprint, kind, player_id, proposed_status, certainty, state,
          decision_reason, published_revision, reviewed_by, reviewed_at)
       values ($1, 'roster_status', $2, $3, $4, 'approved', $5, $6, $7, now())
       returning id`,
      [
        certainty === "reported" && standardFingerprint
          ? standardFingerprint
          : `roster:direct:${playerId}:${committed.revision}`,
        playerId,
        targetStatus,
        certainty,
        `Direct publish by ${editor.name}`,
        committed.revision,
        editor.name,
      ],
    );
    if (cand) {
      await recordDedupeReport(
        query,
        cand.id,
        moveType,
        playerId,
        player.name,
        null,
        null,
        committed.description,
      );
    }
    return {
      ok: true,
      alreadyCurrent: false,
      kind: "roster_status" as const,
      revision: committed.revision,
      undoId: committed.revision,
      description: committed.description,
      playerId,
      status: targetStatus,
      certainty,
      source,
      summary: committed.payload.summary,
      candidateId: cand?.id ?? null,
    };
  });

  if (!result.alreadyCurrent && body.notify === true) {
    await sendPortalWebhook(
      {
        url: process.env.ALERT_WEBHOOK_URL,
        secret: process.env.ALERT_WEBHOOK_SECRET,
        headerName: process.env.ALERT_WEBHOOK_HEADER,
      },
      {
        event: "bot_published",
        priority: "normal",
        revision: result.revision,
        candidateId: result.candidateId,
        label: result.description ?? player.name,
        playerId,
        moveType: statusToMoveType(targetStatus),
        certainty,
        reason: `Published directly by ${editor.name}`,
        urls: [source],
        actions: ["undo"],
      },
    );
  }
  return result;
}

export async function botUndo(body: Record<string, unknown>, editor: Editor) {
  const result = await transaction(async (query) => {
    type UndoRow = {
      id: number;
      kind: "roster_status" | "arrival";
      player_id: string | null;
      arrival_payload: Record<string, unknown> | null;
      state: CandidateView["state"];
      certainty: Certainty;
      published_revision: number;
      reviewed_by: string | null;
      decision_reason: string;
    };
    const canUndoRow = (row: UndoRow) =>
      editor.owner ||
      (editor.name === "PortalBot" && row.state === "auto_published") ||
      row.reviewed_by === editor.name ||
      row.decision_reason === `Direct publish by ${editor.name}`;

    let row: UndoRow | undefined;
    if (Number.isSafeInteger(body.revision)) {
      const [found] = await query<UndoRow>(
        `select id, kind, player_id, arrival_payload, state, certainty, published_revision, reviewed_by, decision_reason
         from portal_candidates
         where published_revision = $1 and state in ('auto_published', 'approved')
         order by id desc limit 1`,
        [body.revision],
      );
      if (!found) throw new Problem(`No undoable revision #${body.revision} found.`, 404);
      if (!canUndoRow(found)) throw new Problem("You do not have permission to undo this revision.", 403);
      row = found;
    } else if (Number.isSafeInteger(body.candidateId)) {
      const [found] = await query<UndoRow>(
        `select id, kind, player_id, arrival_payload, state, certainty, published_revision, reviewed_by, decision_reason
         from portal_candidates
         where id = $1 and state in ('auto_published', 'approved')`,
        [body.candidateId],
      );
      if (!found || !found.published_revision) {
        throw new Problem("No undoable item found for that candidateId.", 404);
      }
      if (!canUndoRow(found)) throw new Problem("You do not have permission to undo this item.", 403);
      row = found;
    } else {
      const rows = await query<UndoRow>(
        `select id, kind, player_id, arrival_payload, state, certainty, published_revision, reviewed_by, decision_reason
         from portal_candidates
         where published_revision is not null and state in ('auto_published', 'approved')
         order by published_revision desc, id desc limit 20`,
      );
      row = rows.find(canUndoRow);
      if (!row) throw new Problem("No recent undoable revision found.", 404);
    }

    const current = await snapshot(query, true);
    let arrivalId: number | undefined;
    if (row.kind === "arrival") {
      arrivalId = (await findLiveArrivalIdForCandidate(query, row.arrival_payload)) ?? undefined;
      if (arrivalId === undefined) throw new Problem("Live transfer record not found.", 409);
    }
    // D1-parity stale-edit guard: refuse undo if this exact record was changed after published_revision.
    if (row.published_revision < current.payload.revision) {
      const [afterChange] = await query<{
        previous: {
          rows?: Record<string, unknown>[];
          arrivals?: { id: number; revision: number }[];
          arrivalMeta?: { id: number; certainty: string | null; verified_by: string | null }[];
        };
      }>("select previous from tracker_changes where revision = $1", [row.published_revision + 1]);
      if (!afterChange) {
        throw new Problem("Could not verify whether this record changed since publish.", 409);
      }
      if (row.kind === "roster_status" && row.player_id) {
        const atPublish = (afterChange.previous.rows ?? []).find((r) => r.player_id === row.player_id);
        const nowRow = current.saved.rows.find((r) => r.player_id === row.player_id) as Record<string, unknown> | undefined;
        const sig = (r: Record<string, unknown> | undefined) =>
          r ? JSON.stringify([r.status, r.source, r.certainty, r.verified_by, r.sources]) : null;
        if (sig(atPublish) !== sig(nowRow)) {
          throw new Problem("This record has since changed. Refresh the queue.", 409);
        }
      } else if (row.kind === "arrival" && arrivalId !== undefined) {
        const atPublish = (afterChange.previous.arrivals ?? []).find((a) => a.id === arrivalId);
        const atPublishMeta = (afterChange.previous.arrivalMeta ?? []).find((m) => m.id === arrivalId);
        const nowArrival = current.saved.arrivals.find((a) => a.id === arrivalId);
        const nowMeta = (current.saved.arrivalMeta ?? []).find((m) => m.id === arrivalId);
        if (
          atPublish?.revision !== nowArrival?.revision ||
          atPublishMeta?.certainty !== nowMeta?.certainty ||
          atPublishMeta?.verified_by !== nowMeta?.verified_by
        ) {
          throw new Problem("This record has since changed. Refresh the queue.", 409);
        }
      }
    }
    const { description } = await restoreSnapshot(
      query,
      row.published_revision,
      row.kind === "roster_status" ? row.player_id ?? undefined : undefined,
      row.kind === "arrival" ? arrivalId : undefined,
    );
    const newRevision = current.payload.revision + 1;
    await query(
      `insert into tracker_changes (revision, editor, description, previous) values ($1, $2, $3, $4)`,
      [newRevision, editor.name, description, JSON.stringify(current.saved)],
    );
    await query("update tracker_meta set revision=revision+1, updated_at=clock_timestamp() where id=1");
    await query(
      `update portal_candidates
       set state = 'reverted', reviewed_by = $2, reviewed_at = now(), updated_at = now()
       where id = $1`,
      [row.id, editor.name],
    );
    const next = await snapshot(query, true);
    return {
      ok: true,
      undoneRevision: row.published_revision,
      newRevision,
      description,
      summary: next.payload.summary,
      candidateId: row.id,
      playerId: row.player_id,
      certainty: row.certainty,
    };
  });

  if (body.notify === true) {
    await sendPortalWebhook(
      {
        url: process.env.ALERT_WEBHOOK_URL,
        secret: process.env.ALERT_WEBHOOK_SECRET,
        headerName: process.env.ALERT_WEBHOOK_HEADER,
      },
      {
        event: "bot_undone",
        priority: "normal",
        revision: result.newRevision,
        candidateId: result.candidateId,
        label: result.description,
        playerId: result.playerId,
        certainty: result.certainty,
        reason: `Undone by ${editor.name}`,
      },
    );
  }
  return {
    ok: true,
    undoneRevision: result.undoneRevision,
    newRevision: result.newRevision,
    description: result.description,
    summary: result.summary,
  };
}

export { transaction, authenticate };
