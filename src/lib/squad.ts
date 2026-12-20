import roster from "../data/uw-2026-roster.json";
import freshmen from "../data/uw-2027-signees.json";
import { PLAYER_BY_ID } from "./roster";

export const GUIDE = "https://gohuskies.com/documents/download/2026/12/8/2026_UW_FB_Indy_Bowl_Guide.pdf";
export const SIGNING = "https://gohuskies.com/news/2026/12/2/uw-football-adds-25-high-school-athletes-on-signing-day";
export const SNAPSHOT = "https://x.com/Softykjr/status/2134131990463185226";
export const INTENT = "https://www.si.com/college/washington/football/huskies-reportedly-lose-edge-rusher-to-coming-portal-01m9vfeamztv";
export const reportedPlans = new Set(["jack-shaffer", "devin-hyde"]);

export function isPortalIntent(item: { kind: string; reports: { moveType: string }[] }) {
  return item.kind === "roster_status" && item.reports.length > 0 &&
    item.reports.every(report => report.moveType === "portal_intent");
}

export function canReportPlan(status: string) {
  return status === "waiting" || status === "unmarked";
}

export function planSource(id: string, status: string, source?: string, published?: string) {
  if (!canReportPlan(status)) return undefined;
  return published || (status === "unmarked" && !source && reportedPlans.has(id) ? INTENT : undefined);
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
