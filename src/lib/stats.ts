import season from "../data/uw-2026-stats.json";
import { PLAYERS } from "./roster";
import { returningSnaps, snapsFor } from "./snaps";
import { statusOf } from "./summary";
import type { DepartureStatus, StatusMap } from "./types";

type Passing = {
  completions: number;
  attempts: number;
  yards: number;
  tds: number;
  interceptions: number;
  completion_pct: string;
  rating: number;
  long: number;
};

type Rushing = {
  attempts: number;
  yards: number;
  avg: number;
  tds: number;
  long: number;
};

type Receiving = {
  receptions: number;
  yards: number;
  avg: number;
  tds: number;
  long: number;
};

type Defense = {
  tackles_solo: number;
  tackles_assisted: number;
  tackles_total: number;
  tfl: number;
  tfl_yards: number;
  sacks: number;
  sack_yards: number;
  interceptions: number;
  int_return_yards: number;
  pass_breakups: number;
  qb_hurries: number;
  fumble_recoveries: number;
  forced_fumbles: number;
  blocked_kicks: number;
};

type Kicking = {
  fg_made: number;
  fg_att: number;
  fg_pct: string;
  long: number;
  xp_made: number;
  xp_att: number;
};

type Punting = {
  punts: number;
  yards: number;
  avg: number;
  long: number;
  inside_20: number;
  touchbacks: number;
};

type Returns = {
  returns: number;
  yards: number;
  avg: number;
  tds: number;
  long: number;
};

type SeasonRow = {
  name: string;
  official_jersey: number | null;
  depth_chart_number: number | null;
  position: string;
  games_played: number;
  games_started: number;
  offense: {
    passing: Passing | null;
    rushing: Rushing | null;
    receiving: Receiving | null;
  } | null;
  defense: Defense | null;
  special_teams: {
    kicking?: Kicking;
    punting?: Punting;
    kick_returns?: Returns;
    punt_returns?: Returns;
    kickoffs?: { kickoffs: number; yards: number; avg: number; touchbacks: number };
    scoring?: { touchdowns: number; points: number };
  } | null;
  notes: string[];
};

export type PlayerSeason = SeasonRow & { playerId: string };

export type TeamTotals = typeof season.team_totals;

export type DepartingProduction = {
  graduating: number;
  draft: number;
  portal: number;
};

export type ProductionMetric = {
  key: string;
  label: string;
  value: number;
  waiting: number;
  team: number;
  detail?: string;
  departing?: DepartingProduction;
  departingReceivers?: Array<Pick<Receiving, "receptions" | "yards" | "tds"> & {
    id: string;
    name: string;
    status: DepartureStatus;
  }>;
};

export type ProductionPanel = {
  backPlayers: number;
  offense: ProductionMetric[];
  defense: ProductionMetric[];
  specialTeams: ProductionMetric[];
};

const STATS_NAME_TO_ID: Record<string, string> = {
  "Kodi Greene": "kodi-greene",
  "Soane Faasolo": "soane-faasolo",
  "John Mills": "john-mills",
  "Geirean Hatchett": "geirean-hatchett",
  "Kolt Dieterich": "kolt-dieterich",
  "Champ Taulealea": "champ-taulealea",
  "Drew Azzopardi": "drew-azzopardi",
  "Justin Hylkema": "justin-hylkema",
  "Decker DeGraaf": "decker-degraaf",
  "Baron Naone": "baron-naone",
  "Kade Eldridge": "kade-eldridge",
  "Demond Williams Jr.": "demond-williams-jr",
  "Elijah Brown": "elijah-brown",
  "Jayden Limar": "jayden-limar",
  "Brian Bonner Jr.": "brian-bonner-jr",
  "Trey Cooley": "trey-cooley",
  "Chris Lawson": "chris-lawson",
  "Justice Williams": "justice-williams",
  "Jordan Clay": "jordan-clay",
  "Dezmen Roebuck": "dezmen-roebuck",
  "Mason James": "mason-james",
  "Rashid Williams": "rashid-williams",
  "Trez Davis": "trez-davis",
  "Jacob Lane": "jacob-lane",
  "Logan George": "logan-george",
  "Elinneus Davis": "elinneus-davis",
  "Kai McClendon": "kai-mcclendon",
  "Darin Conley": "darin-conley",
  "DeSean Watts": "desean-watts",
  "Isaiah Ward": "isaiah-ward",
  "Ramzak Fruean": "ramzak-fruean",
  "Zaydrius Rainey-Sale": "zaydrius-rainey-sale",
  "Xe'Ree Alexander": "xeree-alexander",
  "Jacob Manu": "jacob-manu",
  "Buddah Al-Uqdah": "buddah-al-uqdah",
  "Rahshawn Clark": "rahshawn-clark",
  "Jeron Jones": "jeron-jones",
  "Dylan Robinson": "dylan-robinson",
  "Emmanuel Karnley": "emmanuel-karnley",
  "Elias Johnson": "elias-johnson",
  "Rylon Dillard-Allen": "rylon-dillard-allen",
  "Gavin Day": "gavin-day",
  "Alex McLaughlin": "alex-mclaughlin",
  "Rahim Wright Jr.": "rahim-wright-jr",
  "Derek Colman-Brusa (DCB)": "dcb",
  "Tyler Robles": "tyler-robles",
  "Hunter Green": "hunter-green",
  "Luke Dunne": "luke-dunne",
  "Ryan Kean": "ryan-kean",
  "Elijah Durr": "elijah-durr",
};

const OL_IDS = new Set([
  "kodi-greene",
  "soane-faasolo",
  "john-mills",
  "geirean-hatchett",
  "kolt-dieterich",
  "champ-taulealea",
  "drew-azzopardi",
  "justin-hylkema",
]);

export const TEAM_TOTALS = season.team_totals;
export const STATS_AS_OF = season.as_of;
export const STATS_SOURCES = season.sources;

function buildStatsById(): Map<string, PlayerSeason> {
  const map = new Map<string, PlayerSeason>();
  for (const row of season.players as SeasonRow[]) {
    const playerId = STATS_NAME_TO_ID[row.name];
    if (!playerId || map.has(playerId)) continue;
    map.set(playerId, { ...row, playerId });
  }
  return map;
}

export const STATS_BY_ID = buildStatsById();

const OFFENSE_POSITIONS = new Set(["QB", "RB", "WR", "TE", "OL"]);

export function isOffensiveStats(stats: Pick<PlayerSeason, "position"> | undefined): boolean {
  return Boolean(stats && OFFENSE_POSITIONS.has(stats.position));
}

export function visibleDefenseStats(stats: PlayerSeason | undefined): Defense | null {
  if (!stats || isOffensiveStats(stats)) return null;
  return stats.defense;
}

export function statsFor(playerId: string): PlayerSeason | undefined {
  return STATS_BY_ID.get(playerId);
}

export function formatStat(value: number): string {
  return Number.isInteger(value) ? value.toLocaleString("en-US") : value.toLocaleString("en-US", { maximumFractionDigits: 1 });
}

export function percentOf(value: number, team: number): number {
  if (!team) return 0;
  return (value / team) * 100;
}

export function formatPercent(value: number, team: number): string {
  return `${percentOf(value, team).toFixed(1)}%`;
}

function n(value: number | null | undefined): number {
  return value ?? 0;
}

export function shortStatLine(playerId: string, group?: string): string {
  const stats = STATS_BY_ID.get(playerId);
  if (!stats) return "2026 stats unavailable";
  const bits = [`${stats.games_played} GP`, `${stats.games_started} GS`];
  const passing = stats.offense?.passing;
  const rushing = stats.offense?.rushing;
  const receiving = stats.offense?.receiving;
  const defense = stats.defense;
  const special = stats.special_teams;
  const position = stats.position;

  if (group === "KO" && special?.kickoffs) {
    bits.push(
      `${special.kickoffs.kickoffs} KO`,
      `${special.kickoffs.avg} avg`,
      `${special.kickoffs.touchbacks} TB`,
    );
    return bits.join(" · ");
  }
  if (group === "P" && special?.punting) {
    bits.push(`${special.punting.punts} punts`, `${special.punting.avg} avg`);
    return bits.join(" · ");
  }
  if (group === "FG" && special?.kicking) {
    bits.push(`${special.kicking.fg_made}/${special.kicking.fg_att} FG`);
    return bits.join(" · ");
  }
  if (group === "PR" && special?.punt_returns && special.punt_returns.yards > 0) {
    bits.push(`${special.punt_returns.returns} PR`, `${formatStat(special.punt_returns.yards)} PR yds`);
    return bits.join(" · ");
  }
  if (group === "KOR" && special?.kick_returns) {
    bits.push(`${special.kick_returns.returns} KR`, `${formatStat(special.kick_returns.yards)} KR yds`);
    return bits.join(" · ");
  }

  if (position === "QB") {
    if (passing) bits.push(`${formatStat(passing.yards)} pass yds`, `${passing.tds} pass TD`);
    if (rushing && (rushing.attempts > 0 || rushing.yards !== 0)) {
      bits.push(`${formatStat(rushing.yards)} rush yds`, `${rushing.tds} TD`);
    }
  } else if (position === "RB") {
    if (rushing) bits.push(`${formatStat(rushing.yards)} rush yds`, `${rushing.tds} TD`);
    if (receiving && receiving.receptions > 0) bits.push(`${receiving.receptions} rec`);
  } else if (position === "WR" || position === "TE") {
    if (receiving) {
      bits.push(`${receiving.receptions} rec`, `${formatStat(receiving.yards)} yds`, `${receiving.tds} TD`);
    }
  } else if (position === "OL" || position === "H" || position === "LS") {
    // Games played and started are the verified line for these roles.
  } else if (defense && defense.tackles_total > 0) {
    bits.push(`${formatStat(defense.tackles_total)} tkl`);
    if (position === "NICKEL" || position === "CB" || position === "S") {
      bits.push(`${defense.interceptions} INT`, `${defense.pass_breakups} PBU`);
    } else {
      bits.push(`${formatStat(defense.tfl)} TFL`);
      if (defense.sacks > 0) bits.push(`${formatStat(defense.sacks)} sk`);
    }
  }

  if (special?.kicking && group !== "FG") bits.push(`${special.kicking.fg_made}/${special.kicking.fg_att} FG`);
  if (special?.punt_returns && special.punt_returns.yards > 0 && position !== "WR") {
    bits.push(`${formatStat(special.punt_returns.yards)} PR yds`);
  }
  if (special?.kick_returns && group !== "KOR") bits.push(`${formatStat(special.kick_returns.yards)} KR yds`);

  return bits.join(" · ");
}

type ProductionBucket = {
  passingYards: number;
  passingTds: number;
  rushingYards: number;
  rushingTds: number;
  receivingYards: number;
  receptions: number;
  receivingTds: number;
  tackles: number;
  tfl: number;
  sacks: number;
  interceptions: number;
  passBreakups: number;
  forcedFumbles: number;
  fgMade: number;
  punts: number;
  kickReturnYards: number;
  puntReturnYards: number;
  olStarts: number;
};

function emptyBucket(): ProductionBucket {
  return {
    passingYards: 0,
    passingTds: 0,
    rushingYards: 0,
    rushingTds: 0,
    receivingYards: 0,
    receptions: 0,
    receivingTds: 0,
    tackles: 0,
    tfl: 0,
    sacks: 0,
    interceptions: 0,
    passBreakups: 0,
    forcedFumbles: 0,
    fgMade: 0,
    punts: 0,
    kickReturnYards: 0,
    puntReturnYards: 0,
    olStarts: 0,
  };
}

function addPlayer(bucket: ProductionBucket, playerId: string) {
  const stats = STATS_BY_ID.get(playerId);
  if (!stats) return;
  bucket.passingYards += n(stats.offense?.passing?.yards);
  bucket.passingTds += n(stats.offense?.passing?.tds);
  bucket.rushingYards += n(stats.offense?.rushing?.yards);
  bucket.rushingTds += n(stats.offense?.rushing?.tds);
  bucket.receivingYards += n(stats.offense?.receiving?.yards);
  bucket.receptions += n(stats.offense?.receiving?.receptions);
  bucket.receivingTds += n(stats.offense?.receiving?.tds);
  bucket.tackles += n(stats.defense?.tackles_total);
  bucket.tfl += n(stats.defense?.tfl);
  bucket.sacks += n(stats.defense?.sacks);
  bucket.interceptions += n(stats.defense?.interceptions);
  bucket.passBreakups += n(stats.defense?.pass_breakups);
  bucket.forcedFumbles += n(stats.defense?.forced_fumbles);
  bucket.fgMade += n(stats.special_teams?.kicking?.fg_made);
  bucket.punts += n(stats.special_teams?.punting?.punts);
  bucket.kickReturnYards += n(stats.special_teams?.kick_returns?.yards);
  bucket.puntReturnYards += n(stats.special_teams?.punt_returns?.yards);
  if (OL_IDS.has(playerId)) bucket.olStarts += stats.games_started;
}

function metric(
  key: string,
  label: string,
  value: number,
  waiting: number,
  team: number,
  detail?: string,
  departing?: DepartingProduction,
): ProductionMetric {
  return { key, label, value, waiting, team, detail, departing };
}

function departingOf(
  buckets: Record<"graduating" | "draft" | "portal", ProductionBucket>,
  read: (bucket: ProductionBucket) => number,
): DepartingProduction {
  return {
    graduating: read(buckets.graduating),
    draft: read(buckets.draft),
    portal: read(buckets.portal),
  };
}

export function returningProduction(statuses: StatusMap): ProductionPanel {
  const back = emptyBucket();
  const waiting = emptyBucket();
  const departingReceivers: NonNullable<ProductionMetric["departingReceivers"]> = [];
  const departing = {
    graduating: emptyBucket(),
    draft: emptyBucket(),
    portal: emptyBucket(),
  };
  let backPlayers = 0;
  let chartOlStarts = 0;

  for (const player of PLAYERS) {
    const stats = STATS_BY_ID.get(player.id);
    if (stats && OL_IDS.has(player.id)) chartOlStarts += stats.games_started;
    const status = statusOf(statuses, player.id);
    if (status === "back") {
      backPlayers += 1;
      addPlayer(back, player.id);
    } else if (status === "waiting") {
      addPlayer(waiting, player.id);
    } else if (status === "graduating" || status === "draft" || status === "portal") {
      addPlayer(departing[status], player.id);
      const receiving = stats?.offense?.receiving;
      if (receiving && receiving.receptions > 0) {
        const { receptions, yards, tds } = receiving;
        departingReceivers.push({ id: player.id, name: player.name, status, receptions, yards, tds });
      }
    }
  }

  const snaps = returningSnaps(statuses);
  const departingSnaps = { graduating: { offense: 0, defense: 0 }, draft: { offense: 0, defense: 0 }, portal: { offense: 0, defense: 0 } };
  for (const player of PLAYERS) {
    const status = statuses[player.id];
    if (status !== "graduating" && status !== "draft" && status !== "portal") continue;
    const row = snapsForSafe(player.id);
    if (!row) continue;
    departingSnaps[status].offense += row.offense;
    departingSnaps[status].defense += row.defense;
  }
  const teamOlStarts = 60;

  return {
    backPlayers,
    offense: [
      metric("pass-yds", "Passing yards", back.passingYards, waiting.passingYards, TEAM_TOTALS.passing_yards, `${back.passingTds} passing TD · ${formatPercent(back.passingTds, TEAM_TOTALS.passing_tds)} of ${TEAM_TOTALS.passing_tds}`, departingOf(departing, (bucket) => bucket.passingYards)),
      metric("rush-yds", "Rushing yards", back.rushingYards, waiting.rushingYards, TEAM_TOTALS.rushing_yards, `${back.rushingTds} rushing TD · ${formatPercent(back.rushingTds, TEAM_TOTALS.rushing_tds)} of ${TEAM_TOTALS.rushing_tds}`, departingOf(departing, (bucket) => bucket.rushingYards)),
      {
        ...metric("rec-yds", "Receiving yards", back.receivingYards, waiting.receivingYards, TEAM_TOTALS.receiving_yards,
          `Back · ${back.receptions} receptions · ${back.receivingTds} receiving TD`, departingOf(departing, bucket => bucket.receivingYards)),
        departingReceivers,
      },
      metric("total-off", "Total offense yards", back.passingYards + back.rushingYards, waiting.passingYards + waiting.rushingYards, TEAM_TOTALS.total_offense_yards, "Passing yards plus rushing yards", departingOf(departing, (bucket) => bucket.passingYards + bucket.rushingYards)),
      metric("ol-gs", "OL games started", back.olStarts, waiting.olStarts, teamOlStarts, `${back.olStarts} of ${teamOlStarts} team OL starts (${chartOlStarts} on this chart)`, departingOf(departing, (bucket) => bucket.olStarts)),
      metric("off-snaps", "Returning offensive snaps", snaps.offense, snaps.waitingOffense, snaps.offenseListed, "PFF regular-season snaps for listed depth-chart players", {
        graduating: departingSnaps.graduating.offense,
        draft: departingSnaps.draft.offense,
        portal: departingSnaps.portal.offense,
      }),
    ],
    defense: [
      metric("tkl", "Total tackles", back.tackles, waiting.tackles, TEAM_TOTALS.tackles_total, undefined, departingOf(departing, (bucket) => bucket.tackles)),
      metric("tfl", "Tackles for loss", back.tfl, waiting.tfl, TEAM_TOTALS.tfl, undefined, departingOf(departing, (bucket) => bucket.tfl)),
      metric("sacks", "Sacks", back.sacks, waiting.sacks, TEAM_TOTALS.sacks, undefined, departingOf(departing, (bucket) => bucket.sacks)),
      metric("int", "Interceptions", back.interceptions, waiting.interceptions, TEAM_TOTALS.interceptions, undefined, departingOf(departing, (bucket) => bucket.interceptions)),
      metric("pbu", "Pass breakups", back.passBreakups, waiting.passBreakups, TEAM_TOTALS.pass_breakups, undefined, departingOf(departing, (bucket) => bucket.passBreakups)),
      metric("ff", "Forced fumbles", back.forcedFumbles, waiting.forcedFumbles, TEAM_TOTALS.forced_fumbles, undefined, departingOf(departing, (bucket) => bucket.forcedFumbles)),
      metric("def-snaps", "Returning defensive snaps", snaps.defense, snaps.waitingDefense, snaps.defenseListed, "PFF regular-season snaps for listed depth-chart players", {
        graduating: departingSnaps.graduating.defense,
        draft: departingSnaps.draft.defense,
        portal: departingSnaps.portal.defense,
      }),
    ],
    specialTeams: [
      metric("fg", "Field goals made", back.fgMade, waiting.fgMade, TEAM_TOTALS.fg_made, undefined, departingOf(departing, (bucket) => bucket.fgMade)),
      metric("punts", "Punts", back.punts, waiting.punts, TEAM_TOTALS.punts, undefined, departingOf(departing, (bucket) => bucket.punts)),
      metric("kr", "Kick return yards", back.kickReturnYards, waiting.kickReturnYards, TEAM_TOTALS.kick_return_yards, undefined, departingOf(departing, (bucket) => bucket.kickReturnYards)),
      metric("pr", "Punt return yards", back.puntReturnYards, waiting.puntReturnYards, TEAM_TOTALS.punt_return_yards, undefined, departingOf(departing, (bucket) => bucket.puntReturnYards)),
    ],
  };
}

function snapsForSafe(playerId: string): { offense: number; defense: number } | null {
  const snaps = snapsFor(playerId);
  if (!snaps?.verified) return null;
  return { offense: snaps.offense_snaps ?? 0, defense: snaps.defense_snaps ?? 0 };
}

export function missingStatsPlayers(): string[] {
  return PLAYERS.filter((player) => !STATS_BY_ID.has(player.id)).map((player) => player.id);
}
