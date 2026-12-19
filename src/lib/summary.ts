import { APPEARANCES, PLAYERS } from "./roster";
import {
  isStarterRole,
  type Status,
  type StatusCounts,
  type StatusMap,
  type Summary,
  type Unit,
  UNITS,
} from "./types";

function emptyCounts(): StatusCounts {
  return { back: 0, waiting: 0, graduating: 0, draft: 0, portal: 0, unmarked: 0 };
}

export function goneTotal(counts: StatusCounts): number {
  return counts.graduating + counts.draft + counts.portal;
}

export function statusOf(statuses: StatusMap, playerId: string): Status {
  return statuses[playerId] ?? "unmarked";
}

export function summarize(statuses: StatusMap): Summary {
  const counts = emptyCounts();
  const starterIds = new Set(
    APPEARANCES.filter((item) => isStarterRole(item.role)).map((item) => item.playerId),
  );

  for (const player of PLAYERS) {
    counts[statusOf(statuses, player.id)] += 1;
  }

  const returningStarters = PLAYERS.filter(
    (player) => starterIds.has(player.id) && statusOf(statuses, player.id) === "back",
  ).length;

  const units = UNITS.map((unit) => summarizeUnit(unit, statuses));

  return {
    returningStarters,
    uniquePlayers: PLAYERS.length,
    counts,
    goneTotal: goneTotal(counts),
    units,
  };
}

function summarizeUnit(unit: Unit, statuses: StatusMap) {
  const appearances = APPEARANCES.filter((item) => item.unit === unit);
  const playerIds = [...new Set(appearances.map((item) => item.playerId))];
  const starterIds = new Set(
    appearances.filter((item) => isStarterRole(item.role)).map((item) => item.playerId),
  );
  const counts = emptyCounts();
  for (const playerId of playerIds) {
    counts[statusOf(statuses, playerId)] += 1;
  }
  return {
    unit,
    players: playerIds.length,
    startersBack: playerIds.filter(
      (playerId) => starterIds.has(playerId) && statusOf(statuses, playerId) === "back",
    ).length,
    counts,
  };
}

export function roleLabel(role: string, orAfter: boolean): string {
  const base =
    role === "co-starter" ? "Co-starter" : role === "note" ? "Note" : role === "starter" ? "Starter" : "Backup";
  return orAfter ? `${base} · OR` : base;
}
