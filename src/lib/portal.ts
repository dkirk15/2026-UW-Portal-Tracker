import { SQUAD, room } from "./squad";
import { isDepartureStatus, type StatusMap } from "./types";

export const SEASON = 2027;
export const POSITIONS = ["QB", "RB", "WR", "TE", "OL", "EDGE", "DL", "LB", "CB", "S", "ST"] as const;
export const STAGES = ["Committed", "Signed", "Enrolled"] as const;
type Position = (typeof POSITIONS)[number];
export type Arrival = {
  id: number;
  revision: number;
  name: string;
  school: string;
  position: Position;
  stage: (typeof STAGES)[number];
  announced: string;
  source: string;
};

export function parseArrival(input: Record<string, unknown>): Omit<Arrival, "id" | "revision"> | null {
  const clean = (value: unknown) => typeof value === "string" ? value.trim().replace(/\s+/g, " ") : "";
  const name = clean(input.name);
  const school = clean(input.school);
  const position = POSITIONS.find((value) => value === input.position);
  const stage = STAGES.find((value) => value === input.stage);
  const announced = clean(input.announced);
  const source = clean(input.source);
  if (!name || !school || name.length > 100 || school.length > 100 || !position || !stage) return null;
  if (!/^\d{4}-\d{2}-\d{2}$/.test(announced) || !Number.isFinite(Date.parse(announced)) ||
      new Date(announced).toISOString().slice(0, 10) !== announced) return null;
  if (source.length > 2048 || !URL.canParse(source)) return null;
  const url = new URL(source);
  if (url.protocol !== "https:" || url.username || url.password) return null;
  return { name, school, position, stage, announced, source: url.href };
}

const roster = SQUAD.map(({ id, name, position }) => ({ id, name, position: room(position) }));

export function portalBoard(statuses: StatusMap, arrivals: Arrival[]) {
  const outgoing = roster.filter(({ id }) => statuses[id] === "portal");
  const rooms = POSITIONS.map((position) => {
    const players = roster.filter((player) => player.position === position);
    return {
      position,
      back: players.filter(({ id }) => statuses[id] === "back").length,
      waiting: players.filter(({ id }) => statuses[id] === "waiting").length,
      unmarked: players.filter(({ id }) => statuses[id] === "unmarked").length,
      gone: players.filter(({ id }) => isDepartureStatus(statuses[id])).length,
      incoming: arrivals.filter((player) => player.position === position).length,
    };
  });
  return { rooms, outgoing, net: arrivals.length - outgoing.length };
}
