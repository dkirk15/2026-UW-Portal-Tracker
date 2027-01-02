import season from "../data/uw-2026-stats.json";
import { PLAYERS } from "./roster";
import { LISTED_DEFENSE_SNAPS, LISTED_OFFENSE_SNAPS, snapsFor } from "./snaps";
import { statusOf } from "./summary";
import { isDepartureStatus, type DepartureStatus, type StatusMap } from "./types";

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
  departing: DepartingProduction;
  departingPlayers: Array<{
    value: number;
    detail: string;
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

export function returningProduction(statuses: StatusMap): ProductionPanel {
  const players = PLAYERS.map(({ id, name }) => {
    const stats = statsFor(id);
    const snaps = snapsFor(id);
    return {
      id, name, status: statusOf(statuses, id),
      passing: stats?.offense?.passing,
      rushing: stats?.offense?.rushing,
      receiving: stats?.offense?.receiving,
      defense: stats?.defense,
      special: stats?.special_teams,
      olStarts: OL_IDS.has(id) ? stats?.games_started ?? 0 : 0,
      snaps: snaps?.verified ? snaps : undefined,
    };
  });
  type Contributor = (typeof players)[number];
  const back = players.filter(player => player.status === "back");
  const passingTds = back.reduce((sum, p) => sum + (p.passing?.tds ?? 0), 0);
  const rushingTds = back.reduce((sum, p) => sum + (p.rushing?.tds ?? 0), 0);
  const receptions = back.reduce((sum, p) => sum + (p.receiving?.receptions ?? 0), 0);
  const receivingTds = back.reduce((sum, p) => sum + (p.receiving?.tds ?? 0), 0);
  const chartOlStarts = players.reduce((sum, p) => sum + p.olStarts, 0);
  const teamOlStarts = 60;
  const snapDetail = "PFF regular-season snaps for listed depth-chart players";

  function metric(
    key: string,
    label: string,
    team: number,
    read: (player: Contributor) => number | null | undefined,
    describe: (value: number, player: Contributor) => string,
    detail?: string,
  ): ProductionMetric {
    const totals = { back: 0, waiting: 0, graduating: 0, draft: 0, portal: 0 };
    const departingPlayers: ProductionMetric["departingPlayers"] = [];
    for (const player of players) {
      const value = read(player) ?? 0;
      if (value === 0) continue;
      const { id, name, status } = player;
      totals[status] += value;
      if (isDepartureStatus(status)) {
        departingPlayers.push({ id, name, status, value, detail: describe(value, player) });
      }
    }
    departingPlayers.sort((a, b) => b.value - a.value);
    const { back: value, waiting, ...departing } = totals;
    return { key, label, value, waiting, team, detail, departing, departingPlayers };
  }

  const count = (unit: string, plural = unit + "s") => (value: number) =>
    `${formatStat(value)} ${Math.abs(value) === 1 ? unit : plural}`;

  return {
    backPlayers: back.length,
    offense: [
      metric("pass-yds", "Passing yards", TEAM_TOTALS.passing_yards, p => p.passing?.yards,
        (yards, p) => `${formatStat(yards)} yards · ${p.passing?.tds} TD · ${p.passing?.interceptions} INT`,
        `${passingTds} passing TD · ${formatPercent(passingTds, TEAM_TOTALS.passing_tds)} of ${TEAM_TOTALS.passing_tds}`),
      metric("rush-yds", "Rushing yards", TEAM_TOTALS.rushing_yards, p => p.rushing?.yards,
        (yards, p) => `${p.rushing?.attempts} att · ${formatStat(yards)} yards · ${p.rushing?.tds} TD`,
        `${rushingTds} rushing TD · ${formatPercent(rushingTds, TEAM_TOTALS.rushing_tds)} of ${TEAM_TOTALS.rushing_tds}`),
      metric("rec-yds", "Receiving yards", TEAM_TOTALS.receiving_yards, p => p.receiving?.yards,
        (yards, p) => `${p.receiving?.receptions} rec · ${formatStat(yards)} yards · ${p.receiving?.tds} TD`,
        `Back · ${receptions} receptions · ${receivingTds} receiving TD`),
      metric("total-off", "Total offense yards", TEAM_TOTALS.total_offense_yards,
        p => (p.passing?.yards ?? 0) + (p.rushing?.yards ?? 0), count("yard"), "Passing yards plus rushing yards"),
      metric("ol-gs", "OL games started", teamOlStarts, p => p.olStarts, count("start"),
        `${back.reduce((sum, p) => sum + p.olStarts, 0)} of ${teamOlStarts} team OL starts (${chartOlStarts} on this chart)`),
      metric("off-snaps", "Returning offensive snaps", LISTED_OFFENSE_SNAPS, p => p.snaps?.offense_snaps, count("snap"), snapDetail),
    ],
    defense: [
      metric("tkl", "Total tackles", TEAM_TOTALS.tackles_total, p => p.defense?.tackles_total, count("tackle")),
      metric("tfl", "Tackles for loss", TEAM_TOTALS.tfl, p => p.defense?.tfl, count("TFL", "TFL")),
      metric("sacks", "Sacks", TEAM_TOTALS.sacks, p => p.defense?.sacks, count("sack")),
      metric("int", "Interceptions", TEAM_TOTALS.interceptions, p => p.defense?.interceptions, count("interception")),
      metric("pbu", "Pass breakups", TEAM_TOTALS.pass_breakups, p => p.defense?.pass_breakups, count("pass breakup")),
      metric("ff", "Forced fumbles", TEAM_TOTALS.forced_fumbles, p => p.defense?.forced_fumbles, count("forced fumble")),
      metric("def-snaps", "Returning defensive snaps", LISTED_DEFENSE_SNAPS, p => p.snaps?.defense_snaps, count("snap"), snapDetail),
    ],
    specialTeams: [
      metric("fg", "Field goals made", TEAM_TOTALS.fg_made, p => p.special?.kicking?.fg_made, count("field goal")),
      metric("punts", "Punts", TEAM_TOTALS.punts, p => p.special?.punting?.punts, count("punt")),
      metric("kr", "Kick return yards", TEAM_TOTALS.kick_return_yards, p => p.special?.kick_returns?.yards, count("yard")),
      metric("pr", "Punt return yards", TEAM_TOTALS.punt_return_yards, p => p.special?.punt_returns?.yards, count("yard")),
    ],
  };
}

export function missingStatsPlayers(): string[] {
  return PLAYERS.filter((player) => !STATS_BY_ID.has(player.id)).map((player) => player.id);
}
