import snapSeason from "../data/uw-2026-snap-counts.json";
import { PLAYERS } from "./roster";
import type { StatusMap } from "./types";

type OffenseBreakdown = {
  pass: number;
  run: number;
  receiving_route: number;
  pass_block: number;
  run_block: number;
};

type DefenseBreakdown = {
  run_defense: number;
  pass_rush: number;
  coverage: number;
};

export type PffGradeType = "OFF" | "DEF" | "FG/XP" | "PUNT";

export type PffGrade = {
  overall: number;
  type: PffGradeType;
  position: string;
  rank: number | null;
  total: number | null;
};

type SnapRow = {
  name: string;
  offense_snaps: number | null;
  defense_snaps: number | null;
  special_teams_snaps: number | null;
  offense_snap_breakdown?: OffenseBreakdown | null;
  defense_snap_breakdown?: DefenseBreakdown | null;
  pff_grade?: PffGrade | null;
  verified: boolean;
  notes: string[];
};

export type PlayerSnaps = SnapRow & { playerId: string };

const SNAP_NAME_TO_ID: Record<string, string> = {
  "Demond Williams Jr.": "demond-williams-jr",
  "Elijah Brown": "elijah-brown",
  "Jayden Limar": "jayden-limar",
  "Brian Bonner Jr.": "brian-bonner-jr",
  "Trey Cooley": "trey-cooley",
  "Chris Lawson": "chris-lawson",
  "Justice Williams": "justice-williams",
  "Jordan Clay": "jordan-clay",
  "Dezmen Roebuck": "dezmen-roebuck",
  "Mason James": "mason-james",
  "Rashid Williams": "rashid-williams",
  "Trez Davis": "trez-davis",
  "Decker DeGraaf": "decker-degraaf",
  "Baron Naone": "baron-naone",
  "Kade Eldridge": "kade-eldridge",
  "Kodi Greene": "kodi-greene",
  "Soane Faasolo": "soane-faasolo",
  "John Mills": "john-mills",
  "Geirean Hatchett": "geirean-hatchett",
  "Kolt Dieterich": "kolt-dieterich",
  "Champ Taulealea": "champ-taulealea",
  "Drew Azzopardi": "drew-azzopardi",
  "Justin Hylkema": "justin-hylkema",
  "Jacob Lane": "jacob-lane",
  "Logan George": "logan-george",
  "Isaiah Ward": "isaiah-ward",
  "Ramzak Fruean": "ramzak-fruean",
  "Elinneus Davis": "elinneus-davis",
  "Kai McClendon": "kai-mcclendon",
  "Darin Conley": "darin-conley",
  "DeSean Watts": "desean-watts",
  "Zaydrius Rainey-Sale": "zaydrius-rainey-sale",
  "Xe'Ree Alexander": "xeree-alexander",
  "Jacob Manu": "jacob-manu",
  "Buddah Al-Uqdah": "buddah-al-uqdah",
  "Rahshawn Clark": "rahshawn-clark",
  "Jeron Jones": "jeron-jones",
  "Dylan Robinson": "dylan-robinson",
  "Emmanuel Karnley": "emmanuel-karnley",
  "Elias Johnson": "elias-johnson",
  "Rylon Dillard-Allen": "rylon-dillard-allen",
  "Gavin Day": "gavin-day",
  "Alex McLaughlin": "alex-mclaughlin",
  "Rahim Wright Jr.": "rahim-wright-jr",
  "Derek Colman-Brusa (DCB)": "dcb",
  "Tyler Robles": "tyler-robles",
  "Hunter Green": "hunter-green",
  "Luke Dunne": "luke-dunne",
  "Ryan Kean": "ryan-kean",
  "Elijah Durr": "elijah-durr",
};

function buildSnaps(): Map<string, PlayerSnaps> {
  const map = new Map<string, PlayerSnaps>();
  for (const row of snapSeason.players as SnapRow[]) {
    const playerId = SNAP_NAME_TO_ID[row.name];
    if (!playerId || map.has(playerId)) continue;
    map.set(playerId, { ...row, playerId });
  }
  return map;
}

export const SNAPS_BY_ID = buildSnaps();

export const LISTED_OFFENSE_SNAPS = [...SNAPS_BY_ID.values()].reduce(
  (sum, row) => sum + (row.offense_snaps ?? 0),
  0,
);

export const LISTED_DEFENSE_SNAPS = [...SNAPS_BY_ID.values()].reduce(
  (sum, row) => sum + (row.defense_snaps ?? 0),
  0,
);

export function snapsFor(playerId: string): PlayerSnaps | undefined {
  return SNAPS_BY_ID.get(playerId);
}

export function snapCount(playerId: string): number | null {
  const snaps = SNAPS_BY_ID.get(playerId);
  if (!snaps || !snaps.verified) return null;
  if (snaps.offense_snaps != null) return snaps.offense_snaps;
  if (snaps.defense_snaps != null) return snaps.defense_snaps;
  return null;
}

export function snapLabel(playerId: string): string {
  const count = snapCount(playerId);
  if (count == null) return "Snaps —";
  const snaps = SNAPS_BY_ID.get(playerId);
  const phase = snaps?.offense_snaps != null ? "off" : "def";
  return `${count.toLocaleString("en-US")} ${phase} snaps`;
}

export function returningSnaps(statuses: StatusMap) {
  let offense = 0;
  let defense = 0;
  let waitingOffense = 0;
  let waitingDefense = 0;
  for (const player of PLAYERS) {
    const snaps = SNAPS_BY_ID.get(player.id);
    if (!snaps?.verified) continue;
    const status = statuses[player.id] ?? "waiting";
    if (status === "back") {
      offense += snaps.offense_snaps ?? 0;
      defense += snaps.defense_snaps ?? 0;
    } else if (status === "waiting") {
      waitingOffense += snaps.offense_snaps ?? 0;
      waitingDefense += snaps.defense_snaps ?? 0;
    }
  }
  return {
    offense,
    defense,
    waitingOffense,
    waitingDefense,
    offenseListed: LISTED_OFFENSE_SNAPS,
    defenseListed: LISTED_DEFENSE_SNAPS,
  };
}

export function missingSnapPlayers(): string[] {
  return PLAYERS.filter((player) => !SNAPS_BY_ID.has(player.id)).map((player) => player.id);
}

export function pffGradeFor(playerId: string): PffGrade | null {
  return SNAPS_BY_ID.get(playerId)?.pff_grade ?? null;
}

export function formatPffGrade(grade: number): string {
  return grade.toFixed(1);
}

export function pffRankOrdinal(rank: number): string {
  const mod100 = rank % 100;
  if (mod100 >= 11 && mod100 <= 13) return `${rank}th`;
  switch (rank % 10) {
    case 1:
      return `${rank}st`;
    case 2:
      return `${rank}nd`;
    case 3:
      return `${rank}rd`;
    default:
      return `${rank}th`;
  }
}

export function pffRankFull(grade: PffGrade): string {
  if (grade.rank != null && grade.total != null) {
    return `${pffRankOrdinal(grade.rank)} of ${grade.total.toLocaleString("en-US")} ${grade.position}`;
  }
  return "Unranked (<25% snaps)";
}

export function pffCompactLabel(playerId: string): string | null {
  const grade = pffGradeFor(playerId);
  if (!grade) return null;
  const phase = grade.type === "FG/XP" || grade.type === "PUNT" ? ` ${grade.type}` : "";
  const rank = grade.rank != null && grade.total != null ? ` (#${grade.rank}/${grade.total})` : "";
  return `PFF ${formatPffGrade(grade.overall)}${phase}${rank}`;
}

export function pffDetailLabel(playerId: string): string | null {
  const grade = pffGradeFor(playerId);
  if (!grade) return null;
  const phase = grade.type === "FG/XP" || grade.type === "PUNT" ? ` ${grade.type}` : "";
  const rank =
    grade.rank != null && grade.total != null
      ? ` (#${grade.rank} of ${grade.total.toLocaleString("en-US")} ${grade.position})`
      : "";
  return `PFF ${formatPffGrade(grade.overall)}${phase}${rank}`;
}
