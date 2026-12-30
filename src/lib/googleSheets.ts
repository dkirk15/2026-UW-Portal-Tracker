import { positionTabSortRank, type TargetPositionBoard } from "./targets";
import { isInfoTab, isTargetPositionTab, parseInfoTab, parseTargetSheetTab } from "./targetsParser";

export type GoogleSheetWorkbook = {
  title: string;
  attributionFromSheet: string | null;
  boards: TargetPositionBoard[];
};

const SPREADSHEET_ID_RE = /^[A-Za-z0-9_-]{10,120}$/;

function readEnv(env: Record<string, unknown>, key: string): string {
  const val = env[key];
  return typeof val === "string" ? val.trim() : "";
}

export function isGoogleSheetsConfigured(env: Record<string, unknown>): boolean {
  const id = readEnv(env, "GOOGLE_SHEETS_SPREADSHEET_ID");
  const apiKey = readEnv(env, "GOOGLE_SHEETS_API_KEY");
  return SPREADSHEET_ID_RE.test(id) && apiKey.length >= 10;
}

function quoteSheetRange(title: string): string {
  const escaped = title.replace(/'/g, "''");
  return `'${escaped}'!A1:Z250`;
}

export async function fetchGoogleSheetsWorkbook(
  env: Record<string, unknown>,
  fetcher: typeof fetch = fetch,
): Promise<GoogleSheetWorkbook> {
  const spreadsheetId = readEnv(env, "GOOGLE_SHEETS_SPREADSHEET_ID");
  const apiKey = readEnv(env, "GOOGLE_SHEETS_API_KEY");
  if (!SPREADSHEET_ID_RE.test(spreadsheetId) || !apiKey) {
    throw new Error("Google Sheets sync is not configured. Set GOOGLE_SHEETS_SPREADSHEET_ID and GOOGLE_SHEETS_API_KEY.");
  }

  const metaUrl =
    `https://sheets.googleapis.com/v4/spreadsheets/${encodeURIComponent(spreadsheetId)}` +
    `?fields=properties.title,sheets.properties(title,sheetId,hidden)&key=${encodeURIComponent(apiKey)}`;
  const metaRes = await fetcher(metaUrl, { headers: { Accept: "application/json" } });
  if (!metaRes.ok) {
    const detail = metaRes.status === 403 || metaRes.status === 404
      ? "Check that the Google Sheet is shared as 'Anyone with the link can view' and the API key has Sheets API access."
      : `Sheets metadata request failed (HTTP ${metaRes.status}).`;
    throw new Error(detail);
  }
  const meta = (await metaRes.json()) as {
    properties?: { title?: string };
    sheets?: { properties?: { title?: string; hidden?: boolean } }[];
  };

  const allTitles = (meta.sheets ?? [])
    .filter((s) => typeof s.properties?.title === "string" && s.properties.title.trim().length > 0)
    .map((s) => ({ raw: s.properties!.title!, hidden: Boolean(s.properties?.hidden) }));

  // Allow _Info / Info metadata tab whether visible or hidden; only sync visible position tabs.
  const infoTitle = allTitles.find((s) => isInfoTab(s.raw))?.raw ?? null;
  const positionTitles = allTitles
    .filter((s) => !s.hidden && isTargetPositionTab(s.raw))
    .map((s) => s.raw);
  if (!positionTitles.length) {
    throw new Error("No position tabs found in the Google Sheet (e.g. QB, RB, WR, TE, OL, EDGE, DL, LB, CB, S).");
  }

  const requestedTitles = infoTitle ? [infoTitle, ...positionTitles] : positionTitles;
  const params = new URLSearchParams({
    valueRenderOption: "FORMATTED_VALUE",
    key: apiKey,
  });
  for (const title of requestedTitles) {
    params.append("ranges", quoteSheetRange(title));
  }

  const batchUrl = `https://sheets.googleapis.com/v4/spreadsheets/${encodeURIComponent(spreadsheetId)}/values:batchGet?${params.toString()}`;
  const batchRes = await fetcher(batchUrl, { headers: { Accept: "application/json" } });
  if (!batchRes.ok) {
    throw new Error(`Sheets values request failed (HTTP ${batchRes.status}).`);
  }
  const batch = (await batchRes.json()) as {
    valueRanges?: { range?: string; values?: string[][] }[];
  };

  const valueRanges = batch.valueRanges ?? [];
  let attributionFromSheet: string | null = null;
  const boards: TargetPositionBoard[] = [];

  for (let i = 0; i < requestedTitles.length; i++) {
    const title = requestedTitles[i];
    const rows = valueRanges[i]?.values ?? [];
    if (infoTitle && i === 0) {
      attributionFromSheet = parseInfoTab(rows).attribution ?? null;
      continue;
    }
    const board = parseTargetSheetTab(title, rows);
    if (board) boards.push(board);
  }

  boards.sort((a, b) => {
    const diff = positionTabSortRank(a.tab) - positionTabSortRank(b.tab);
    return diff !== 0 ? diff : a.label.localeCompare(b.label);
  });

  return {
    title: meta.properties?.title?.trim() || "UW Portal Targets",
    attributionFromSheet,
    boards,
  };
}
