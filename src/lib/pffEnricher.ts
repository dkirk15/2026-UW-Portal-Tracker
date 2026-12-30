import type { PositionCode } from "./roomHealth";
import {
  normalizePersonName,
  type PffMatchReport,
  type PortalTarget,
  type TargetPffData,
  type TargetPositionBoard,
} from "./targets";

export const PFF_DIRECTORY_SEED_URL = "https://www.pff.com/grades/ncaa/teams/washington-huskies";
export const PFF_CACHE_TTL_MS = 7 * 24 * 60 * 60 * 1000;
export const DEFAULT_MAX_LIVE_TEAM_FETCHES = 14;
export const PFF_DIRECTORY_CACHE_KEY = "__teams_directory__";

export type PffTeamEntry = {
  slug: string;
  city: string;
  name: string;
  abbreviation: string;
  displayAbbreviation: string;
};

export type PffTeamPlayer = {
  playerId: number;
  playerSlug: string;
  name: string;
  position: string;
  rank: number | null;
  total: number | null;
  snaps: number | null;
  heightInches: number | null;
  weightLbs: number | null;
};

export type PffCacheAdapter = {
  get(key: string): Promise<{ fetchedAt: string; data: unknown } | null>;
  set(key: string, fetchedAt: string, data: unknown): Promise<void>;
};

export function pffTeamUrl(slug: string): string {
  return `https://www.pff.com/grades/ncaa/teams/${slug}`;
}

export function pffPlayerUrl(slug: string, playerId: number): string {
  return `https://www.pff.com/ncaa/players/${slug}/${playerId}`;
}

// Common CFB abbreviations and shorthand labels mapped to PFF team slugs.
const SCHOOL_ALIASES: Record<string, string> = {
  asu: "arizona-state-sun-devils",
  arizona_state: "arizona-state-sun-devils",
  "arizona state": "arizona-state-sun-devils",
  fsu: "florida-state-seminoles",
  "florida state": "florida-state-seminoles",
  msu: "michigan-state-spartans",
  "michigan state": "michigan-state-spartans",
  wsu: "washington-state-cougars",
  "wazzu": "washington-state-cougars",
  "washington state": "washington-state-cougars",
  uw: "washington-huskies",
  nmsu: "new-mexico-state-aggies",
  "new mexico state": "new-mexico-state-aggies",
  mtsu: "middle-tennessee-blue-raiders",
  "middle tennessee": "middle-tennessee-blue-raiders",
  "middle tennessee state": "middle-tennessee-blue-raiders",
  ndsu: "north-dakota-state-bison",
  "north dakota state": "north-dakota-state-bison",
  sdsu: "san-diego-state-aztecs",
  "san diego state": "san-diego-state-aztecs",
  "south dakota state": "south-dakota-state-jackrabbits",
  "sd state": "south-dakota-state-jackrabbits",
  nau: "northern-arizona-lumberjacks",
  "northern arizona": "northern-arizona-lumberjacks",
  "w michigan": "western-michigan-broncos",
  wmu: "western-michigan-broncos",
  "western michigan": "western-michigan-broncos",
  "ga southern": "georgia-southern-eagles",
  "georgia southern": "georgia-southern-eagles",
  "ga tech": "georgia-tech-yellow-jackets",
  gt: "georgia-tech-yellow-jackets",
  "georgia tech": "georgia-tech-yellow-jackets",
  "ga state": "georgia-state-panthers",
  "georgia state": "georgia-state-panthers",
  "jax state": "jacksonville-state-gamecocks",
  jsu: "jacksonville-state-gamecocks",
  "jacksonville state": "jacksonville-state-gamecocks",
  "miami oh": "miami-oh-redhawks",
  "miami ohio": "miami-oh-redhawks",
  miami: "miami-fl-hurricanes",
  "miami fl": "miami-fl-hurricanes",
  pitt: "pittsburgh-panthers",
  cal: "california-golden-bears",
  "uc davis": "uc-davis-aggies",
  "ucf": "ucf-knights",
  unlv: "unlv-rebels",
  uab: "uab-blazers",
  smu: "smu-mustangs",
  tcu: "tcu-horned-frogs",
  usc: "usc-trojans",
  ucla: "ucla-bruins",
  lsu: "lsu-tigers",
  byu: "byu-cougars",
  utsa: "utsa-roadrunners",
  utep: "utep-miners",
  fau: "florida-atlantic-owls",
  fiu: "fiu-panthers",
  niu: "northern-illinois-huskies",
  cmu: "central-michigan-chippewas",
  emu: "eastern-michigan-eagles",
  bgsu: "bowling-green-falcons",
  ecu: "east-carolina-pirates",
  odu: "old-dominion-monarchs",
  jmu: "james-madison-dukes",
  sjsu: "san-jose-state-spartans",
  "ole miss": "ole-miss-rebels",
  mississippi: "ole-miss-rebels",
  "nc state": "nc-state-wolfpack",
  "app state": "appalachian-state-mountaineers",
  "k state": "kansas-state-wildcats",
  ksu: "kansas-state-wildcats",
  "kansas state": "kansas-state-wildcats",
  "penn state": "penn-state-nittany-lions",
  psu: "penn-state-nittany-lions",
  "ohio state": "ohio-state-buckeyes",
  osu: "ohio-state-buckeyes",
  "oregon state": "oregon-state-beavers",
  orst: "oregon-state-beavers",
  "colorado state": "colorado-state-rams",
  csu: "colorado-state-rams",
  "boise state": "boise-state-broncos",
  bsu: "boise-state-broncos",
  "texas state": "texas-state-bobcats",
  txst: "texas-state-bobcats",
  "texas a m": "texas-am-aggies",
  "texas am": "texas-am-aggies",
  tamu: "texas-am-aggies",
  "south carolina": "south-carolina-gamecocks",
  "south alabama": "south-alabama-jaguars",
  "new mexico": "new-mexico-lobos",
  "miss state": "mississippi-state-bulldogs",
  "mississippi state": "mississippi-state-bulldogs",
  "ok state": "oklahoma-state-cowboys",
  "oklahoma state": "oklahoma-state-cowboys",
  "va tech": "virginia-tech-hokies",
  vt: "virginia-tech-hokies",
  "virginia tech": "virginia-tech-hokies",
  "boston college": "boston-college-eagles",
  bc: "boston-college-eagles",
  "west virginia": "west-virginia-mountaineers",
  wvu: "west-virginia-mountaineers",
  "north carolina": "north-carolina-tar-heels",
  unc: "north-carolina-tar-heels",
  "wake forest": "wake-forest-demon-deacons",
  "san jose state": "san-jose-state-spartans",
  "fresno state": "fresno-state-bulldogs",
  "utah state": "utah-state-aggies",
  "iowa state": "iowa-state-cyclones",
  "notre dame": "notre-dame-fighting-irish",
  "n texas": "north-texas-mean-green",
  unt: "north-texas-mean-green",
  "smu mustangs": "smu-mustangs",
  "ul lafayette": "louisiana-ragin-cajuns",
  louisiana: "louisiana-ragin-cajuns",
  ulm: "louisiana-monroe-warhawks",
  usf: "south-florida-bulls",
  usm: "southern-miss-golden-eagles",
  uconn: "uconn-huskies",
  umass: "umass-minutemen",
  "sam houston": "sam-houston-state-bearkats",
  "montana state": "montana-state-bobcats",
  "idaho state": "idaho-state-bengals",
  "weber state": "weber-state-wildcats",
  "eastern washington": "eastern-washington-eagles",
  ewu: "eastern-washington-eagles",
  "sac state": "sacramento-state-hornets",
  "sacramento state": "sacramento-state-hornets",
  "south dakota": "south-dakota-coyotes",
  "north dakota": "north-dakota-fighting-hawks",
  "stony brook": "stony-brook-seawolves",
  "william mary": "william-mary-tribe",
  "coastal carolina": "coastal-carolina-chanticleers",
  "liberty": "liberty-flames",
  "ou": "oklahoma-sooners",
  "ut": "texas-longhorns",
};

function normalizeTeamKey(raw: string): string {
  return raw
    .toLowerCase()
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/&/g, " ")
    .replace(/[^a-z0-9\s]/g, " ")
    .replace(/\s+/g, " ")
    .trim();
}

export function parsePffTeamsDirectory(html: string): PffTeamEntry[] {
  const re =
    /franchiseId:\d+,slug:"([^"]+)",city:"([^"]+)",nickname:"([^"]*)",name:"([^"]+)",abbreviation:"([^"]*)",displayAbbreviation:"([^"]*)"/g;
  const bySlug = new Map<string, PffTeamEntry>();
  let match: RegExpExecArray | null;
  while ((match = re.exec(html)) !== null) {
    const slug = match[1];
    if (bySlug.has(slug)) continue;
    bySlug.set(slug, {
      slug,
      city: match[2],
      name: match[4],
      abbreviation: match[5],
      displayAbbreviation: match[6],
    });
  }
  return [...bySlug.values()];
}

export function resolvePffTeamSlug(teamName: string, directory: PffTeamEntry[]): string | null {
  const key = normalizeTeamKey(teamName);
  if (!key) return null;

  const slugSet = new Set(directory.map((t) => t.slug));
  const alias = SCHOOL_ALIASES[key];
  if (alias) {
    if (!slugSet.size || slugSet.has(alias)) return alias;
    // Allow minor slug suffix drift (e.g. "sam-houston-bearkats" vs "sam-houston-state-bearkats")
    const prefix = alias.split("-").slice(0, -1).join("-");
    const close = directory.find((t) => t.slug.startsWith(prefix));
    if (close) return close.slug;
  }

  // Exact match on city or full name
  for (const team of directory) {
    if (normalizeTeamKey(team.city) === key || normalizeTeamKey(team.name) === key) {
      return team.slug;
    }
  }

  // Exact match on displayAbbreviation or abbreviation (if unique)
  const abbrMatches = directory.filter(
    (t) =>
      (t.displayAbbreviation && normalizeTeamKey(t.displayAbbreviation) === key) ||
      (t.abbreviation && normalizeTeamKey(t.abbreviation) === key),
  );
  if (abbrMatches.length === 1) return abbrMatches[0].slug;

  // Match slug prefix when unambiguous (e.g., "Miami (OH)" -> "miami-oh-redhawks")
  const hyphenKey = key.replace(/\s+/g, "-");
  const slugPrefixMatches = directory.filter(
    (t) => t.slug === hyphenKey || t.slug.startsWith(hyphenKey + "-"),
  );
  if (slugPrefixMatches.length === 1) return slugPrefixMatches[0].slug;

  return null;
}

function parseJsonArray<T>(raw: string): T[] {
  try {
    const parsed = JSON.parse(`[${raw}]`);
    return Array.isArray(parsed) ? (parsed as T[]) : [];
  } catch {
    return [];
  }
}

function decodeHtmlEntities(text: string): string {
  return text
    .replace(/&amp;/g, "&")
    .replace(/&#x27;|&#39;/g, "'")
    .replace(/&quot;/g, '"')
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/&nbsp;/g, " ");
}

function parseRankAndTotal(rankCellHtml: string): { rank: number | null; total: number | null } {
  const plain = rankCellHtml
    .replace(/<!--[\s\S]*?-->/g, "")
    .replace(/<[^>]+>/g, " ")
    .replace(/\s+/g, " ")
    .trim();
  const m = /(\d+)\s*(?:st|nd|rd|th)?\s+of\s+([\d,]+)/i.exec(plain);
  if (!m) return { rank: null, total: null };
  const rank = Number.parseInt(m[1], 10);
  const total = Number.parseInt(m[2].replace(/,/g, ""), 10);
  return {
    rank: Number.isFinite(rank) ? rank : null,
    total: Number.isFinite(total) ? total : null,
  };
}

export function parsePffTeamHtml(html: string, _teamSlug: string): PffTeamPlayer[] {
  const playersById = new Map<number, PffTeamPlayer>();
  const positionTotals = new Map<string, number>();

  // 1. Row-scoped DOM extraction — never match across </tr> so rank/total cannot bleed between rows.
  const trRe = /<tr\b[^>]*>([\s\S]*?)<\/tr>/g;
  let trMatch: RegExpExecArray | null;
  while ((trMatch = trRe.exec(html)) !== null) {
    const rowHtml = trMatch[1];
    const linkMatch =
      /href="\/ncaa\/players\/([^"\/]+)\/(\d+)"[^>]*data-grades-player-position="([^"]+)"[^>]*>[\s\S]*?data-grades-player-name="">([^<]+)<\/span>/.exec(
        rowHtml,
      ) ??
      /href="\/ncaa\/players\/([^"\/]+)\/(\d+)"[^>]*data-section-row-id="\d+"[^>]*data-grades-player-position="([^"]+)"[^>]*>[\s\S]*?data-grades-player-name="">([^<]+)<\/span>/.exec(
        rowHtml,
      );
    if (!linkMatch) continue;

    const playerSlug = linkMatch[1];
    const playerId = Number.parseInt(linkMatch[2], 10);
    if (!Number.isFinite(playerId)) continue;
    const position = linkMatch[3].toUpperCase();
    const name = decodeHtmlEntities(linkMatch[4]).trim();

    let rank: number | null = null;
    let total: number | null = null;
    const rankMatch = /data-grades-position-rank="">([\s\S]*?)<\/span>/.exec(rowHtml);
    if (rankMatch) {
      // Grab full rank cell up to </div> so inner ordinal <span> tags do not prematurely terminate the match.
      const rankStart = rowHtml.indexOf('data-grades-position-rank="">');
      const divEnd = rankStart >= 0 ? rowHtml.indexOf("</div>", rankStart) : -1;
      const slice =
        rankStart >= 0 && divEnd > rankStart
          ? rowHtml.slice(rankStart + 'data-grades-position-rank="">'.length, divEnd)
          : rankMatch[1];
      const parsed = parseRankAndTotal(slice);
      rank = parsed.rank;
      total = parsed.total;
      if (total != null && !positionTotals.has(position)) {
        positionTotals.set(position, total);
      }
    }

    playersById.set(playerId, {
      playerId,
      playerSlug,
      name,
      position,
      rank,
      total,
      snaps: null,
      heightInches: null,
      weightLbs: null,
    });
  }

  // 2. Merge $R hydration blocks for snaps, heightInches, weightLbs, and fallback rank/slug/name.
  // Skip `qualifies` since it uses JS literals (!0 / !1) rather than JSON booleans.
  const blockRe =
    /rows:\$R\[\d+\]=\{playerId:\$R\[\d+\]=\[([^\]]*)\],playerSlug:\$R\[\d+\]=\[([^\]]*)\],name:\$R\[\d+\]=\[([^\]]*)\],jerseyNumber:\$R\[\d+\]=\[[^\]]*\],teamSlug:\$R\[\d+\]=\[[^\]]*\],rank:\$R\[\d+\]=\[([^\]]*)\],qualifies:\$R\[\d+\]=\[[^\]]*\],overall:\$R\[\d+\]=\[[^\]]*\],snaps:\$R\[\d+\]=\[([^\]]*)\],draftYear:\$R\[\d+\]=\[[^\]]*\],bio:\$R\[\d+\]=\{heightInches:\$R\[\d+\]=\[([^\]]*)\],weightLbs:\$R\[\d+\]=\[([^\]]*)\]\}/g;

  let blockMatch: RegExpExecArray | null;
  while ((blockMatch = blockRe.exec(html)) !== null) {
    const ids = parseJsonArray<number>(blockMatch[1]);
    const slugs = parseJsonArray<string>(blockMatch[2]);
    const names = parseJsonArray<string>(blockMatch[3]);
    const ranks = parseJsonArray<number | null>(blockMatch[4]);
    const snaps = parseJsonArray<number | null>(blockMatch[5]);
    const heights = parseJsonArray<number | null>(blockMatch[6]);
    const weights = parseJsonArray<number | null>(blockMatch[7]);

    for (let i = 0; i < ids.length; i++) {
      const id = ids[i];
      if (typeof id !== "number" || !Number.isFinite(id)) continue;
      const existing = playersById.get(id);
      const rankVal = typeof ranks[i] === "number" ? ranks[i] : null;
      const snapsVal = typeof snaps[i] === "number" ? snaps[i] : null;
      const heightVal = typeof heights[i] === "number" ? heights[i] : null;
      const weightVal = typeof weights[i] === "number" ? weights[i] : null;

      if (existing) {
        if (existing.rank == null && rankVal != null) existing.rank = rankVal;
        if (existing.snaps == null && snapsVal != null) existing.snaps = snapsVal;
        if (existing.heightInches == null && heightVal != null) existing.heightInches = heightVal;
        if (existing.weightLbs == null && weightVal != null) existing.weightLbs = weightVal;
      } else if (typeof slugs[i] === "string" && typeof names[i] === "string") {
        playersById.set(id, {
          playerId: id,
          playerSlug: slugs[i],
          name: names[i],
          position: "",
          rank: rankVal,
          total: null,
          snaps: snapsVal,
          heightInches: heightVal,
          weightLbs: weightVal,
        });
      }
    }
  }

  // Backfill pool totals for any ranked player whose DOM total wasn't parsed.
  for (const player of playersById.values()) {
    if (player.rank != null && player.total == null && player.position) {
      const pool = positionTotals.get(player.position);
      if (pool != null) player.total = pool;
    }
  }

  return [...playersById.values()];
}

const COMPATIBLE_PFF_POSITIONS: Record<PositionCode, Set<string>> = {
  QB: new Set(["QB"]),
  RB: new Set(["HB", "RB", "FB"]),
  WR: new Set(["WR", "HB"]),
  TE: new Set(["TE", "WR"]),
  OL: new Set(["T", "G", "C", "OT", "OG", "OC"]),
  EDGE: new Set(["ED", "EDGE", "DI", "DL", "LB", "DE", "OLB"]),
  DL: new Set(["DI", "DT", "DL", "ED", "NT"]),
  LB: new Set(["LB", "ILB", "MLB", "ED", "S"]),
  CB: new Set(["CB", "DB", "S"]),
  S: new Set(["S", "FS", "SS", "CB", "DB"]),
  ST: new Set(["K", "P", "LS", "ST"]),
};

function isPositionCompatible(roomPosition: PositionCode | null, pffPos: string): boolean {
  if (!roomPosition || !pffPos) return true;
  const set = COMPATIBLE_PFF_POSITIONS[roomPosition];
  return !set || set.has(pffPos.toUpperCase());
}

export function matchPffPlayer(
  target: Pick<PortalTarget, "name" | "roomPosition">,
  teamPlayers: PffTeamPlayer[],
): PffTeamPlayer | null {
  if (!teamPlayers.length) return null;
  const targetNorm = normalizePersonName(target.name);
  if (!targetNorm) return null;

  const exact = teamPlayers.filter((p) => normalizePersonName(p.name) === targetNorm);
  if (exact.length === 1) return exact[0];
  if (exact.length > 1) {
    return exact.find((p) => isPositionCompatible(target.roomPosition, p.position)) ?? exact[0];
  }

  const parts = targetNorm.split(" ");
  if (parts.length < 2) return null;
  const targetFirst = parts[0];
  const targetLast = parts.slice(1).join(" ");

  // Safe fuzzy fallback: exact last name + matching first initial or shared 3-char prefix,
  // strictly restricted to a compatible position group and only when unique.
  const fuzzy = teamPlayers.filter((p) => {
    if (!isPositionCompatible(target.roomPosition, p.position)) return false;
    const pNorm = normalizePersonName(p.name);
    const pParts = pNorm.split(" ");
    if (pParts.length < 2) return false;
    const pFirst = pParts[0];
    const pLast = pParts.slice(1).join(" ");
    if (pLast !== targetLast) return false;
    if (targetFirst.length >= 3 && pFirst.startsWith(targetFirst.slice(0, 3))) return true;
    if (pFirst.length >= 3 && targetFirst.startsWith(pFirst.slice(0, 3))) return true;
    return targetFirst[0] === pFirst[0];
  });
  if (fuzzy.length === 1) return fuzzy[0];

  // Relaxed match when player has multi-part first/last or swapped hyphen/space (e.g., "DeSean" vs "De Sean").
  const compactTarget = targetNorm.replace(/\s+/g, "");
  const compactMatches = teamPlayers.filter(
    (p) =>
      isPositionCompatible(target.roomPosition, p.position) &&
      normalizePersonName(p.name).replace(/\s+/g, "") === compactTarget,
  );
  if (compactMatches.length === 1) return compactMatches[0];

  return null;
}

function isFresh(fetchedAt: string, nowMs: number, ttlMs: number): boolean {
  const parsed = Date.parse(fetchedAt);
  return Number.isFinite(parsed) && nowMs - parsed < ttlMs;
}

function toTargetPffData(player: PffTeamPlayer, teamSlug: string): TargetPffData {
  return {
    playerId: player.playerId,
    playerSlug: player.playerSlug,
    url: pffPlayerUrl(player.playerSlug, player.playerId),
    position: player.position || "",
    rank: player.rank,
    total: player.total,
    snaps: player.snaps,
    heightInches: player.heightInches,
    weightLbs: player.weightLbs,
    matchedName: player.name,
    teamSlug,
  };
}

export async function enrichTargetsWithPff(
  boards: TargetPositionBoard[],
  cache: PffCacheAdapter,
  options: {
    fetcher?: typeof fetch;
    ttlMs?: number;
    maxLiveTeamFetches?: number;
    refreshPff?: boolean;
    now?: number;
  } = {},
): Promise<{ boards: TargetPositionBoard[]; report: PffMatchReport }> {
  const fetcher = options.fetcher ?? fetch;
  const ttlMs = options.ttlMs ?? PFF_CACHE_TTL_MS;
  const maxLive = options.maxLiveTeamFetches ?? DEFAULT_MAX_LIVE_TEAM_FETCHES;
  const refreshPff = Boolean(options.refreshPff);
  const nowMs = options.now ?? Date.now();
  const nowIso = new Date(nowMs).toISOString();

  // 1. Load or fetch PFF NCAA teams directory.
  let directory: PffTeamEntry[] = [];
  const cachedDir = await cache.get(PFF_DIRECTORY_CACHE_KEY);
  if (!refreshPff && cachedDir && isFresh(cachedDir.fetchedAt, nowMs, ttlMs) && Array.isArray(cachedDir.data)) {
    directory = cachedDir.data as PffTeamEntry[];
  } else {
    try {
      const res = await fetcher(PFF_DIRECTORY_SEED_URL, {
        headers: { Accept: "text/html", "User-Agent": "UW-Portal-Tracker/1.0" },
      });
      if (res.ok) {
        const html = await res.text();
        const parsed = parsePffTeamsDirectory(html);
        if (parsed.length > 0) {
          directory = parsed;
          await cache.set(PFF_DIRECTORY_CACHE_KEY, nowIso, parsed);
        }
      }
    } catch {
      // Fall back to stale cached directory or alias map if network fails.
    }
    if (!directory.length && cachedDir && Array.isArray(cachedDir.data)) {
      directory = cachedDir.data as PffTeamEntry[];
    }
  }

  // 2. Deduplicate schools across all boards and resolve PFF slugs.
  const uniqueSchools = new Set<string>();
  for (const board of boards) {
    for (const player of board.players) uniqueSchools.add(player.team);
  }

  const schoolToSlug = new Map<string, string>();
  const unmatchedTeams: string[] = [];
  for (const school of uniqueSchools) {
    const slug = resolvePffTeamSlug(school, directory);
    if (slug) schoolToSlug.set(school, slug);
    else unmatchedTeams.push(school);
  }

  const uniqueSlugs = [...new Set(schoolToSlug.values())];
  const playersBySlug = new Map<string, PffTeamPlayer[]>();
  let cachedTeams = 0;
  let fetchedTeams = 0;
  let attemptedFetches = 0;
  let pendingTeams = 0;

  for (const slug of uniqueSlugs) {
    const cached = await cache.get(slug);
    const cacheValid = Boolean(cached && Array.isArray(cached.data));
    if (!refreshPff && cacheValid && isFresh(cached!.fetchedAt, nowMs, ttlMs)) {
      playersBySlug.set(slug, cached!.data as PffTeamPlayer[]);
      cachedTeams += 1;
      continue;
    }

    if (attemptedFetches >= maxLive) {
      // Keep stale cache if we already have it; otherwise defer to next sync run.
      if (cacheValid) {
        playersBySlug.set(slug, cached!.data as PffTeamPlayer[]);
        cachedTeams += 1;
      } else {
        pendingTeams += 1;
      }
      continue;
    }

    attemptedFetches += 1;
    try {
      const res = await fetcher(pffTeamUrl(slug), {
        headers: { Accept: "text/html", "User-Agent": "UW-Portal-Tracker/1.0" },
      });
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      const html = await res.text();
      const parsed = parsePffTeamHtml(html, slug);
      if (parsed.length > 0) {
        playersBySlug.set(slug, parsed);
        await cache.set(slug, nowIso, parsed);
        fetchedTeams += 1;
      } else if (cacheValid) {
        playersBySlug.set(slug, cached!.data as PffTeamPlayer[]);
        cachedTeams += 1;
      } else {
        pendingTeams += 1;
      }
    } catch {
      if (cacheValid) {
        playersBySlug.set(slug, cached!.data as PffTeamPlayer[]);
        cachedTeams += 1;
      } else {
        pendingTeams += 1;
      }
    }
  }

  // 3. Match players and compute coverage diagnostics.
  let totalPlayers = 0;
  let matchedPlayers = 0;
  const unmatchedPlayers: PffMatchReport["unmatchedPlayers"] = [];

  const enrichedBoards = boards.map((board) => ({
    ...board,
    players: board.players.map((player) => {
      totalPlayers += 1;
      const slug = schoolToSlug.get(player.team);
      const roster = slug ? playersBySlug.get(slug) : undefined;
      if (!slug || !roster) {
        unmatchedPlayers.push({ name: player.name, team: player.team, tab: board.tab });
        return { ...player, pff: null };
      }
      const match = matchPffPlayer(player, roster);
      if (!match) {
        unmatchedPlayers.push({ name: player.name, team: player.team, tab: board.tab });
        return { ...player, pff: null };
      }
      matchedPlayers += 1;
      return { ...player, pff: toTargetPffData(match, slug) };
    }),
  }));

  return {
    boards: enrichedBoards,
    report: {
      totalPlayers,
      matchedPlayers,
      cachedTeams,
      fetchedTeams,
      pendingTeams,
      unmatchedTeams: unmatchedTeams.sort((a, b) => a.localeCompare(b)),
      unmatchedPlayers,
    },
  };
}
