export const STATUSES = ["back", "waiting", "gone", "unmarked"] as const;
export type Status = (typeof STATUSES)[number];

export const UNITS = ["offense", "defense", "specialists"] as const;
export type Unit = (typeof UNITS)[number];

export type Role = "starter" | "co-starter" | "backup" | "note";

export type Player = {
  id: string;
  name: string;
  classYear: string;
  height: string;
  weight: number | null;
  hometown: string;
  initialStatus: Status;
  note?: string;
};

export type Appearance = {
  id: string;
  playerId: string;
  unit: Unit;
  group: string;
  groupLabel: string;
  number: string;
  role: Role;
  orAfter: boolean;
  order: number;
};

export type StatusMap = Record<string, Status>;

export type StatusCounts = Record<Status, number>;

export type UnitSummary = {
  unit: Unit;
  players: number;
  startersBack: number;
  counts: StatusCounts;
};

export type Summary = {
  returningStarters: number;
  uniquePlayers: number;
  counts: StatusCounts;
  units: UnitSummary[];
};

export function isStatus(value: unknown): value is Status {
  return typeof value === "string" && (STATUSES as readonly string[]).includes(value);
}

export function isStarterRole(role: Role): boolean {
  return role === "starter" || role === "co-starter" || role === "note";
}
