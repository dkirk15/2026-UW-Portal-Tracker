import { authenticate, canSyncTargets } from "../src/lib/editor";
import { fetchGoogleSheetsWorkbook, isGoogleSheetsConfigured } from "../src/lib/googleSheets";
import { DEFAULT_MAX_LIVE_TEAM_FETCHES, enrichTargetsWithPff, type PffCacheAdapter } from "../src/lib/pffEnricher";
import type { TargetsPayload, TargetsSyncMeta } from "../src/lib/targets";
import { buildSeedTargetsPayload } from "../src/lib/targetsSeed";
import { Invalid, json, type Bindings } from "./tracker";

type TargetsStateRow = {
  payload: string;
  sync_meta: string;
  updated_at: string;
};

type PffCacheRow = {
  fetched_at: string;
  data: string;
};

function envAttribution(env: Bindings): string | null {
  return typeof env.TARGETS_ATTRIBUTION === "string" && env.TARGETS_ATTRIBUTION.trim()
    ? env.TARGETS_ATTRIBUTION.trim()
    : null;
}

export async function ensureTargetsTables(db: Bindings["DB"]) {
  await db.batch([
    db.prepare(`CREATE TABLE IF NOT EXISTS targets_state (
      id INTEGER PRIMARY KEY,
      payload TEXT NOT NULL,
      sync_meta TEXT NOT NULL,
      updated_at TEXT NOT NULL
    )`),
    db.prepare(`CREATE TABLE IF NOT EXISTS pff_team_cache (
      team_slug TEXT PRIMARY KEY,
      fetched_at TEXT NOT NULL,
      data TEXT NOT NULL
    )`),
  ]);
}

function d1CacheAdapter(db: Bindings["DB"]): PffCacheAdapter {
  return {
    async get(key) {
      const row = await db
        .prepare("SELECT fetched_at, data FROM pff_team_cache WHERE team_slug=?")
        .bind(key)
        .first<PffCacheRow>();
      if (!row) return null;
      try {
        return { fetchedAt: row.fetched_at, data: JSON.parse(row.data) };
      } catch {
        return null;
      }
    },
    async set(key, fetchedAt, data) {
      await db
        .prepare(
          `INSERT INTO pff_team_cache (team_slug, fetched_at, data)
           VALUES (?, ?, ?)
           ON CONFLICT(team_slug) DO UPDATE SET fetched_at=excluded.fetched_at, data=excluded.data`,
        )
        .bind(key, fetchedAt, JSON.stringify(data))
        .run();
    },
  };
}

function countPlayers(payload: TargetsPayload): number {
  return payload.boards.reduce((sum, b) => sum + b.players.length, 0);
}

async function readState(db: Bindings["DB"]): Promise<{ payload: TargetsPayload | null; meta: TargetsSyncMeta | null }> {
  await ensureTargetsTables(db);
  const row = await db
    .prepare("SELECT payload, sync_meta, updated_at FROM targets_state WHERE id=1")
    .first<TargetsStateRow>();
  if (!row) return { payload: null, meta: null };
  let payload: TargetsPayload | null = null;
  let meta: TargetsSyncMeta | null = null;
  if (row.payload && row.payload.trim()) {
    try {
      payload = JSON.parse(row.payload) as TargetsPayload;
    } catch {
      payload = null;
    }
  }
  if (row.sync_meta && row.sync_meta.trim()) {
    try {
      meta = JSON.parse(row.sync_meta) as TargetsSyncMeta;
    } catch {
      meta = null;
    }
  }
  return { payload, meta };
}

function defaultMeta(env: Bindings, payload: TargetsPayload | null): TargetsSyncMeta {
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

async function recordSyncFailure(db: Bindings["DB"], env: Bindings, message: string) {
  const { payload, meta } = await readState(db);
  const baseMeta = meta ?? defaultMeta(env, payload);
  const nextMeta: TargetsSyncMeta = {
    ...baseMeta,
    configured: isGoogleSheetsConfigured(env),
    lastAttemptAt: new Date().toISOString(),
    lastError: message.slice(0, 400),
  };
  await db
    .prepare(
      `INSERT INTO targets_state (id, payload, sync_meta, updated_at)
       VALUES (1, ?, ?, ?)
       ON CONFLICT(id) DO UPDATE SET sync_meta=excluded.sync_meta, updated_at=excluded.updated_at`,
    )
    .bind(payload ? JSON.stringify(payload) : "", JSON.stringify(nextMeta), nextMeta.lastAttemptAt!)
    .run();
  return nextMeta;
}

export async function runTargetsSync(
  env: Bindings,
  options: { refreshPff?: boolean; dryRun?: boolean; maxLiveTeamFetches?: number } = {},
): Promise<{ payload: TargetsPayload; meta: TargetsSyncMeta }> {
  if (!isGoogleSheetsConfigured(env)) {
    throw new Invalid(
      "Google Sheets sync is not configured. Set GOOGLE_SHEETS_SPREADSHEET_ID and GOOGLE_SHEETS_API_KEY.",
      400,
    );
  }
  const nowIso = new Date().toISOString();
  await ensureTargetsTables(env.DB);
  let workbook;
  try {
    workbook = await fetchGoogleSheetsWorkbook(env);
  } catch (cause) {
    const message = cause instanceof Error ? cause.message : "Could not read Google Sheet.";
    if (!options.dryRun) await recordSyncFailure(env.DB, env, message);
    throw new Invalid(message, 502);
  }

  const rawCount = workbook.boards.reduce((sum, b) => sum + b.players.length, 0);
  if (rawCount === 0) {
    const message = "Google Sheet returned 0 valid targets. Previous live targets were preserved.";
    if (!options.dryRun) await recordSyncFailure(env.DB, env, message);
    throw new Invalid(message, 422);
  }

  const enriched = await enrichTargetsWithPff(workbook.boards, d1CacheAdapter(env.DB), {
    refreshPff: options.refreshPff,
    maxLiveTeamFetches: options.maxLiveTeamFetches ?? DEFAULT_MAX_LIVE_TEAM_FETCHES,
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
    await env.DB.prepare(
      `INSERT INTO targets_state (id, payload, sync_meta, updated_at)
       VALUES (1, ?, ?, ?)
       ON CONFLICT(id) DO UPDATE SET payload=excluded.payload, sync_meta=excluded.sync_meta, updated_at=excluded.updated_at`,
    )
      .bind(JSON.stringify(payload), JSON.stringify(meta), nowIso)
      .run();
  }

  return { payload, meta };
}

export async function runScheduledTargetsSync(env: Bindings): Promise<void> {
  if (env.CRON_TARGETS_SYNC_DISABLED === "true") {
    console.info("Scheduled targets sync skipped: CRON_TARGETS_SYNC_DISABLED is true.");
    return;
  }
  if (!isGoogleSheetsConfigured(env)) {
    return;
  }
  try {
    const result = await runTargetsSync(env, { refreshPff: false });
    console.info(
      `Scheduled targets sync ok: ${result.meta.playerCount} targets across ${result.meta.tabCount} tabs (${result.meta.pffReport?.matchedPlayers ?? 0} PFF matched)`,
    );
  } catch (cause) {
    console.error("Scheduled targets sync failed:", cause instanceof Error ? cause.message : cause);
  }
}

export async function handleTargetsRequest(request: Request, env: Bindings, path: string): Promise<Response> {
  if (path === "/api/targets") {
    if (request.method !== "GET") throw new Invalid("Method not allowed.", 405);
    const { payload } = await readState(env.DB);
    if (payload) {
      const effectiveAttr = payload.attribution ?? envAttribution(env);
      return json({ ...payload, attribution: effectiveAttr });
    }
    return json(buildSeedTargetsPayload(env));
  }

  if (path === "/api/targets/sync") {
    const editor = authenticate(request, env);
    const cron =
      request.method === "POST" &&
      Boolean(authenticate(request, { PORTAL_OWNER_KEY: env.CRON_SECRET }));
    if (request.method === "GET") {
      if (!canSyncTargets(editor)) return json({ error: "Sign in to view targets sync status." }, 403);
      const { payload, meta } = await readState(env.DB);
      const base = meta ?? defaultMeta(env, payload);
      return json({ ...base, configured: isGoogleSheetsConfigured(env) });
    }
    if (request.method === "POST") {
      if (!canSyncTargets(editor) && !cron) return json({ error: "Sign in to sync portal targets." }, 403);
      const body = (await request.json().catch(() => ({}))) as Record<string, unknown> | null;
      if (body && (typeof body !== "object" || Array.isArray(body))) {
        throw new Invalid("Expected a JSON object.");
      }
      const refreshPff = body?.refreshPff === true;
      const dryRun = body?.dryRun === true;
      const result = await runTargetsSync(env, { refreshPff, dryRun });
      return json({ ok: true, dryRun, payload: result.payload, meta: result.meta });
    }
    throw new Invalid("Method not allowed.", 405);
  }

  return json({ error: "Not found" }, 404);
}
