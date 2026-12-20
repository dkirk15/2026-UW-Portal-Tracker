import { parseArrival, POSITIONS, SEASON, STAGES, type Arrival } from "./portal";
import {
  ACCOUNT_BY_HANDLE,
  normalizeHandle,
  OUTLET_LABELS,
  parseXStatusUrl,
  type Certainty,
  type EvidenceMeta,
  type SourceCitation,
  type SourceTier,
} from "./sources";
import { canReportPlan, SIGNEES, SQUAD, SQUAD_BY_ID } from "./squad";
import type { Status } from "./types";

export const MOVE_TYPES = [
  "back",
  "portal_intent",
  "portal_entry",
  "portal_withdraw",
  "draft",
  "graduating",
  "transfer_in_commit",
  "transfer_in_signed",
  "transfer_in_enrolled",
  "conflict",
  "ignore",
] as const;
export type MoveType = (typeof MOVE_TYPES)[number];

export type NormalizedReport = {
  externalId: string;
  url: string;
  handle: string;
  outlet: string;
  tier: SourceTier;
  postedAt: string;
  verbatimText: string;
  isCitationEcho: boolean;
  citedHandle: string | null;
  moveType: MoveType;
  certainty: Certainty;
  playerId: string | null;
  rawPlayerName: string;
  previousSchool: string | null;
  position: (typeof POSITIONS)[number] | null;
  reasoning: string;
  rawJson: Record<string, unknown>;
};

export type QuorumDecision = "auto_publish" | "queue_review" | "ignore";

export type QuorumResult = {
  decision: QuorumDecision;
  reason: string;
  outlets: string[];
  independentReports: NormalizedReport[];
  citations: SourceCitation[];
  certainty: Certainty;
};

export const QUORUM_WINDOW_MS = 48 * 60 * 60 * 1000;
export const STAGE_RANK: Record<(typeof STAGES)[number], number> = {
  Committed: 1,
  Signed: 2,
  Enrolled: 3,
};

export function isMoveType(value: unknown): value is MoveType {
  return typeof value === "string" && (MOVE_TYPES as readonly string[]).includes(value);
}

export function normalizeName(value: string): string {
  return value
    .normalize("NFKD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/['’`"]/g, "")
    .replace(/[^a-zA-Z0-9\s-]/g, " ")
    .replace(/-/g, " ")
    .toLowerCase()
    .replace(/\b(jr|sr|ii|iii|iv|v)\b/g, " ")
    .replace(/\s+/g, " ")
    .trim();
}

const EXPLICIT_ALIASES: Record<string, string> = {
  dcb: "dcb",
  "derek colman brusa": "dcb",
  "buddah al uqdah": "buddah-al-uqdah",
  "taariq al uqdah": "buddah-al-uqdah",
  "taariq buddah al uqdah": "buddah-al-uqdah",
  "kini mcmillan": "uw-17694",
  "treston mcmillan": "uw-17694",
  "treston kini mcmillan": "uw-17694",
  "rahim wright": "rahim-wright-jr",
  "xeree alexander": "xeree-alexander",
};

const ROSTER_NAME_MAP = new Map<string, string>();
for (const player of SQUAD) {
  for (const candidate of [player.name, player.chartName]) {
    if (!candidate) continue;
    const key = normalizeName(candidate);
    if (!key) continue;
    if (ROSTER_NAME_MAP.has(key) && ROSTER_NAME_MAP.get(key) !== player.id) {
      ROSTER_NAME_MAP.set(key, ""); // ambiguous name
    } else if (!ROSTER_NAME_MAP.has(key)) {
      ROSTER_NAME_MAP.set(key, player.id);
    }
  }
}
for (const [alias, id] of Object.entries(EXPLICIT_ALIASES)) {
  if (SQUAD_BY_ID.has(id)) ROSTER_NAME_MAP.set(normalizeName(alias), id);
}

const SIGNEE_NAMES = new Set(SIGNEES.map((signee) => normalizeName(signee.name)).filter(Boolean));
const SQUAD_NAMES = new Set(
  SQUAD.flatMap((player) => [player.name, player.chartName ?? ""]).map(normalizeName).filter(Boolean),
);

export function matchRosterPlayer(rawName: string): string | null {
  const key = normalizeName(rawName);
  if (!key) return null;
  const hit = ROSTER_NAME_MAP.get(key);
  return hit && SQUAD_BY_ID.has(hit) ? hit : null;
}

const NON_TRANSFER_TEXT_RE =
  /\b(class of 202\d|high school|\bprep\b|offered by|received an offer|picks up an offer|earned an offer|official visit|unofficial visit|\btop\s+\d+\b|\bfinalist\b|202[789]\s+(?:wr|qb|rb|te|ol|ot|og|dl|dt|edge|lb|cb|s|db|ath|recruit|prospect))\b/i;
const EXPLICIT_PORTAL_RE = /\b(transfer portal|portal transfer|transfer from|transfers? to|former .+ (?:transfer|commit))\b/i;

export function looksNonTransfer(report: Pick<NormalizedReport, "rawPlayerName" | "verbatimText">): boolean {
  const norm = normalizeName(report.rawPlayerName);
  if (!norm) return true;
  if (SIGNEE_NAMES.has(norm) || SQUAD_NAMES.has(norm)) return true;
  if (NON_TRANSFER_TEXT_RE.test(report.verbatimText) && !EXPLICIT_PORTAL_RE.test(report.verbatimText)) {
    return true;
  }
  return false;
}

export function moveTypeToStatus(moveType: MoveType): Status | null {
  switch (moveType) {
    case "back":
      return "back";
    case "portal_intent":
    case "portal_entry":
      return "portal";
    case "draft":
      return "draft";
    case "graduating":
      return "graduating";
    default:
      return null;
  }
}

export function moveTypeToStage(moveType: MoveType): (typeof STAGES)[number] | null {
  switch (moveType) {
    case "transfer_in_commit":
      return "Committed";
    case "transfer_in_signed":
      return "Signed";
    case "transfer_in_enrolled":
      return "Enrolled";
    default:
      return null;
  }
}

export function buildFingerprint(
  report: Pick<NormalizedReport, "moveType" | "playerId" | "rawPlayerName" | "previousSchool">,
): string | null {
  if (report.moveType === "ignore" || report.moveType === "conflict") return null;
  const stage = moveTypeToStage(report.moveType);
  if (stage) {
    const normName = normalizeName(report.rawPlayerName);
    const normSchool = normalizeName(report.previousSchool ?? "");
    if (!normName) return null;
    return `arrival:${SEASON}:${normName}:${normSchool || "unknown"}:${stage}`;
  }
  const key = report.playerId ?? (normalizeName(report.rawPlayerName) ? `unmatched:${normalizeName(report.rawPlayerName)}` : "");
  if (!key) return null;
  return `roster:${key}:${report.moveType}`;
}

export function toCitation(report: NormalizedReport): SourceCitation {
  const account = ACCOUNT_BY_HANDLE.get(report.handle.toLowerCase());
  const label = account
    ? account.tier === "official"
      ? account.displayName
      : `${account.displayName} (${account.outletLabel})`
    : `@${report.handle}`;
  return {
    url: report.url,
    label,
    handle: report.handle,
    outlet: report.outlet,
    tier: report.tier,
    postedAt: report.postedAt,
    excerpt: report.verbatimText.slice(0, 400),
  };
}

function outletDisplayName(outlet: string): string {
  return OUTLET_LABELS.get(outlet) ?? outlet;
}

export function selectIndependentReports(
  reports: NormalizedReport[],
  windowMs = QUORUM_WINDOW_MS,
): { validReports: NormalizedReport[]; independentByOutlet: { outlet: string; report: NormalizedReport }[] } {
  const verified: NormalizedReport[] = [];
  for (const report of reports) {
    const parsed = parseXStatusUrl(report.url);
    if (!parsed) continue;
    const handle = normalizeHandle(report.handle);
    if (!handle || parsed.handle !== handle) continue;
    const account = ACCOUNT_BY_HANDLE.get(handle);
    if (!account || !account.countsForQuorum) continue;
    const postedMs = Date.parse(report.postedAt);
    if (!Number.isFinite(postedMs)) continue;
    verified.push({ ...report, handle, outlet: account.outlet, tier: account.tier, url: parsed.normalizedUrl });
  }
  if (!verified.length) return { validReports: [], independentByOutlet: [] };

  const newestMs = Math.max(...verified.map((report) => Date.parse(report.postedAt)));
  const inWindow = verified.filter((report) => newestMs - Date.parse(report.postedAt) <= windowMs);

  const byOutlet = new Map<string, NormalizedReport>();
  // Cite the original reporter ahead of a higher-ranked account repeating it.
  const rank = (report: NormalizedReport) =>
    report.isCitationEcho ? 3 : report.tier === "official" ? 0 : report.tier === "beat" ? 1 : 2;

  for (const report of inWindow) {
    const cited = normalizeHandle(report.citedHandle);
    if (report.isCitationEcho && !cited) continue;
    const citedAccount = cited ? ACCOUNT_BY_HANDLE.get(cited) : undefined;
    const effectiveOutlet = citedAccount ? citedAccount.outlet : report.outlet;
    const existing = byOutlet.get(effectiveOutlet);
    if (!existing) {
      byOutlet.set(effectiveOutlet, report);
      continue;
    }
    const existingRank = rank(existing);
    const nextRank = rank(report);
    if (nextRank < existingRank || (nextRank === existingRank && Date.parse(report.postedAt) < Date.parse(existing.postedAt))) {
      byOutlet.set(effectiveOutlet, report);
    }
  }

  const independentByOutlet = [...byOutlet.entries()].map(([outlet, report]) => ({ outlet, report }));
  return { validReports: inWindow, independentByOutlet };
}

export type EvaluateQuorumParams = {
  kind: "roster_status" | "arrival";
  moveType: MoveType;
  playerId: string | null;
  proposedStatus: Status | null;
  arrivalCandidate: Record<string, unknown> | null;
  reports: NormalizedReport[];
  conflictingReportsInWindow: NormalizedReport[];
  currentStatus?: Status;
  currentMeta?: EvidenceMeta | null;
  existingArrivals?: Arrival[];
  windowMs?: number;
};

export function evaluateQuorum(params: EvaluateQuorumParams): QuorumResult {
  const {
    kind,
    moveType,
    playerId,
    proposedStatus,
    arrivalCandidate,
    reports,
    conflictingReportsInWindow,
    currentStatus,
    currentMeta,
    existingArrivals = [],
    windowMs = QUORUM_WINDOW_MS,
  } = params;

  const allCitations = reports.map(toCitation);
  const lowestCertainty: Certainty = reports.some((r) => r.certainty === "reported") ? "reported" : "confirmed";

  if (moveType === "ignore" || moveType === "conflict") {
    return {
      decision: "ignore",
      reason: "Non-actionable report",
      outlets: [],
      independentReports: [],
      citations: allCitations,
      certainty: lowestCertainty,
    };
  }

  const entry = kind === "roster_status" && moveType === "portal_entry" && proposedStatus === "portal";
  const now = Date.now();
  const eligible = entry || moveType === "portal_intent" ? reports.filter(r => {
    const posted = Date.parse(r.postedAt);
    return r.moveType === moveType && posted >= now - windowMs && posted <= now + 300_000;
  }) : reports;

  if (moveType === "portal_intent") {
    // Intent counts as Portal out, but one source cannot confirm a completed entry.
    const selected = selectIndependentReports(eligible, windowMs).independentByOutlet;
    const result = (decision: QuorumDecision, reason: string): QuorumResult => ({
      decision, reason, certainty: "reported", citations: selected.map(r => toCitation(r.report)),
      outlets: selected.map(r => r.outlet), independentReports: selected.map(r => r.report),
    });
    if (kind !== "roster_status" || !playerId || !SQUAD_BY_ID.has(playerId) ||
        eligible.some(r => matchRosterPlayer(r.rawPlayerName) !== playerId)) {
      return result("queue_review", "Check the player’s identity before publishing intent.");
    }
    if (currentStatus === "portal") return result("ignore", "Already marked Portal out.");
    if (conflictingReportsInWindow.length) return result("queue_review", "Conflicting reports within 48 hours.");
    if (!currentStatus || !canReportPlan(currentStatus) || currentMeta?.verifiedBy === "editor" || currentMeta?.sourceTier === "official") {
      return result("queue_review", "Existing roster decision requires review.");
    }
    if (!selected.length) return result("queue_review", "Check the source and date before publishing intent.");
    return result("auto_publish", "Portal out based on reported intent. Entry remains unconfirmed.");
  }

  if (moveType === "portal_withdraw") {
    const selected = selectIndependentReports(reports, windowMs).independentByOutlet;
    return {
      decision: "queue_review",
      reason: "Portal withdrawal requires editor confirmation",
      outlets: selected.map((entry) => entry.outlet),
      independentReports: selected.map((entry) => entry.report),
      citations: allCitations,
      certainty: lowestCertainty,
    };
  }

  if (conflictingReportsInWindow.length > 0) {
    const selected = selectIndependentReports(reports, windowMs).independentByOutlet;
    return {
      decision: "queue_review",
      reason: "Conflicting reports within 48h window",
      outlets: selected.map((entry) => entry.outlet),
      independentReports: selected.map((entry) => entry.report),
      citations: allCitations,
      certainty: lowestCertainty,
    };
  }

  if (kind === "roster_status") {
    if (!playerId || !SQUAD_BY_ID.has(playerId) || !proposedStatus) {
      return {
        decision: "queue_review",
        reason: "Unmatched roster player",
        outlets: [],
        independentReports: [],
        citations: allCitations,
        certainty: lowestCertainty,
      };
    }
    const confirmingEntry = moveType === "portal_entry" && proposedStatus === "portal" &&
      currentStatus === "portal" && currentMeta?.certainty === "reported";
    if (currentStatus === proposedStatus && !confirmingEntry) {
      return {
        decision: "ignore",
        reason: "Already at target status",
        outlets: [],
        independentReports: [],
        citations: allCitations,
        certainty: lowestCertainty,
      };
    }
    if (!confirmingEntry && currentStatus && currentStatus !== "waiting") {
      const selected = selectIndependentReports(reports, windowMs).independentByOutlet;
      return {
        decision: "queue_review",
        reason: "Status reversal requires editor confirmation",
        outlets: selected.map((entry) => entry.outlet),
        independentReports: selected.map((entry) => entry.report),
        citations: allCitations,
        certainty: lowestCertainty,
      };
    }
    if (!confirmingEntry && (currentMeta?.verifiedBy === "editor" || currentMeta?.sourceTier === "official")) {
      const selected = selectIndependentReports(reports, windowMs).independentByOutlet;
      return {
        decision: "queue_review",
        reason: "Existing status is editor/official verified",
        outlets: selected.map((entry) => entry.outlet),
        independentReports: selected.map((entry) => entry.report),
        citations: allCitations,
        certainty: lowestCertainty,
      };
    }
  } else {
    const parsedArrival = arrivalCandidate ? parseArrival(arrivalCandidate) : null;
    if (!parsedArrival) {
      return {
        decision: "queue_review",
        reason: "Missing required transfer details",
        outlets: [],
        independentReports: [],
        citations: allCitations,
        certainty: lowestCertainty,
      };
    }
    if (reports.some(looksNonTransfer)) {
      const selected = selectIndependentReports(reports, windowMs).independentByOutlet;
      return {
        decision: "queue_review",
        reason: "Possible HS recruit, offer, or visit",
        outlets: selected.map((entry) => entry.outlet),
        independentReports: selected.map((entry) => entry.report),
        citations: allCitations,
        certainty: lowestCertainty,
      };
    }
    const existing = existingArrivals.find(
      (row) =>
        normalizeName(row.name) === normalizeName(parsedArrival.name) &&
        normalizeName(row.school) === normalizeName(parsedArrival.school),
    );
    if (existing && STAGE_RANK[parsedArrival.stage] <= STAGE_RANK[existing.stage]) {
      return {
        decision: "ignore",
        reason: `Transfer already tracked at ${existing.stage}`,
        outlets: [],
        independentReports: [],
        citations: allCitations,
        certainty: lowestCertainty,
      };
    }
  }

  if (entry && (!eligible.length || eligible.some(r => r.playerId !== playerId || matchRosterPlayer(r.rawPlayerName) !== playerId))) {
    return {
      decision: "queue_review", reason: "Check the player and report date before publishing.",
      outlets: [], independentReports: [], citations: allCitations, certainty: "reported",
    };
  }
  const confirmedReports = eligible.filter((report) => report.certainty === "confirmed");
  const { independentByOutlet } = selectIndependentReports(confirmedReports, windowMs);
  const outlets = independentByOutlet.map((entry) => entry.outlet);
  const independentReports = independentByOutlet.map((entry) => entry.report);
  const citations = (independentReports.length ? independentReports : reports).map(toCitation);

  if (independentReports.some((report) => report.tier === "official")) {
    return {
      decision: "auto_publish",
      reason: "Official @UW_Football confirmation",
      outlets,
      independentReports,
      citations,
      certainty: "confirmed",
    };
  }

  if (outlets.length >= 2) {
    const names = outlets.map(outletDisplayName).join(", ");
    return {
      decision: "auto_publish",
      reason: `Quorum reached: ${outlets.length} independent sources (${names})`,
      outlets,
      independentReports,
      citations,
      certainty: "confirmed",
    };
  }

  // A source can establish a departure without establishing a completed entry.
  // Keep the original entry evidence intact for a later independent confirmation.
  if (entry && currentStatus === "waiting") {
    const selected = selectIndependentReports(eligible, windowMs).independentByOutlet;
    if (selected.length) {
      return {
        decision: "auto_publish",
        reason: "Reported portal departure. Awaiting independent confirmation of entry.",
        outlets: selected.map(s => s.outlet),
        independentReports: selected.map(s => s.report),
        citations: selected.map(s => toCitation(s.report)),
        certainty: "reported",
      };
    }
  }
  const countLabel = confirmedReports.length === 0 && reports.length > 0 ? "reported only; " : "";
  return {
    decision: "queue_review",
    reason: `Waiting for quorum (${countLabel}${outlets.length}/2 independent sources)`,
    outlets,
    independentReports,
    citations: allCitations,
    certainty: !entry && confirmedReports.length > 0 ? "confirmed" : "reported",
  };
}

export function isOpposingMove(targetMove: MoveType, otherMove: MoveType): boolean {
  if ((targetMove === "portal_intent" || targetMove === "portal_entry") && (otherMove === "draft" || otherMove === "graduating")) return true;
  if (otherMove === "conflict" || otherMove === "portal_withdraw") {
    return targetMove !== "portal_withdraw";
  }
  const returnMoves = new Set<MoveType>(["back"]);
  const leaveMoves = new Set<MoveType>(["portal_intent", "portal_entry", "draft", "graduating"]);
  if (returnMoves.has(targetMove) && leaveMoves.has(otherMove)) return true;
  if (leaveMoves.has(targetMove) && returnMoves.has(otherMove)) return true;
  return false;
}

export function buildArrivalCandidatePayload(reports: NormalizedReport[], moveType: MoveType): Record<string, unknown> | null {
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

export function pickPrimaryReport(reports: NormalizedReport[]): NormalizedReport {
  const rank = (report: NormalizedReport) => (report.tier === "official" ? 0 : report.tier === "beat" ? 1 : 2);
  return [...reports].sort((a, b) => {
    const diff = rank(a) - rank(b);
    return diff !== 0 ? diff : Date.parse(b.postedAt) - Date.parse(a.postedAt);
  })[0];
}
