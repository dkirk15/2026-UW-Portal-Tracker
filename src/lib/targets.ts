import type { Arrival } from "./portal";
import type { PositionCode } from "./roomHealth";

export type TargetStatColumn = {
  key: string;
  label: string;
  numeric: boolean;
  kind?: "height" | "weight" | "snaps" | "stat";
};

export type TargetPffData = {
  playerId: number;
  playerSlug: string;
  url: string;
  position: string;
  rank: number | null;
  total: number | null;
  snaps: number | null;
  heightInches: number | null;
  weightLbs: number | null;
  matchedName: string;
  teamSlug: string;
};

export type PortalTarget = {
  id: string;
  positionTab: string;
  roomPosition: PositionCode | null;
  tier: string;
  name: string;
  team: string;
  notes: string;
  portalStatus: string;
  entering: boolean;
  pffGrade: number | null;
  stats: Record<string, string | number | null>;
  pff: TargetPffData | null;
  order: number;
};

export type TargetPositionBoard = {
  tab: string;
  label: string;
  roomPosition: PositionCode | null;
  statColumns: TargetStatColumn[];
  tiers: string[];
  players: PortalTarget[];
};

export type PffMatchReport = {
  totalPlayers: number;
  matchedPlayers: number;
  cachedTeams: number;
  fetchedTeams: number;
  pendingTeams: number;
  unmatchedTeams: string[];
  unmatchedPlayers: { name: string; team: string; tab: string }[];
};

export type TargetsSyncMeta = {
  source: "google_sheets" | "seed";
  configured: boolean;
  spreadsheetTitle: string | null;
  attribution: string | null;
  syncedAt: string | null;
  lastAttemptAt: string | null;
  lastError: string | null;
  pffReport: PffMatchReport | null;
  tabCount: number;
  playerCount: number;
};

export type TargetsPayload = {
  source: "google_sheets" | "seed";
  attribution: string | null;
  syncedAt: string | null;
  boards: TargetPositionBoard[];
  pffPendingTeams?: number;
};

export const POSITION_TAB_ORDER = [
  "QB",
  "RB",
  "WR",
  "TE",
  "OL",
  "OT",
  "IOL",
  "EDGE",
  "DL",
  "IDL",
  "LB",
  "CB",
  "S",
  "DB",
  "ST",
] as const;

type TabMapping = {
  key: string;
  label: string;
  roomPosition: PositionCode | null;
};

const EXACT_TAB_MAP: Record<string, TabMapping> = {
  qb: { key: "QB", label: "QB", roomPosition: "QB" },
  qbs: { key: "QB", label: "QB", roomPosition: "QB" },
  quarterback: { key: "QB", label: "QB", roomPosition: "QB" },
  quarterbacks: { key: "QB", label: "QB", roomPosition: "QB" },
  rb: { key: "RB", label: "RB", roomPosition: "RB" },
  rbs: { key: "RB", label: "RB", roomPosition: "RB" },
  hb: { key: "RB", label: "RB", roomPosition: "RB" },
  hbs: { key: "RB", label: "RB", roomPosition: "RB" },
  runningback: { key: "RB", label: "RB", roomPosition: "RB" },
  runningbacks: { key: "RB", label: "RB", roomPosition: "RB" },
  wr: { key: "WR", label: "WR", roomPosition: "WR" },
  wrs: { key: "WR", label: "WR", roomPosition: "WR" },
  receiver: { key: "WR", label: "WR", roomPosition: "WR" },
  receivers: { key: "WR", label: "WR", roomPosition: "WR" },
  widereceiver: { key: "WR", label: "WR", roomPosition: "WR" },
  widereceivers: { key: "WR", label: "WR", roomPosition: "WR" },
  te: { key: "TE", label: "TE", roomPosition: "TE" },
  tes: { key: "TE", label: "TE", roomPosition: "TE" },
  tightend: { key: "TE", label: "TE", roomPosition: "TE" },
  tightends: { key: "TE", label: "TE", roomPosition: "TE" },
  ol: { key: "OL", label: "OL", roomPosition: "OL" },
  ols: { key: "OL", label: "OL", roomPosition: "OL" },
  offensiveline: { key: "OL", label: "OL", roomPosition: "OL" },
  olinemen: { key: "OL", label: "OL", roomPosition: "OL" },
  ot: { key: "OT", label: "OT", roomPosition: "OL" },
  ots: { key: "OT", label: "OT", roomPosition: "OL" },
  tackle: { key: "OT", label: "OT", roomPosition: "OL" },
  tackles: { key: "OT", label: "OT", roomPosition: "OL" },
  offensivetackle: { key: "OT", label: "OT", roomPosition: "OL" },
  offensivetackles: { key: "OT", label: "OT", roomPosition: "OL" },
  iol: { key: "IOL", label: "IOL", roomPosition: "OL" },
  og: { key: "IOL", label: "IOL", roomPosition: "OL" },
  oc: { key: "IOL", label: "IOL", roomPosition: "OL" },
  guard: { key: "IOL", label: "IOL", roomPosition: "OL" },
  guards: { key: "IOL", label: "IOL", roomPosition: "OL" },
  center: { key: "IOL", label: "IOL", roomPosition: "OL" },
  centers: { key: "IOL", label: "IOL", roomPosition: "OL" },
  interiorol: { key: "IOL", label: "IOL", roomPosition: "OL" },
  edge: { key: "EDGE", label: "EDGE", roomPosition: "EDGE" },
  edges: { key: "EDGE", label: "EDGE", roomPosition: "EDGE" },
  edgerusher: { key: "EDGE", label: "EDGE", roomPosition: "EDGE" },
  edgerushers: { key: "EDGE", label: "EDGE", roomPosition: "EDGE" },
  de: { key: "EDGE", label: "EDGE", roomPosition: "EDGE" },
  des: { key: "EDGE", label: "EDGE", roomPosition: "EDGE" },
  olb: { key: "EDGE", label: "EDGE", roomPosition: "EDGE" },
  olbs: { key: "EDGE", label: "EDGE", roomPosition: "EDGE" },
  dl: { key: "DL", label: "DL", roomPosition: "DL" },
  dls: { key: "DL", label: "DL", roomPosition: "DL" },
  defensiveline: { key: "DL", label: "DL", roomPosition: "DL" },
  dt: { key: "DL", label: "DL", roomPosition: "DL" },
  dts: { key: "DL", label: "DL", roomPosition: "DL" },
  nt: { key: "DL", label: "DL", roomPosition: "DL" },
  idl: { key: "IDL", label: "IDL", roomPosition: "DL" },
  idls: { key: "IDL", label: "IDL", roomPosition: "DL" },
  di: { key: "IDL", label: "IDL", roomPosition: "DL" },
  interiordl: { key: "IDL", label: "IDL", roomPosition: "DL" },
  lb: { key: "LB", label: "LB", roomPosition: "LB" },
  lbs: { key: "LB", label: "LB", roomPosition: "LB" },
  ilb: { key: "LB", label: "LB", roomPosition: "LB" },
  mlb: { key: "LB", label: "LB", roomPosition: "LB" },
  linebacker: { key: "LB", label: "LB", roomPosition: "LB" },
  linebackers: { key: "LB", label: "LB", roomPosition: "LB" },
  cb: { key: "CB", label: "CB", roomPosition: "CB" },
  cbs: { key: "CB", label: "CB", roomPosition: "CB" },
  corner: { key: "CB", label: "CB", roomPosition: "CB" },
  corners: { key: "CB", label: "CB", roomPosition: "CB" },
  cornerback: { key: "CB", label: "CB", roomPosition: "CB" },
  cornerbacks: { key: "CB", label: "CB", roomPosition: "CB" },
  s: { key: "S", label: "S", roomPosition: "S" },
  saf: { key: "S", label: "S", roomPosition: "S" },
  fs: { key: "S", label: "S", roomPosition: "S" },
  ss: { key: "S", label: "S", roomPosition: "S" },
  safety: { key: "S", label: "S", roomPosition: "S" },
  safeties: { key: "S", label: "S", roomPosition: "S" },
  db: { key: "DB", label: "DB", roomPosition: "CB" },
  dbs: { key: "DB", label: "DB", roomPosition: "CB" },
  secondary: { key: "DB", label: "DB", roomPosition: "CB" },
  st: { key: "ST", label: "ST", roomPosition: "ST" },
  k: { key: "ST", label: "ST", roomPosition: "ST" },
  p: { key: "ST", label: "ST", roomPosition: "ST" },
  kicker: { key: "ST", label: "ST", roomPosition: "ST" },
  kickers: { key: "ST", label: "ST", roomPosition: "ST" },
  punter: { key: "ST", label: "ST", roomPosition: "ST" },
  punters: { key: "ST", label: "ST", roomPosition: "ST" },
  specialteams: { key: "ST", label: "ST", roomPosition: "ST" },
  specialists: { key: "ST", label: "ST", roomPosition: "ST" },
};

const COMPACT_TOKEN_LIST = Object.keys(EXACT_TAB_MAP).sort((a, b) => b.length - a.length);

export function normalizePositionTab(rawTitle: string): TabMapping | null {
  const trimmed = rawTitle.trim();
  if (!trimmed) return null;
  const compact = trimmed.toLowerCase().replace(/[^a-z0-9]/g, "");
  if (!compact) return null;
  if (Object.hasOwn(EXACT_TAB_MAP, compact)) return EXACT_TAB_MAP[compact];

  // Accept leading position tokens like "RB Targets", "EDGE - 2027", "OT Board"
  const firstWord = trimmed.split(/[\s\-_/|:()]+/)[0]?.toLowerCase().replace(/[^a-z0-9]/g, "") ?? "";
  if (firstWord && Object.hasOwn(EXACT_TAB_MAP, firstWord)) {
    return EXACT_TAB_MAP[firstWord];
  }

  for (const token of COMPACT_TOKEN_LIST) {
    if (token.length >= 2 && compact.startsWith(token)) {
      const rest = compact.slice(token.length);
      if (/^(targets?|board|portal|list|20\d{2})+$/.test(rest)) {
        return EXACT_TAB_MAP[token];
      }
    }
  }
  return null;
}

export function positionTabSortRank(key: string): number {
  const idx = (POSITION_TAB_ORDER as readonly string[]).indexOf(key.toUpperCase());
  return idx === -1 ? POSITION_TAB_ORDER.length : idx;
}

export function formatHeightInches(inches: number | null): string | null {
  if (inches == null || !Number.isFinite(inches) || inches <= 0) return null;
  const rounded = Math.round(inches);
  const feet = Math.floor(rounded / 12);
  const rem = rounded % 12;
  return `${feet}'${rem}"`;
}

const UW_CONNECTION_RE =
  /\b(uw|washington|husky|huskies|scottie|walters|wadood|fisch|offered|offer|followed|follow|visit|visiting|contact|target|zoom|call|talked)\b/i;

export function isUwConnection(notes: string): boolean {
  if (!notes || !notes.trim()) return false;
  return UW_CONNECTION_RE.test(notes);
}

const ENTERING_RE = /^(entering|entered|in\s+portal|portal|yes|true)$/i;

export function isEnteringPortal(status: string): boolean {
  const clean = status.trim();
  if (!clean) return false;
  return ENTERING_RE.test(clean);
}

const SUFFIX_RE = /\b(jr|sr|ii|iii|iv|v)\b/g;

export function normalizePersonName(name: string): string {
  return name
    .toLowerCase()
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/['’`´.]/g, "")
    .replace(/[^a-z0-9\s-]/g, " ")
    .replace(/-/g, " ")
    .replace(SUFFIX_RE, " ")
    .replace(/\s+/g, " ")
    .trim();
}

const SCHOOL_NOISE_RE = /\b(university|college|of|the)\b/g;

function normalizeSchoolToken(school: string): string {
  return school
    .toLowerCase()
    .replace(/&/g, "and")
    .replace(/[^a-z0-9\s]/g, " ")
    .replace(SCHOOL_NOISE_RE, " ")
    .replace(/\s+/g, " ")
    .trim();
}

export function matchTargetToArrival(
  target: Pick<PortalTarget, "name" | "team">,
  arrivals: Arrival[],
): Arrival | null {
  if (!arrivals.length) return null;
  const targetName = normalizePersonName(target.name);
  if (!targetName) return null;
  const matches = arrivals.filter((a) => normalizePersonName(a.name) === targetName);
  if (!matches.length) return null;
  if (matches.length === 1) return matches[0];
  const targetSchool = normalizeSchoolToken(target.team);
  const schoolMatch = matches.find((a) => {
    const arrivalSchool = normalizeSchoolToken(a.school);
    return (
      arrivalSchool === targetSchool ||
      arrivalSchool.includes(targetSchool) ||
      targetSchool.includes(arrivalSchool)
    );
  });
  return schoolMatch ?? matches[0];
}
