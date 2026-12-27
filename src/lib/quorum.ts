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

export const ECHO_STANCES = ["endorse", "neutral", "skeptical"] as const;
export type EchoStance = (typeof ECHO_STANCES)[number];

export function isEchoStance(value: unknown): value is EchoStance {
  return typeof value === "string" && (ECHO_STANCES as readonly string[]).includes(value);
}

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
  amplifiedByHandles?: string[];
  amplifyingUrls?: string[];
  echoStance?: EchoStance;
  imageText?: string | null;
};

export type QuorumDecision = "auto_publish" | "queue_review" | "ignore";

export type QuorumResult = {
  decision: QuorumDecision;
  reason: string;
  outlets: string[];
  independentReports: NormalizedReport[];
  citations: SourceCitation[];
  certainty: Certainty;
  highPriority?: boolean;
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
    .replace(/['’`".]/g, "")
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

const HS_RECRUIT_TEXT_RE =
  /\b(class of 202\d|high school|\bprep\b|202[789]\s+(?:wr|qb|rb|te|ol|ot|og|dl|dt|edge|lb|cb|s|db|ath|recruit|prospect))\b/i;
const VISIT_OR_OFFER_TEXT_RE =
  /\b(offered by|received an offer|picks up an offer|earned an offer|official visit|unofficial visit|gets? a visit|got a visit|will visit|visiting|taking a visit|set to visit|hosting (?:a )?visit|\btop\s+\d+\b|\bfinalist\b)\b/i;
const COMMIT_VERB_RE = /\b(?:commit(?:s|ted|ment)?|sign(?:s|ed)|enroll(?:s|ed)|pledg(?:es|ed)|land(?:s|ed))\b/i;
const EXPLICIT_PORTAL_RE = /\b(transfer portal|portal transfer|transfer from|transfers? to|former .+ (?:transfer|commit))\b/i;

export function looksNonTransfer(report: Pick<NormalizedReport, "rawPlayerName" | "verbatimText">): boolean {
  const norm = normalizeName(report.rawPlayerName);
  if (!norm) return true;
  if (SIGNEE_NAMES.has(norm) || SQUAD_NAMES.has(norm)) return true;
  if (HS_RECRUIT_TEXT_RE.test(report.verbatimText) && !EXPLICIT_PORTAL_RE.test(report.verbatimText)) {
    return true;
  }
  if (VISIT_OR_OFFER_TEXT_RE.test(report.verbatimText) && !COMMIT_VERB_RE.test(report.verbatimText)) {
    return true;
  }
  return false;
}

export function moveTypeToStatus(moveType: MoveType): Status | null {
  switch (moveType) {
    case "back":
    case "portal_withdraw":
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

export function buildConflictFingerprint(
  report: Pick<NormalizedReport, "externalId" | "playerId" | "rawPlayerName">,
): string {
  const key = report.playerId ?? (normalizeName(report.rawPlayerName) ? `unmatched:${normalizeName(report.rawPlayerName)}` : "unknown");
  return `conflict:${key}:${report.externalId}`;
}

export function normalizeAmplifiers(raw: unknown): string[] {
  if (!Array.isArray(raw)) return [];
  const seen = new Set<string>();
  const out: string[] = [];
  for (const item of raw) {
    if (typeof item !== "string") continue;
    const handle = normalizeHandle(item);
    if (!handle || seen.has(handle)) continue;
    const account = ACCOUNT_BY_HANDLE.get(handle);
    if (!account || !account.countsForQuorum) continue;
    seen.add(handle);
    out.push(handle);
  }
  return out;
}

export function toCitation(report: NormalizedReport): SourceCitation {
  const account = ACCOUNT_BY_HANDLE.get(report.handle.toLowerCase());
  const validAmplifiers = normalizeAmplifiers(report.amplifiedByHandles)
    .map((handle) => ACCOUNT_BY_HANDLE.get(handle))
    .filter((item): item is NonNullable<typeof item> => Boolean(item));
  let label: string;
  if (account) {
    label = account.tier === "official" ? account.displayName : `${account.displayName} (${account.outletLabel})`;
  } else if (validAmplifiers.length) {
    label = `@${report.handle} (via ${validAmplifiers.map((a) => a.displayName).join(", ")})`;
  } else {
    label = `@${report.handle}`;
  }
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

export type IndependentSelection = {
  validReports: NormalizedReport[];
  independentByOutlet: { outlet: string; report: NormalizedReport }[];
  endorsingOutlets: string[];
  highTrustOutlets: string[];
  directHighTrustOutlets: string[];
  beatOrOfficialAmpOutlets: string[];
  directOutletCount: number;
  hasOfficial: boolean;
  hasSkepticalEcho: boolean;
};

export function selectIndependentReports(
  reports: NormalizedReport[],
  windowMs = QUORUM_WINDOW_MS,
): IndependentSelection {
  const verified: NormalizedReport[] = [];
  for (const report of reports) {
    const parsed = parseXStatusUrl(report.url);
    if (!parsed) continue;
    const handle = normalizeHandle(report.handle);
    if (!handle || parsed.handle !== handle) continue;
    const postedMs = Date.parse(report.postedAt);
    if (!Number.isFinite(postedMs)) continue;
    const amplifiedByHandles = normalizeAmplifiers(report.amplifiedByHandles);
    const echoStance: EchoStance = isEchoStance(report.echoStance) ? report.echoStance : "neutral";
    const account = ACCOUNT_BY_HANDLE.get(handle);
    if (account) {
      if (!account.countsForQuorum) continue;
      verified.push({
        ...report,
        handle,
        outlet: account.outlet,
        tier: account.tier,
        url: parsed.normalizedUrl,
        amplifiedByHandles,
        echoStance,
      });
    } else if (amplifiedByHandles.length > 0) {
      verified.push({
        ...report,
        handle,
        outlet: `unmonitored:${handle}`,
        tier: "player",
        url: parsed.normalizedUrl,
        amplifiedByHandles,
        echoStance,
      });
    }
  }
  if (!verified.length) {
    return {
      validReports: [],
      independentByOutlet: [],
      endorsingOutlets: [],
      highTrustOutlets: [],
      directHighTrustOutlets: [],
      beatOrOfficialAmpOutlets: [],
      directOutletCount: 0,
      hasOfficial: false,
      hasSkepticalEcho: false,
    };
  }

  const newestMs = Math.max(...verified.map((report) => Date.parse(report.postedAt)));
  const inWindow = verified.filter((report) => newestMs - Date.parse(report.postedAt) <= windowMs);
  const hasSkepticalEcho = inWindow.some((report) => report.echoStance === "skeptical");

  const byOutlet = new Map<string, NormalizedReport>();
  const directOutlets = new Set<string>();
  const endorsingOutlets = new Set<string>();
  const highTrustOutlets = new Set<string>();
  const directHighTrustOutlets = new Set<string>();
  const beatOrOfficialAmpOutlets = new Set<string>();
  let hasOfficial = false;

  // Prefer original non-echo reports ahead of echoes when selecting the primary receipt per outlet.
  const rank = (report: NormalizedReport) => {
    const account = ACCOUNT_BY_HANDLE.get(report.handle);
    if (!report.isCitationEcho) {
      if (account?.tier === "official") return 0;
      if (account?.tier === "beat") return 1;
      if (account) return 2;
      return 3;
    }
    if (account?.tier === "official") return 4;
    if (account?.tier === "beat") return 5;
    return 6;
  };

  const upsertOutlet = (outlet: string, report: NormalizedReport) => {
    const existing = byOutlet.get(outlet);
    if (!existing) {
      byOutlet.set(outlet, report);
      return;
    }
    const existingRank = rank(existing);
    const nextRank = rank(report);
    if (
      nextRank < existingRank ||
      (nextRank === existingRank && Date.parse(report.postedAt) < Date.parse(existing.postedAt))
    ) {
      byOutlet.set(outlet, report);
    }
  };

  for (const report of inWindow) {
    if (report.echoStance === "skeptical") continue;
    const account = ACCOUNT_BY_HANDLE.get(report.handle);
    const cited = normalizeHandle(report.citedHandle);
    const citedAccount = cited ? ACCOUNT_BY_HANDLE.get(cited) : undefined;

    // Filter unattributed echoes before accumulating amplifiers so no endorsements leak.
    if (account && report.isCitationEcho && !cited) continue;

    // Apply echoStance only to quote-tweets / citation echoes (direct monitored reports count even if neutral).
    if (account && report.isCitationEcho && report.echoStance !== "endorse") continue;

    // Amplifiers never trigger hasOfficial (direct @UW_Football status URL is required for Tier-1 fast-track).
    for (const ampHandle of report.amplifiedByHandles ?? []) {
      const ampAccount = ACCOUNT_BY_HANDLE.get(ampHandle);
      if (!ampAccount || !ampAccount.countsForQuorum) continue;
      endorsingOutlets.add(ampAccount.outlet);
      if (ampAccount.singleSourceReported || ampAccount.tier === "official") {
        highTrustOutlets.add(ampAccount.outlet);
      }
      if (ampAccount.tier === "official" || ampAccount.tier === "beat") {
        beatOrOfficialAmpOutlets.add(ampAccount.outlet);
      }
    }

    if (!account) {
      // Unmonitored original post already verified to have >=1 trusted monitored amplifier.
      upsertOutlet(report.outlet, report);
      continue;
    }

    if (report.isCitationEcho) {
      // Guaranteed cited != null and echoStance === "endorse".
      if (citedAccount && citedAccount.outlet === report.outlet) {
        // Same-network syndication collapses into a single outlet.
        endorsingOutlets.add(citedAccount.outlet);
        if (citedAccount.singleSourceReported || citedAccount.tier === "official") {
          highTrustOutlets.add(citedAccount.outlet);
          directHighTrustOutlets.add(citedAccount.outlet);
        }
        upsertOutlet(citedAccount.outlet, report);
        continue;
      }
      // Cross-outlet endorsing echo counts as an independent endorsing outlet.
      endorsingOutlets.add(report.outlet);
      if (account.singleSourceReported || account.tier === "official") {
        highTrustOutlets.add(report.outlet);
        directHighTrustOutlets.add(report.outlet);
      }
      upsertOutlet(report.outlet, report);
      continue;
    }

    directOutlets.add(report.outlet);
    endorsingOutlets.add(report.outlet);
    if (account.singleSourceReported || account.tier === "official") {
      highTrustOutlets.add(report.outlet);
      directHighTrustOutlets.add(report.outlet);
    }
    if (account.tier === "official") {
      hasOfficial = true;
    }
    upsertOutlet(report.outlet, report);
  }

  const independentByOutlet = [...byOutlet.entries()].map(([outlet, report]) => ({ outlet, report }));
  return {
    validReports: inWindow,
    independentByOutlet,
    endorsingOutlets: [...endorsingOutlets],
    highTrustOutlets: [...highTrustOutlets],
    directHighTrustOutlets: [...directHighTrustOutlets],
    beatOrOfficialAmpOutlets: [...beatOrOfficialAmpOutlets],
    directOutletCount: directOutlets.size,
    hasOfficial,
    hasSkepticalEcho,
  };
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
  existingArrivalMeta?: Record<number, EvidenceMeta>;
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
    existingArrivalMeta = {},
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

  const now = Date.now();
  const eligible = reports.filter((r) => {
    const posted = Date.parse(r.postedAt);
    return r.moveType === moveType && Number.isFinite(posted) && posted >= now - windowMs && posted <= now + 300_000;
  });

  const allSelection = selectIndependentReports(eligible, windowMs);
  const confirmedReports = eligible.filter((report) => report.certainty === "confirmed");
  const confirmedSelection = selectIndependentReports(confirmedReports, windowMs);

  const hasConfirmedConsensus =
    confirmedSelection.hasOfficial ||
    confirmedSelection.directOutletCount >= 2 ||
    (confirmedSelection.endorsingOutlets.length >= 2 && confirmedSelection.highTrustOutlets.length >= 2) ||
    confirmedSelection.endorsingOutlets.length >= 3;
  // Direct high-trust reports (or endorsing echoes) publish as Reported; unmonitored player posts
  // require at least one beat or official amplifier for single-source Reported.
  const hasSingleSourceReported =
    allSelection.directHighTrustOutlets.length >= 1 || allSelection.beatOrOfficialAmpOutlets.length >= 1;

  const confirmedIndependentReports = confirmedSelection.independentByOutlet.map((entry) => entry.report);
  const confirmedCitations = (confirmedIndependentReports.length ? confirmedIndependentReports : eligible).map(toCitation);
  const allIndependentReports = allSelection.independentByOutlet.map((entry) => entry.report);

  if (allSelection.hasSkepticalEcho) {
    return {
      decision: "queue_review",
      reason: "Skeptical or disputing quote-tweet requires review",
      outlets: allSelection.endorsingOutlets,
      independentReports: allIndependentReports,
      citations: allCitations,
      certainty: lowestCertainty,
    };
  }

  if (conflictingReportsInWindow.length > 0) {
    return {
      decision: "queue_review",
      reason: "Conflicting reports within 48h window",
      outlets: allSelection.endorsingOutlets,
      independentReports: allIndependentReports,
      citations: allCitations,
      certainty: lowestCertainty,
    };
  }

  if (moveType === "portal_intent") {
    const result = (decision: QuorumDecision, reason: string): QuorumResult => ({
      decision,
      reason,
      certainty: "reported",
      citations: allIndependentReports.length ? allIndependentReports.map(toCitation) : allCitations,
      outlets: allSelection.endorsingOutlets,
      independentReports: allIndependentReports,
    });
    if (
      kind !== "roster_status" ||
      !playerId ||
      !SQUAD_BY_ID.has(playerId) ||
      eligible.some((r) => matchRosterPlayer(r.rawPlayerName) !== playerId)
    ) {
      return result("queue_review", "Check the player’s identity before publishing intent.");
    }
    if (currentStatus === "portal") return result("ignore", "Already marked Portal out.");
    if (
      !currentStatus ||
      !canReportPlan(currentStatus) ||
      currentMeta?.verifiedBy === "editor" ||
      currentMeta?.sourceTier === "official"
    ) {
      return result("queue_review", "Existing roster decision requires review.");
    }
    if (!eligible.length || !hasSingleSourceReported) {
      return result("queue_review", "Check the source and date before publishing intent.");
    }
    return result("auto_publish", "Portal out based on reported intent. Entry remains unconfirmed.");
  }

  if (!eligible.length) {
    return {
      decision: "queue_review",
      reason: "Check the report date before publishing.",
      outlets: [],
      independentReports: [],
      citations: allCitations,
      certainty: "reported",
    };
  }

  let upgradingRoster = false;
  let upgradingArrival = false;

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
    if (eligible.some((r) => matchRosterPlayer(r.rawPlayerName) !== playerId)) {
      return {
        decision: "queue_review",
        reason: "Check the player and report date before publishing.",
        outlets: [],
        independentReports: [],
        citations: allCitations,
        certainty: "reported",
      };
    }
    if (currentStatus === proposedStatus) {
      if (currentMeta?.certainty === "reported") {
        if (hasConfirmedConsensus) {
          upgradingRoster = true;
        } else if (confirmedReports.length > 0) {
          const countLabel = `confirmed ${confirmedSelection.endorsingOutlets.length}/2 independent sources`;
          return {
            decision: "queue_review",
            reason: `Waiting for confirmation (${countLabel})`,
            outlets: confirmedSelection.endorsingOutlets,
            independentReports: confirmedIndependentReports,
            citations: allCitations,
            certainty: "reported",
          };
        } else {
          return {
            decision: "ignore",
            reason: "Already at target status (reported)",
            outlets: [],
            independentReports: [],
            citations: allCitations,
            certainty: lowestCertainty,
          };
        }
      } else {
        return {
          decision: "ignore",
          reason: "Already at target status",
          outlets: [],
          independentReports: [],
          citations: allCitations,
          certainty: lowestCertainty,
        };
      }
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
      return {
        decision: "queue_review",
        reason: "Possible HS recruit, offer, or visit",
        outlets: allSelection.endorsingOutlets,
        independentReports: allIndependentReports,
        citations: allCitations,
        certainty: lowestCertainty,
      };
    }
    const existing = existingArrivals.find(
      (row) =>
        normalizeName(row.name) === normalizeName(parsedArrival.name) &&
        normalizeName(row.school) === normalizeName(parsedArrival.school),
    );
    if (existing) {
      if (STAGE_RANK[parsedArrival.stage] < STAGE_RANK[existing.stage]) {
        return {
          decision: "ignore",
          reason: `Transfer already tracked at ${existing.stage}`,
          outlets: [],
          independentReports: [],
          citations: allCitations,
          certainty: lowestCertainty,
        };
      }
      if (STAGE_RANK[parsedArrival.stage] === STAGE_RANK[existing.stage]) {
        const existingCertainty = existingArrivalMeta[existing.id]?.certainty;
        if (existingCertainty === "reported") {
          if (hasConfirmedConsensus) {
            upgradingArrival = true;
          } else if (confirmedReports.length > 0) {
            return {
              decision: "queue_review",
              reason: `Waiting for confirmation (${confirmedSelection.endorsingOutlets.length}/2 independent sources)`,
              outlets: confirmedSelection.endorsingOutlets,
              independentReports: confirmedIndependentReports,
              citations: allCitations,
              certainty: "reported",
            };
          } else {
            return {
              decision: "ignore",
              reason: `Transfer already tracked at ${existing.stage} (reported)`,
              outlets: [],
              independentReports: [],
              citations: allCitations,
              certainty: lowestCertainty,
            };
          }
        } else {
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
    }
  }

  const isReversal =
    kind === "roster_status" && Boolean(currentStatus && currentStatus !== "waiting" && currentStatus !== proposedStatus);
  const isWithdraw = moveType === "portal_withdraw";
  const isEditorOrOfficialLocked =
    kind === "roster_status" &&
    !upgradingRoster &&
    Boolean(currentMeta?.verifiedBy === "editor" || currentMeta?.sourceTier === "official");

  const consensusLabel = confirmedSelection.hasOfficial
    ? "Official @UW_Football confirmation"
    : `Quorum reached: ${confirmedSelection.endorsingOutlets.length} independent sources (${confirmedSelection.endorsingOutlets.map(outletDisplayName).join(", ")})`;

  if (isWithdraw || isReversal || isEditorOrOfficialLocked) {
    if (hasConfirmedConsensus) {
      return {
        decision: "auto_publish",
        reason: isWithdraw
          ? `Confirmed portal withdrawal: ${consensusLabel}`
          : isReversal
            ? `Confirmed reversal: ${consensusLabel}`
            : `Confirmed update over prior editor/official record: ${consensusLabel}`,
        outlets: confirmedSelection.endorsingOutlets,
        independentReports: confirmedIndependentReports,
        citations: confirmedCitations,
        certainty: "confirmed",
        highPriority: true,
      };
    }
    return {
      decision: "queue_review",
      reason: isWithdraw
        ? "Portal withdrawal requires @UW_Football or 2+ independent outlets"
        : isReversal
          ? "Status reversal requires @UW_Football or 2+ independent outlets"
          : "Existing editor/official record requires @UW_Football or 2+ independent outlets",
      outlets: allSelection.endorsingOutlets,
      independentReports: allIndependentReports,
      citations: allCitations,
      certainty: lowestCertainty,
    };
  }

  if (hasConfirmedConsensus) {
    return {
      decision: "auto_publish",
      reason: upgradingRoster || upgradingArrival ? `Upgraded to confirmed: ${consensusLabel}` : consensusLabel,
      outlets: confirmedSelection.endorsingOutlets,
      independentReports: confirmedIndependentReports,
      citations: confirmedCitations,
      certainty: "confirmed",
    };
  }

  if (hasSingleSourceReported) {
    return {
      decision: "auto_publish",
      reason: "Reported move. Awaiting confirmation from a second independent source.",
      outlets: allSelection.endorsingOutlets,
      independentReports: allIndependentReports,
      citations: allIndependentReports.map(toCitation),
      certainty: "reported",
    };
  }

  const countLabel = confirmedReports.length === 0 && reports.length > 0 ? "reported only; " : "";
  return {
    decision: "queue_review",
    reason: `Waiting for quorum (${countLabel}${confirmedSelection.endorsingOutlets.length}/2 independent sources)`,
    outlets: confirmedSelection.endorsingOutlets,
    independentReports: confirmedIndependentReports,
    citations: allCitations,
    certainty: confirmedReports.length > 0 ? "confirmed" : "reported",
  };
}

export function isOpposingMove(targetMove: MoveType, otherMove: MoveType): boolean {
  if (otherMove === "conflict") return true;
  if ((targetMove === "portal_intent" || targetMove === "portal_entry") && (otherMove === "draft" || otherMove === "graduating")) return true;
  if (otherMove === "portal_withdraw") {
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
  const rank = (report: NormalizedReport) => {
    const echoPenalty = report.isCitationEcho ? 3 : 0;
    const tierRank = report.tier === "official" ? 0 : report.tier === "beat" ? 1 : 2;
    return echoPenalty + tierRank;
  };
  return [...reports].sort((a, b) => {
    const diff = rank(a) - rank(b);
    return diff !== 0 ? diff : Date.parse(b.postedAt) - Date.parse(a.postedAt);
  })[0];
}
