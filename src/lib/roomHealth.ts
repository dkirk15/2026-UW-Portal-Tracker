import { POSITIONS, type Arrival } from "./portal";
import type { project } from "./projection";
import { pffGradeFor, snapCount } from "./snaps";
import { room, SIGNEES, SQUAD } from "./squad";
import { statsFor } from "./stats";
import { isDepartureStatus, type StatusMap } from "./types";

export type PositionCode = (typeof POSITIONS)[number];
export type NeedLevel = "high" | "watch" | "stable";

export type RoomHealth = {
  position: PositionCode;
  back: number;
  waiting: number;
  gone: number;
  portalOut: number;
  incoming: number;
  total2026: number;
  experienceUnit: "starts" | "snaps" | null;
  experienceBack: number;
  experienceWaiting: number;
  experienceGone: number;
  avgReturningPff: number | null;
  needLevel: NeedLevel;
};

export type ProjectedUnitSummary = {
  returners: number;
  waitingCount: number;
  transfers: number;
  freshmen: number;
  openSpots: number;
  returningSnaps: number;
  totalSpots: number;
};

const SIGNEE_IDS = new Set(SIGNEES.map((player) => player.id));

export function buildRoomHealth(statuses: StatusMap, arrivals: Arrival[]): RoomHealth[] {
  return POSITIONS.map((position) => {
    const players = SQUAD.filter((player) => room(player.position) === position);
    let back = 0;
    let waiting = 0;
    let gone = 0;
    let portalOut = 0;
    let experienceBack = 0;
    let experienceWaiting = 0;
    let experienceGone = 0;
    let pffSum = 0;
    let pffCount = 0;

    const experienceUnit = position === "ST" ? null : position === "OL" ? "starts" : "snaps";

    for (const player of players) {
      const status = statuses[player.id] ?? "waiting";
      if (status === "back") back += 1;
      else if (status === "waiting") waiting += 1;
      else if (isDepartureStatus(status)) {
        gone += 1;
        if (status === "portal") portalOut += 1;
      }

      if (!player.chartName) continue;
      if (experienceUnit) {
        const amount = experienceUnit === "starts" ? statsFor(player.id)?.games_started : snapCount(player.id);
        if (amount != null) {
          if (status === "back") experienceBack += amount;
          else if (status === "waiting") experienceWaiting += amount;
          else if (isDepartureStatus(status)) experienceGone += amount;
        }
      }

      if (status === "back") {
        const grade = pffGradeFor(player.id);
        if (grade) {
          pffSum += grade.overall;
          pffCount += 1;
        }
      }
    }

    const incoming = arrivals.filter((player) => player.position === position).length;
    const needLevel: NeedLevel =
      (gone >= 2 && incoming === 0) || (experienceGone > experienceBack && experienceGone > 0 && incoming === 0)
        ? "high"
        : waiting >= 2 || portalOut > incoming
          ? "watch"
          : "stable";

    return {
      position,
      back,
      waiting,
      gone,
      portalOut,
      incoming,
      total2026: players.length,
      experienceUnit,
      experienceBack,
      experienceWaiting,
      experienceGone,
      avgReturningPff: pffCount > 0 ? Math.round((pffSum / pffCount) * 10) / 10 : null,
      needLevel,
    };
  });
}

export function summarizeProjectedUnit(
  rooms: ReturnType<typeof project>,
  unitPositions: readonly PositionCode[],
  statuses: StatusMap,
): ProjectedUnitSummary {
  const allowed = new Set<string>(unitPositions);
  let returners = 0;
  let waitingCount = 0;
  let transfers = 0;
  let freshmen = 0;
  let openSpots = 0;
  let returningSnaps = 0;
  let totalSpots = 0;

  for (const roomEntry of rooms) {
    if (!allowed.has(roomEntry.position)) continue;
    for (const spot of roomEntry.spots) {
      totalSpots += 1;
      const selected = spot.selected;
      if (!selected) {
        openSpots += 1;
        continue;
      }
      if (selected.id.startsWith("transfer-")) {
        transfers += 1;
      } else if (SIGNEE_IDS.has(selected.id)) {
        freshmen += 1;
      } else {
        const status = statuses[selected.id] ?? "waiting";
        if (status === "back") {
          returners += 1;
          returningSnaps += snapCount(selected.id) ?? 0;
        } else {
          waitingCount += 1;
        }
      }
    }
  }

  return {
    returners,
    waitingCount,
    transfers,
    freshmen,
    openSpots,
    returningSnaps,
    totalSpots,
  };
}

export function unitForRoom(position: PositionCode): "offense" | "defense" | "specialists" {
  if (position === "ST") return "specialists";
  if (position === "QB" || position === "RB" || position === "WR" || position === "TE" || position === "OL") {
    return "offense";
  }
  return "defense";
}
