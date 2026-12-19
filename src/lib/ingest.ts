import { sql, transaction, type Query } from "./db";
import { parseArrival, SEASON, type Arrival } from "./portal";
import {
  buildFingerprint,
  evaluateQuorum,
  moveTypeToStage,
  moveTypeToStatus,
  normalizeName,
  QUORUM_WINDOW_MS,
  toCitation,
  type MoveType,
  type NormalizedReport,
  type QuorumResult,
} from "./quorum";
import { ACCOUNT_BY_HANDLE, type Certainty, type SourceCitation, type SourceTier } from "./sources";
import { SQUAD_BY_ID } from "./squad";
import { getTracker, publishSystemChange } from "./store";
import type { Status } from "./types";

export type IngestOptions = {
  dryRun: boolean;
  autoPublishEnabled: boolean;
  bucket?: string;
  fromDate?: string;
  notifyWebhookUrl?: string;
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
};

function rowToReport(row: StoredReportRow): NormalizedReport {
  return {
    externalId: row.external_id,
    url: row.url,
    handle: row.handle,
    outlet: row.outlet,
    tier: row.tier,
    postedAt: new Date(row.posted_at).toISOString(),
    verbatimText: row.verbatim_text,
    isCitationEcho: row.is_citation_echo,
    citedHandle: row.cited_handle,
    moveType: row.move_type,
    certainty: row.certainty,
    playerId: row.player_id,
    rawPlayerName: row.raw_player_name,
    previousSchool: row.previous_school,
    position: row.position,
    reasoning: row.reasoning,
    rawJson: row.raw_json ?? {},
  };
}

function isOpposingMove(targetMove: MoveType, otherMove: MoveType): boolean {
  if (otherMove === "conflict" || otherMove === "portal_withdraw") {
    return targetMove !== "portal_withdraw";
  }
  const returnMoves = new Set<MoveType>(["back"]);
  const leaveMoves = new Set<MoveType>(["portal_intent", "portal_entry", "draft", "graduating"]);
  if (returnMoves.has(targetMove) && leaveMoves.has(otherMove)) return true;
  if (leaveMoves.has(targetMove) && returnMoves.has(otherMove)) return true;
  return false;
}

function buildArrivalCandidatePayload(reports: NormalizedReport[], moveType: MoveType): Record<string, unknown> | null {
  const stage = moveTypeToStage(moveType);
  if (!stage) return null;
  const sorted = [...reports].sort((a, b) => Date.parse(b.postedAt) - Date.parse(a.postedAt));
  const bestName = sorted.find((r) => r.rawPlayerName.trim())?.rawPlayerName ?? "";
  const bestSchool = sorted.find((r) => r.previousSchool?.trim())?.previousSchool ?? "";
  const bestPosition = sorted.find((r) => r.position)?.position ?? "";
  const primary = sorted.find((r) => r.tier === "official") ?? sorted[0];
  const announced = primary ? primary.postedAt.slice(0, 10) : new Date().toISOString().slice(0, 10);
  const raw = {
    name: bestName,
    school: bestSchool,
    position: bestPosition,
    stage,
    announced,
    source: primary?.url ?? "",
  };
  const parsed = parseArrival(raw);
  return parsed ? { ...parsed } : raw;
}

function pickPrimaryReport(reports: NormalizedReport[]): NormalizedReport {
  const rank = (report: NormalizedReport) => (report.tier === "official" ? 0 : report.tier === "beat" ? 1 : 2);
  return [...reports].sort((a, b) => {
    const diff = rank(a) - rank(b);
    return diff !== 0 ? diff : Date.parse(b.postedAt) - Date.parse(a.postedAt);
  })[0];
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

async function sendWebhookAlert(
  webhookUrl: string | undefined,
  fetchImpl: typeof fetch,
  text: string,
): Promise<void> {
  if (!webhookUrl?.trim()) return;
  try {
    await fetchImpl(webhookUrl.trim(), {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ content: text, text }),
    });
  } catch (error) {
    console.warn("ingest webhook notification failed", error);
  }
}

export async function getDefaultFromDate(query: Query = sql): Promise<string> {
  const [last] = await query<{ finished_at: Date | string | null }>(
    `select finished_at
     from ingestion_runs
     where dry_run = false and error is null and finished_at is not null
     order by finished_at desc
     limit 1`,
  );
  const baseMs = last?.finished_at ? new Date(last.finished_at).getTime() : Date.now();
  const overlapMs = baseMs - 24 * 60 * 60 * 1000;
  return new Date(overlapMs).toISOString().slice(0, 10);
}

export async function ingestReports(reports: NormalizedReport[], options: IngestOptions): Promise<IngestSummary> {
  const bucket = options.bucket ?? "uw_quorum";
  const fromDate = options.fromDate ?? new Date(Date.now() - 24 * 60 * 60 * 1000).toISOString().slice(0, 10);
  const fetchImpl = options.fetchImpl ?? fetch;
  const notifyWebhookUrl = options.notifyWebhookUrl ?? process.env.ALERT_WEBHOOK_URL;

  const grouped = new Map<string, NormalizedReport[]>();
  for (const report of reports) {
    const fingerprint = buildFingerprint(report);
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

      const recentRows = playerId
        ? await sql<StoredReportRow>(
            `select * from source_reports
             where player_id = $1 and posted_at >= $2 and posted_at <= $3`,
            [playerId, windowStartIso, windowEndIso],
          )
        : await sql<StoredReportRow>(
            `select * from source_reports
             where posted_at >= $1 and posted_at <= $2`,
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
      });

      let didAutoPublish = false;
      const label = candidateLabel(kind, playerId, moveType, linkedReports);

      if (candidateState === "auto_published") {
        // Keep auto_published state intact and refresh corroborating metadata if needed.
        await sql(
          `update portal_candidates
           set certainty = $2, arrival_payload = $3::jsonb, updated_at = now()
           where id = $1`,
          [candidateId, evaluation.certainty, arrivalCandidate ? JSON.stringify(arrivalCandidate) : null],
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
        const primaryCitation = citations[0] ?? toCitation(primary);
        let publishedRevision: number | null = null;

        if (kind === "roster_status" && playerId && proposedStatus) {
          const committed = await publishSystemChange("Grok Bot (auto)", "status", {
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
          publishedRevision = committed.revision;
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
          const committed = await publishSystemChange("Grok Bot (auto)", "arrivals", {
            action: existingArrival ? "edit" : "add",
            ...(existingArrival ? { id: existingArrival.id, revision: existingArrival.revision } : {}),
            ...parsedArrival,
            certainty: evaluation.certainty,
            verifiedBy: "auto",
            citations,
          });
          publishedRevision = committed.revision;
        }

        if (publishedRevision !== null) {
          await sql(
            `update portal_candidates
             set state = 'auto_published', certainty = $2, arrival_payload = $3::jsonb,
                 decision_reason = $4, published_revision = $5, updated_at = now()
             where id = $1`,
            [
              candidateId,
              evaluation.certainty,
              arrivalCandidate ? JSON.stringify(arrivalCandidate) : null,
              evaluation.reason,
              publishedRevision,
            ],
          );
          didAutoPublish = true;
          autoPublished += 1;
          candidatesUpdated += 1;
          await sendWebhookAlert(
            notifyWebhookUrl,
            fetchImpl,
            `[Auto-published #${publishedRevision}] ${label}\n${evaluation.reason}\n${citations.map((c) => c.url).join("\n")}`,
          );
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
          await sendWebhookAlert(
            notifyWebhookUrl,
            fetchImpl,
            `[Review queued] ${label}\n${queuedReason}\n${linkedReports.map((r) => r.url).join("\n")}`,
          );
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
     from portal_candidates
     where state in ('pending', 'auto_published')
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

export { transaction };
