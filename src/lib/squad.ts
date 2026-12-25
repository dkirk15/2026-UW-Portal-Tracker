import roster from "../data/uw-2026-roster.json";
import freshmen from "../data/uw-2027-signees.json";
import { initialStatusMap, PLAYER_BY_ID } from "./roster";
import { inferSourceFromUrl, type EvidenceMeta } from "./sources";
import type { StatusMap } from "./types";

export const GUIDE = "https://gohuskies.com/documents/download/2026/12/8/2026_UW_FB_Indy_Bowl_Guide.pdf";
export const SIGNING = "https://gohuskies.com/news/2026/12/2/uw-football-adds-25-high-school-athletes-on-signing-day";
export const SNAPSHOT = "https://x.com/Softykjr/status/2134131990463185226";
export const INTENT = "https://www.si.com/college/washington/football/huskies-reportedly-lose-edge-rusher-to-coming-portal-01m9vfeamztv";
export const reportedPlans = new Set(["jack-shaffer", "devin-hyde"]);

// December 2026 portal announcements. Chart players also carry portal in roster.ts.
export const SEEDED_PORTAL = {
  "brian-bonner-jr": {
    source: "https://www.seattletimes.com/sports/washington-huskies-rb-brian-bonner-jr-to-enter-transfer-portal/",
    reportedAt: "2026-12-24T23:34:00.000Z",
  },
  "rahim-wright-jr": {
    source: "https://www.si.com/college/washington/football/rahim-wright-latest-uw-player-to-choose-portal-option-01mang1k93nn",
    reportedAt: "2026-12-25T08:00:00.000Z",
  },
  "luke-dunne": {
    source: "https://www.si.com/college/washington/football/dunne-is-done-with-uw-will-test-portal-01majwae7mda",
    reportedAt: "2026-12-24T00:00:00.000Z",
  },
  "uw-17670": {
    source: "https://www.si.com/college/washington/football/flores-latest-to-leave-uw-bound-for-transfer-portal-01maj9d0gbtm",
    reportedAt: "2026-12-23T20:11:00.000Z",
  },
  "uw-17686": {
    source: "https://www.si.com/college/washington/football/omar-khan-reportedly-leaves-uw-for-transfer-portal-01majrh1v6pc",
    reportedAt: "2026-12-23T23:02:00.000Z",
  },
  "rashid-williams": {
    source: "https://www.seattletimes.com/sports/washington-huskies-football/washington-huskies-wr-rashid-williams-to-enter-transfer-portal/",
    reportedAt: "2026-12-19T00:43:00.000Z",
  },
  "rahshawn-clark": {
    source: "https://www.seattletimes.com/sports/washington-huskies-football/washington-huskies-db-rahshawn-clark-intends-to-enter-transfer-portal/",
    reportedAt: "2026-12-20T19:21:00.000Z",
  },
} as const;

export const SEEDED_PORTAL_IDS = Object.keys(SEEDED_PORTAL);

export function isPortalIntent(item: { kind: string; reports: { moveType: string }[] }) {
  return item.kind === "roster_status" && item.reports.length > 0 &&
    item.reports.every(report => report.moveType === "portal_intent");
}

export function canReportPlan(status: string) {
  return status === "waiting";
}

export function planSource(id: string, status: string, source?: string, published?: string) {
  if (!canReportPlan(status)) return undefined;
  return published || (!source && reportedPlans.has(id) ? INTENT : undefined);
}

export function room(position: string) {
  return ["P", "PK", "LS", "K", "H"].includes(position) ? "ST" : position;
}

export const SQUAD = roster.map((row) => ({
  ...row,
  chartName: PLAYER_BY_ID.get(row.id)?.name,
  source: row.profile ? "https://gohuskies.com" + row.profile : GUIDE,
}));
export const SQUAD_BY_ID = new Map(SQUAD.map((row) => [row.id, row]));
export const SIGNEES = freshmen;

export function defaultStatusMap(): StatusMap {
  const statuses: StatusMap = {
    ...Object.fromEntries(SQUAD.map(({ id }) => [id, "waiting" as const])),
    ...initialStatusMap(),
  };
  for (const id of SEEDED_PORTAL_IDS) {
    if (SQUAD_BY_ID.has(id)) statuses[id] = "portal";
  }
  return statuses;
}

export function seededPortalEvidence(id: string): EvidenceMeta | undefined {
  const seed = SEEDED_PORTAL[id as keyof typeof SEEDED_PORTAL];
  if (!seed) return undefined;
  const inferred = inferSourceFromUrl(seed.source);
  return {
    sourceTier: inferred.tier,
    sourceLabel: inferred.label,
    certainty: "reported",
    verifiedBy: "baseline",
    reportedAt: seed.reportedAt,
    citations: [{
      url: seed.source,
      label: inferred.label,
      tier: inferred.tier,
      ...(inferred.outlet ? { outlet: inferred.outlet } : {}),
      postedAt: seed.reportedAt,
    }],
  };
}

export function applySeededPortalEvidence(
  statuses: StatusMap,
  sources: Record<string, string>,
  statusMeta: Record<string, EvidenceMeta>,
) {
  for (const id of SEEDED_PORTAL_IDS) {
    if (statuses[id] !== "portal") continue;
    const seed = SEEDED_PORTAL[id as keyof typeof SEEDED_PORTAL];
    if (!sources[id]) sources[id] = seed.source;
    if (!statusMeta[id]) {
      const evidence = seededPortalEvidence(id);
      if (evidence) statusMeta[id] = evidence;
    }
  }
}
