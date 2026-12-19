import { initialStatusMap, PLAYERS, PLAYER_BY_ID } from "./roster";
import { sql } from "./db";
import { SEEDED_GRADUATING_IDS } from "./statusMeta";
import { summarize } from "./summary";
import { isStatus, type Status, type StatusMap } from "./types";

const SEEDED_GRADUATING = new Set<string>(SEEDED_GRADUATING_IDS);

export function normalizeDbStatus(playerId: string, raw: string): Status | null {
  if (isStatus(raw)) return raw;
  if (raw !== "gone") return null;
  return SEEDED_GRADUATING.has(playerId) ? "graduating" : "unmarked";
}

type StatusRow = { player_id: string; status: string };
type MetaRow = { updated_at: Date | string };

async function ensureSeeded(): Promise<void> {
  const existing = await sql<{ player_id: string }>("select player_id from player_status");
  const have = new Set(existing.map((row) => row.player_id));
  for (const player of PLAYERS) {
    if (have.has(player.id)) continue;
    await sql(
      "insert into player_status (player_id, status) values ($1, $2) on conflict (player_id) do nothing",
      [player.id, player.initialStatus],
    );
  }
  await sql("insert into tracker_meta (id, updated_at) values (1, now()) on conflict (id) do nothing");
}

async function readStatuses(): Promise<StatusMap> {
  const rows = await sql<StatusRow>("select player_id, status from player_status");
  const statuses = initialStatusMap();
  for (const row of rows) {
    const normalized = normalizeDbStatus(row.player_id, row.status);
    if (PLAYER_BY_ID.has(row.player_id) && normalized) {
      statuses[row.player_id] = normalized;
    }
  }
  return statuses;
}

async function readUpdatedAt(): Promise<string> {
  const rows = await sql<MetaRow>("select updated_at from tracker_meta where id = 1");
  const value = rows[0]?.updated_at;
  if (!value) return new Date().toISOString();
  return value instanceof Date ? value.toISOString() : new Date(value).toISOString();
}

async function touch(): Promise<string> {
  const rows = await sql<MetaRow>(
    "update tracker_meta set updated_at = now() where id = 1 returning updated_at",
  );
  const value = rows[0]?.updated_at;
  if (!value) return new Date().toISOString();
  return value instanceof Date ? value.toISOString() : new Date(value).toISOString();
}

export async function getTracker() {
  await ensureSeeded();
  const statuses = await readStatuses();
  return {
    updatedAt: await readUpdatedAt(),
    statuses,
    summary: summarize(statuses),
  };
}

export async function setPlayerStatus(playerId: string, status: Status) {
  if (!PLAYER_BY_ID.has(playerId)) {
    return { ok: false as const, error: "Unknown player" };
  }
  await ensureSeeded();
  await sql(
    `insert into player_status (player_id, status, updated_at)
     values ($1, $2, now())
     on conflict (player_id) do update set status = excluded.status, updated_at = now()`,
    [playerId, status],
  );
  const updatedAt = await touch();
  const statuses = await readStatuses();
  return {
    ok: true as const,
    updatedAt,
    statuses,
    summary: summarize(statuses),
  };
}

export async function resetTracker() {
  await ensureSeeded();
  for (const player of PLAYERS) {
    await sql(
      `insert into player_status (player_id, status, updated_at)
       values ($1, $2, now())
       on conflict (player_id) do update set status = excluded.status, updated_at = now()`,
      [player.id, player.initialStatus],
    );
  }
  const updatedAt = await touch();
  const statuses = initialStatusMap();
  return {
    updatedAt,
    statuses,
    summary: summarize(statuses),
  };
}
