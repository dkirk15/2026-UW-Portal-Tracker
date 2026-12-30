import { sql } from "./db";
import { fetchGoogleSheetsWorkbook, isGoogleSheetsConfigured } from "./googleSheets";
import { DEFAULT_MAX_LIVE_TEAM_FETCHES, enrichTargetsWithPff, type PffCacheAdapter } from "./pffEnricher";
import type { TargetsPayload, TargetsSyncMeta } from "./targets";
import { buildSeedTargetsPayload } from "./targetsSeed";

export class TargetsError extends Error {
  constructor(message: string, readonly status = 400) {
    super(message);
  }
}

type StateRow = {
  payload: TargetsPayload | null;
  sync_meta: TargetsSyncMeta | null;
};

type CacheRow = {
  fetched_at: Date | string;
  data: unknown;
};

function envAttribution(env: Record<string, unknown>): string | null {
  return typeof env.TARGETS_ATTRIBUTION === "string" && env.TARGETS_ATTRIBUTION.trim()
    ? env.TARGETS_ATTRIBUTION.trim()
    : null;
}

function pgCacheAdapter(): PffCacheAdapter {
  return {
    async get(key) {
      const [row] = await sql<CacheRow>(
        "select fetched_at, data from pff_team_cache where team_slug = $1",
        [key],
      );
      if (!row) return null;
      const fetchedAt =
        row.fetched_at instanceof Date ? row.fetched_at.toISOString() : String(row.fetched_at);
      return { fetchedAt, data: row.data };
    },
    async set(key, fetchedAt, data) {
      await sql(
        `insert into pff_team_cache (team_slug, fetched_at, data)
         values ($1, $2, $3::jsonb)
         on conflict (team_slug) do update set fetched_at = excluded.fetched_at, data = excluded.data`,
        [key, fetchedAt, JSON.stringify(data)],
      );
    },
  };
}

function countPlayers(payload: TargetsPayload): number {
  return payload.boards.reduce((sum, b) => sum + b.players.length, 0);
}

function defaultMeta(env: Record<string, unknown>, payload: TargetsPayload | null): TargetsSyncMeta {
  const effective = payload ?? buildSeedTargetsPayload(env);
  return {
    source: effective.source,
    configured: isGoogleSheetsConfigured(env),
    spreadsheetTitle: null,
    attribution: effective.attribution ?? envAttribution(env),
    syncedAt: effective.syncedAt,
    lastAttemptAt: null,
    lastError: null,
    pffReport: null,
    tabCount: effective.boards.length,
    playerCount: countPlayers(effective),
  };
}

async function readState(): Promise<{ payload: TargetsPayload | null; meta: TargetsSyncMeta | null }> {
  const [row] = await sql<StateRow>("select payload, sync_meta from targets_state where id = 1");
  return { payload: row?.payload ?? null, meta: row?.sync_meta ?? null };
}

export async function getTargetsPayload(env: Record<string, unknown> = process.env): Promise<TargetsPayload> {
  const { payload } = await readState();
  if (payload) {
    return { ...payload, attribution: payload.attribution ?? envAttribution(env) };
  }
  return buildSeedTargetsPayload(env);
}

export async function getTargetsSyncMeta(env: Record<string, unknown> = process.env): Promise<TargetsSyncMeta> {
  const { payload, meta } = await readState();
  const base = meta ?? defaultMeta(env, payload);
  return { ...base, configured: isGoogleSheetsConfigured(env) };
}

async function recordFailure(env: Record<string, unknown>, message: string) {
  const { payload, meta } = await readState();
  const base = meta ?? defaultMeta(env, payload);
  const nowIso = new Date().toISOString();
  const nextMeta: TargetsSyncMeta = {
    ...base,
    configured: isGoogleSheetsConfigured(env),
    lastAttemptAt: nowIso,
    lastError: message.slice(0, 400),
  };
  await sql(
    `insert into targets_state (id, payload, sync_meta, updated_at)
     values (1, $1::jsonb, $2::jsonb, $3)
     on conflict (id) do update set sync_meta = excluded.sync_meta, updated_at = excluded.updated_at`,
    [payload ? JSON.stringify(payload) : null, JSON.stringify(nextMeta), nowIso],
  );
}

export async function syncTargets(
  env: Record<string, unknown> = process.env,
  options: { refreshPff?: boolean; dryRun?: boolean } = {},
): Promise<{ payload: TargetsPayload; meta: TargetsSyncMeta }> {
  if (!isGoogleSheetsConfigured(env)) {
    throw new TargetsError(
      "Google Sheets sync is not configured. Set GOOGLE_SHEETS_SPREADSHEET_ID and GOOGLE_SHEETS_API_KEY.",
      400,
    );
  }
  const nowIso = new Date().toISOString();
  let workbook;
  try {
    workbook = await fetchGoogleSheetsWorkbook(env);
  } catch (cause) {
    const message = cause instanceof Error ? cause.message : "Could not read Google Sheet.";
    if (!options.dryRun) await recordFailure(env, message);
    throw new TargetsError(message, 502);
  }

  const rawCount = workbook.boards.reduce((sum, b) => sum + b.players.length, 0);
  if (rawCount === 0) {
    const message = "Google Sheet returned 0 valid targets. Previous live targets were preserved.";
    if (!options.dryRun) await recordFailure(env, message);
    throw new TargetsError(message, 422);
  }

  const enriched = await enrichTargetsWithPff(workbook.boards, pgCacheAdapter(), {
    refreshPff: options.refreshPff,
    maxLiveTeamFetches: DEFAULT_MAX_LIVE_TEAM_FETCHES,
  });

  const payload: TargetsPayload = {
    source: "google_sheets",
    attribution: workbook.attributionFromSheet ?? envAttribution(env),
    syncedAt: nowIso,
    boards: enriched.boards,
    pffPendingTeams: enriched.report.pendingTeams,
  };

  const meta: TargetsSyncMeta = {
    source: "google_sheets",
    configured: true,
    spreadsheetTitle: workbook.title,
    attribution: payload.attribution,
    syncedAt: nowIso,
    lastAttemptAt: nowIso,
    lastError: null,
    pffReport: enriched.report,
    tabCount: enriched.boards.length,
    playerCount: enriched.report.totalPlayers,
  };

  if (!options.dryRun) {
    await sql(
      `insert into targets_state (id, payload, sync_meta, updated_at)
       values (1, $1::jsonb, $2::jsonb, $3)
       on conflict (id) do update set payload = excluded.payload, sync_meta = excluded.sync_meta, updated_at = excluded.updated_at`,
      [JSON.stringify(payload), JSON.stringify(meta), nowIso],
    );
  }

  return { payload, meta };
}
