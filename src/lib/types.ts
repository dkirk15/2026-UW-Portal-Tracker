export const STATUSES = ["back", "waiting", "graduating", "draft", "portal", "unmarked"] as const;
export type Status = (typeof STATUSES)[number];

export const DEPARTURE_STATUSES = ["graduating", "draft", "portal"] as const;
export type DepartureStatus = (typeof DEPARTURE_STATUSES)[number];

export type StatusFilter = Status | "all" | "gone";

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
  goneTotal: number;
  units: UnitSummary[];
};

export function isStatus(value: unknown): value is Status {
  return typeof value === "string" && (STATUSES as readonly string[]).includes(value);
}

export function isDepartureStatus(status: Status): status is DepartureStatus {
  return status === "graduating" || status === "draft" || status === "portal";
}

export function isStarterRole(role: Role): boolean {
  return role === "starter" || role === "co-starter" || role === "note";
}
