import {
  isEnteringPortal,
  normalizePositionTab,
  type PortalTarget,
  type TargetPositionBoard,
  type TargetStatColumn,
} from "./targets";

const IGNORED_TABS = new Set([
  "info",
  "readme",
  "notes",
  "summary",
  "overview",
  "template",
  "instructions",
  "archive",
  "old",
  "settings",
  "config",
  "changelog",
  "legend",
]);

const KNOWN_TIER_RE = /^(p4|power\s*4|g5|fcs|fbs|p5|starters?|backups?|depth|watchlist|targets?|portal|other|uncommitted|freshmen|ju?co|transfers?)/i;

const NAME_HEADER_RE = /^(name|player|player\s*name)$/i;
const TEAM_HEADER_RE = /^(team|school|prev(?:ious)?\s*school|from|college)$/i;
const TIER_HEADER_RE = /^(tier|group|level|bucket|category)$/i;
const NOTES_HEADER_RE = /^(notes?|connection|uw\s*connection|uw\s*notes?|offer|offers?|comments?|intel|buzz|relation(?:ship)?)$/i;
const STATUS_HEADER_RE = /^(status|portal|portal\s*status|entering|entered)$/i;
const PFF_HEADER_RE = /^(pff|pff\s*grade|pff\s*ovr|grade|overall\s*grade|ovr\s*grade)$/i;

const STATUS_VALUE_RE = /^(entering|entered|in\s*portal|portal|committed|signed|enrolled|withdrawn|staying|returning|watchlist|unlikely|likely\s*draft|draft)$/i;

const STAT_LABEL_MAP: Record<string, string> = {
  carries: "Car",
  car: "Car",
  att: "Att",
  attempts: "Att",
  rushing: "Rush",
  rush: "Rush",
  catches: "Rec",
  rec: "Rec",
  receptions: "Rec",
  targets: "Tgt",
  tgt: "Tgt",
  yards: "Yds",
  yds: "Yds",
  touchdowns: "TD",
  td: "TD",
  tds: "TD",
  height: "Ht",
  ht: "Ht",
  weight: "Wt",
  wt: "Wt",
  snaps: "Snaps",
  totalsnaps: "Snaps",
  tackles: "Tkl",
  tkl: "Tkl",
  tfl: "TFL",
  pressures: "Pres",
  pres: "Pres",
  hurries: "Hur",
  sacks: "Sacks",
  sack: "Sacks",
  interceptions: "INT",
  int: "INT",
  ints: "INT",
  pbu: "PBU",
  pbus: "PBU",
  passbreakups: "PBU",
  forcedfumbles: "FF",
  ff: "FF",
  completions: "Comp",
  comp: "Comp",
  completionpct: "Comp%",
  passingyards: "Pass Yds",
  passyds: "Pass Yds",
  passingtds: "Pass TD",
  passtd: "Pass TD",
  rushingyards: "Rush Yds",
  rushyds: "Rush Yds",
  rushingtds: "Rush TD",
  rushtd: "Rush TD",
  receivingyards: "Rec Yds",
  recyds: "Rec Yds",
  receivingtds: "Rec TD",
  rectd: "Rec TD",
  ypc: "YPC",
  ypr: "YPR",
  ypa: "YPA",
  qbr: "QBR",
  rating: "Rtg",
  passblock: "PB",
  runblock: "RB",
  stops: "Stops",
  games: "GP",
  gp: "GP",
  starts: "GS",
  gs: "GS",
};

export function isTargetPositionTab(title: string): boolean {
  const trimmed = title.trim();
  if (!trimmed || trimmed.startsWith("_")) return false;
  const compact = trimmed.toLowerCase().replace(/[^a-z0-9]/g, "");
  if (!compact || IGNORED_TABS.has(compact)) return false;
  return normalizePositionTab(trimmed) !== null;
}

export function isInfoTab(title: string): boolean {
  const key = title.trim().toLowerCase().replace(/^_+/, "");
  return key === "info" || key === "meta" || key === "metadata";
}

export function parseInfoTab(rows: string[][]): { attribution?: string } {
  const result: { attribution?: string } = {};
  for (const rawRow of rows) {
    const key = String(rawRow[0] ?? "").trim().toLowerCase();
    const value = String(rawRow[1] ?? "").trim();
    if (!key || !value) continue;
    if (/^(attribution|curator|credit|author|by|source|discord)$/.test(key)) {
      result.attribution = value.slice(0, 180);
    }
  }
  return result;
}

function slugify(value: string): string {
  return value
    .toLowerCase()
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "") || "item";
}

function titleCaseStat(raw: string): string {
  const clean = raw.trim().replace(/\s+/g, " ");
  if (clean.length <= 4 && clean === clean.toUpperCase()) return clean;
  return clean
    .toLowerCase()
    .replace(/\b[a-z]/g, (ch) => ch.toUpperCase());
}

function parseNumericCell(raw: string): number | null {
  const cleaned = raw.trim().replace(/,/g, "").replace(/\+$/, "");
  if (!cleaned || cleaned === "-" || cleaned === "—" || cleaned === "N/A") return null;
  const pct = cleaned.endsWith("%");
  const numStr = pct ? cleaned.slice(0, -1) : cleaned;
  if (!/^-?\d+(?:\.\d+)?$/.test(numStr)) return null;
  const parsed = Number(numStr);
  return Number.isFinite(parsed) ? parsed : null;
}

function parsePffGradeCell(raw: string): number | null {
  const parsed = parseNumericCell(raw);
  if (parsed == null || parsed < 0 || parsed > 100) return null;
  return Math.round(parsed * 10) / 10;
}

function isLikelyTierHeading(cell: string): boolean {
  const clean = cell.trim();
  if (!clean) return false;
  if (NAME_HEADER_RE.test(clean) || TEAM_HEADER_RE.test(clean) || TIER_HEADER_RE.test(clean)) return false;
  if (KNOWN_TIER_RE.test(clean)) return true;
  // All-caps multi-word headings like "POWER 4 STARTERS" or "TOP TARGETS"
  return clean.length >= 4 && clean === clean.toUpperCase() && /[A-Z]/.test(clean) && !/^\d+$/.test(clean);
}

function normalizeTierLabel(raw: string): string {
  const clean = raw.trim().replace(/\s+/g, " ");
  return clean.toUpperCase();
}

function statColumnDef(
  rawHeader: string,
  context: "rush" | "rec" | "pass" | null,
  usedKeys: Set<string>,
): TargetStatColumn {
  const header = rawHeader.trim().replace(/\s+/g, " ");
  const compact = header.toLowerCase().replace(/[^a-z0-9]/g, "");

  let baseKey = compact || "stat";
  let label = STAT_LABEL_MAP[compact] ?? titleCaseStat(header);

  if (compact === "yards" || compact === "yds") {
    if (context === "rush") {
      baseKey = "rush_yards";
      label = "Rush Yds";
    } else if (context === "rec") {
      baseKey = "rec_yards";
      label = "Rec Yds";
    } else if (context === "pass") {
      baseKey = "pass_yards";
      label = "Pass Yds";
    }
  } else if (compact === "touchdowns" || compact === "td" || compact === "tds") {
    if (context === "rush") {
      baseKey = "rush_td";
      label = "Rush TD";
    } else if (context === "rec") {
      baseKey = "rec_td";
      label = "Rec TD";
    } else if (context === "pass") {
      baseKey = "pass_td";
      label = "Pass TD";
    }
  } else if (compact === "carries" || compact === "car") {
    baseKey = "carries";
    label = "Car";
  } else if (compact === "catches" || compact === "rec" || compact === "receptions") {
    baseKey = "catches";
    label = "Rec";
  }

  let key = baseKey;
  let suffix = 2;
  while (usedKeys.has(key)) {
    key = `${baseKey}_${suffix++}`;
  }
  usedKeys.add(key);

  const kind: TargetStatColumn["kind"] =
    compact === "height" || compact === "ht"
      ? "height"
      : compact === "weight" || compact === "wt"
        ? "weight"
        : compact === "snaps" || compact === "totalsnaps"
          ? "snaps"
          : "stat";

  return {
    key,
    label,
    numeric: kind !== "height",
    kind,
  };
}

function nextStatContext(rawHeader: string, current: "rush" | "rec" | "pass" | null): "rush" | "rec" | "pass" | null {
  const compact = rawHeader.toLowerCase().replace(/[^a-z0-9]/g, "");
  if (/^(carries|car|rush|rushing|rushatt|rushattempts)$/.test(compact)) return "rush";
  if (/^(catches|rec|receptions|targets|tgt|receiving)$/.test(compact)) return "rec";
  if (/^(comp|completions|pass|passing|passatt|passattempts)$/.test(compact)) return "pass";
  if (/^(yards|yds|touchdowns|td|tds|avg|ypc|ypr|ypa|long|lng)$/.test(compact)) return current;
  return null;
}

export function parseTargetSheetTab(tabTitle: string, rows: string[][]): TargetPositionBoard | null {
  const mapping = normalizePositionTab(tabTitle);
  const label = mapping?.label ?? tabTitle.trim().toUpperCase();
  const key = mapping?.key ?? tabTitle.trim().toUpperCase().replace(/[^A-Z0-9]+/g, "_");
  const roomPosition = mapping?.roomPosition ?? null;

  const trimmedRows = rows.map((row) => (Array.isArray(row) ? row.map((c) => String(c ?? "").trim()) : []));
  const maxWidth = trimmedRows.reduce((max, row) => Math.max(max, row.length), 0);
  if (!maxWidth) return null;

  // Step 1: Locate header row among the first 5 non-empty rows.
  let headerRowIdx = -1;
  let scanned = 0;
  for (let i = 0; i < trimmedRows.length && scanned < 5; i++) {
    const row = trimmedRows[i];
    if (!row.some(Boolean)) continue;
    scanned += 1;
    if (row.some((cell) => TEAM_HEADER_RE.test(cell))) {
      headerRowIdx = i;
      break;
    }
  }
  if (headerRowIdx === -1) return null;

  const headerRow = trimmedRows[headerRowIdx];
  const dataRows = trimmedRows.slice(headerRowIdx + 1);

  // Step 2: Classify special columns.
  let tierCol = headerRow.findIndex((cell) => TIER_HEADER_RE.test(cell));
  let nameCol = headerRow.findIndex((cell) => NAME_HEADER_RE.test(cell));
  let teamCol = headerRow.findIndex((cell) => TEAM_HEADER_RE.test(cell));
  const pffGradeCol = headerRow.findIndex((cell) => PFF_HEADER_RE.test(cell));
  let notesCol = headerRow.findIndex((cell) => NOTES_HEADER_RE.test(cell));
  let statusCol = headerRow.findIndex((cell) => STATUS_HEADER_RE.test(cell));

  if (nameCol === -1) {
    nameCol = tierCol === 0 ? 1 : 0;
  }
  if (teamCol === -1) {
    teamCol = nameCol + 1;
  }

  let initialTier = "";
  if (tierCol === -1 && nameCol === 0 && isLikelyTierHeading(headerRow[0] ?? "")) {
    initialTier = normalizeTierLabel(headerRow[0]!);
  }

  // Detect unlabeled columns sitting between teamCol and the first labeled stat column.
  const reserved = new Set<number>([nameCol, teamCol]);
  if (tierCol >= 0) reserved.add(tierCol);
  if (pffGradeCol >= 0) reserved.add(pffGradeCol);
  if (notesCol >= 0) reserved.add(notesCol);
  if (statusCol >= 0) reserved.add(statusCol);

  const unlabeledCols: number[] = [];
  for (let c = 0; c < maxWidth; c++) {
    if (reserved.has(c)) continue;
    const h = headerRow[c] ?? "";
    if (!h) {
      // Only consider blank-header columns that appear before the first labeled stat column
      const hasLabeledStatBefore = headerRow
        .slice(teamCol + 1, c)
        .some((prev, idx) => prev && !reserved.has(teamCol + 1 + idx));
      if (!hasLabeledStatBefore && c > teamCol) {
        unlabeledCols.push(c);
      }
    }
  }

  if (unlabeledCols.length && (notesCol === -1 || statusCol === -1)) {
    const scored = unlabeledCols.map((col) => {
      const vals = dataRows
        .map((r) => r[col] ?? "")
        .filter((v) => v.length > 0);
      const statusHits = vals.filter((v) => STATUS_VALUE_RE.test(v)).length;
      const ratio = vals.length > 0 ? statusHits / vals.length : 0;
      return { col, count: vals.length, ratio };
    });

    if (notesCol === -1 && statusCol === -1 && scored.length >= 2) {
      const statusPick = [...scored].sort((a, b) => b.ratio - a.ratio || b.col - a.col)[0];
      if (statusPick.ratio >= 0.5 && statusPick.count > 0) {
        statusCol = statusPick.col;
        notesCol = scored.find((s) => s.col !== statusCol)?.col ?? -1;
      } else {
        notesCol = scored[0].col;
        statusCol = scored[1].col;
      }
    } else if (scored.length === 1) {
      const only = scored[0];
      if (statusCol === -1 && only.ratio >= 0.5 && only.count > 0) statusCol = only.col;
      else if (notesCol === -1) notesCol = only.col;
    } else if (statusCol === -1) {
      const statusPick = [...scored].sort((a, b) => b.ratio - a.ratio || b.col - a.col)[0];
      statusCol = statusPick.col;
    } else if (notesCol === -1) {
      notesCol = scored[0].col;
    }

    if (notesCol >= 0) reserved.add(notesCol);
    if (statusCol >= 0) reserved.add(statusCol);
  }

  // Step 3: Build dynamic stat columns with duplicate disambiguation.
  const usedKeys = new Set<string>();
  const statEntries: { col: number; def: TargetStatColumn }[] = [];
  let context: "rush" | "rec" | "pass" | null = null;
  for (let c = 0; c < headerRow.length; c++) {
    if (reserved.has(c)) continue;
    const rawHeader = headerRow[c] ?? "";
    if (!rawHeader) continue;
    context = nextStatContext(rawHeader, context);
    const def = statColumnDef(rawHeader, context, usedKeys);
    statEntries.push({ col: c, def });
  }

  // Step 4: Parse rows.
  let currentTier = initialTier || "TARGETS";
  const players: PortalTarget[] = [];
  const tiers: string[] = [];
  const seenTiers = new Set<string>();
  const usedIds = new Set<string>();

  const recordTier = (tier: string) => {
    if (!seenTiers.has(tier)) {
      seenTiers.add(tier);
      tiers.push(tier);
    }
  };

  for (const row of dataRows) {
    if (!row.some(Boolean)) continue;

    const nameCell = row[nameCol] ?? "";
    const teamCell = row[teamCol] ?? "";

    // Skip repeated header rows inside a tab.
    if (TEAM_HEADER_RE.test(teamCell) && (!nameCell || NAME_HEADER_RE.test(nameCell) || isLikelyTierHeading(nameCell))) {
      if (tierCol === -1 && isLikelyTierHeading(nameCell)) currentTier = normalizeTierLabel(nameCell);
      continue;
    }

    const otherCellsPresent = row.some((cell, idx) => idx !== nameCol && cell.length > 0);
    if (tierCol === -1 && nameCell && !teamCell && !otherCellsPresent) {
      currentTier = normalizeTierLabel(nameCell);
      continue;
    }

    if (!nameCell || !teamCell) continue;

    const explicitTier = tierCol >= 0 ? row[tierCol] ?? "" : "";
    const tier = explicitTier ? normalizeTierLabel(explicitTier) : currentTier;
    recordTier(tier);

    const notes = notesCol >= 0 ? row[notesCol] ?? "" : "";
    const portalStatus = statusCol >= 0 ? row[statusCol] ?? "" : "";
    const pffGrade = pffGradeCol >= 0 ? parsePffGradeCell(row[pffGradeCol] ?? "") : null;

    const stats: Record<string, string | number | null> = {};
    for (const entry of statEntries) {
      const rawVal = row[entry.col] ?? "";
      if (!rawVal || rawVal === "-" || rawVal === "—") {
        stats[entry.def.key] = null;
      } else if (entry.def.kind === "height") {
        stats[entry.def.key] = rawVal;
      } else {
        const num = parseNumericCell(rawVal);
        stats[entry.def.key] = num !== null ? num : rawVal;
      }
    }

    const baseId = `${key.toLowerCase()}-${slugify(nameCell)}-${slugify(teamCell)}`;
    let id = baseId;
    let idSuffix = 2;
    while (usedIds.has(id)) id = `${baseId}-${idSuffix++}`;
    usedIds.add(id);

    players.push({
      id,
      positionTab: key,
      roomPosition,
      tier,
      name: nameCell,
      team: teamCell,
      notes,
      portalStatus,
      entering: isEnteringPortal(portalStatus),
      pffGrade,
      stats,
      pff: null,
      order: players.length,
    });
  }

  if (!players.length) return null;

  // Refine numeric flag based on actual cell values (non-height columns with at least one non-null value).
  const statColumns = statEntries.map(({ def }) => {
    if (def.kind === "height") return def;
    const values = players.map((p) => p.stats[def.key]).filter((v) => v !== null);
    if (!values.length) return def;
    const allNumeric = values.every((v) => typeof v === "number");
    return { ...def, numeric: allNumeric };
  });

  return {
    tab: key,
    label,
    roomPosition,
    statColumns,
    tiers,
    players,
  };
}
