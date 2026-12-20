import type { Appearance, Player, Role, Status, Unit } from "./types";

type Bio = {
  classYear: string;
  height: string;
  weight: number;
  hometown: string;
};

function player(
  id: string,
  name: string,
  bio: Bio | null,
  initialStatus: Status,
  note?: string,
): Player {
  return {
    id,
    name,
    classYear: bio?.classYear ?? "",
    height: bio?.height ?? "",
    weight: bio?.weight ?? null,
    hometown: bio?.hometown ?? "",
    initialStatus,
    note,
  };
}

export const PLAYERS: Player[] = [
  player("kodi-greene", "Kodi Greene", { classYear: "1st", height: "6-6", weight: 315, hometown: "Renton, Wash." }, "back"),
  player("soane-faasolo", "Soane Faasolo", { classYear: "4th", height: "6-8", weight: 320, hometown: "East Palo Alto, Calif." }, "unmarked"),
  player("john-mills", "John Mills", { classYear: "2nd", height: "6-6", weight: 325, hometown: "San Francisco, Calif." }, "back"),
  player("geirean-hatchett", "Geirean Hatchett", { classYear: "7th", height: "6-4", weight: 310, hometown: "Ferndale, Wash." }, "graduating"),
  player("kolt-dieterich", "Kolt Dieterich", { classYear: "4th", height: "6-6", weight: 305, hometown: "Riesel, Texas" }, "back"),
  player("champ-taulealea", "Champ Taulealea", { classYear: "2nd", height: "6-5", weight: 340, hometown: "Milpitas, Calif." }, "back"),
  player(
    "drew-azzopardi",
    "Drew Azzopardi",
    { classYear: "5th", height: "6-7", weight: 325, hometown: "Pacifica, Calif." },
    "graduating",
    "Senior Bowl invite · NFL prospect",
  ),
  player("justin-hylkema", "Justin Hylkema", { classYear: "3rd", height: "6-7", weight: 320, hometown: "Santa Clara, Calif." }, "unmarked"),
  player("decker-degraaf", "Decker DeGraaf", { classYear: "3rd", height: "6-4", weight: 250, hometown: "San Dimas, Calif." }, "waiting"),
  player("baron-naone", "Baron Naone", { classYear: "2nd", height: "6-4", weight: 260, hometown: "West Linn, Ore." }, "back"),
  player("kade-eldridge", "Kade Eldridge", { classYear: "4th", height: "6-4", weight: 250, hometown: "Lynden, Wash." }, "unmarked"),
  player("demond-williams-jr", "Demond Williams Jr.", { classYear: "3rd", height: "5-11", weight: 190, hometown: "Chandler, Ariz." }, "back"),
  player("elijah-brown", "Elijah Brown", { classYear: "3rd", height: "6-2", weight: 215, hometown: "Huntington Beach, Calif." }, "unmarked"),
  player("jayden-limar", "Jayden Limar", { classYear: "4th", height: "5-10", weight: 200, hometown: "Lake Stevens, Wash." }, "back"),
  player("brian-bonner-jr", "Brian Bonner Jr.", { classYear: "1st", height: "6-0", weight: 205, hometown: "Santa Clarita, Calif." }, "waiting"),
  player("trey-cooley", "Trey Cooley", { classYear: "6th", height: "5-11", weight: 210, hometown: "Raleigh, N.C." }, "unmarked"),
  player("chris-lawson", "Chris Lawson", { classYear: "2nd", height: "6-0", weight: 185, hometown: "San Francisco, Calif." }, "back"),
  player("justice-williams", "Justice Williams", { classYear: "3rd", height: "6-4", weight: 220, hometown: "Westlake Village, Calif." }, "unmarked"),
  player("jordan-clay", "Jordan Clay", { classYear: "1st", height: "6-2", weight: 215, hometown: "San Antonio, Texas" }, "unmarked"),
  player("dezmen-roebuck", "Dezmen Roebuck", { classYear: "2nd", height: "5-11", weight: 190, hometown: "Marana, Ariz." }, "back"),
  player("mason-james", "Mason James", { classYear: "1st", height: "5-11", weight: 185, hometown: "Norman, Okla." }, "unmarked"),
  player("rashid-williams", "Rashid Williams", { classYear: "4th", height: "6-1", weight: 205, hometown: "Brentwood, Calif." }, "waiting"),
  player("trez-davis", "Trez Davis", { classYear: "1st", height: "6-0", weight: 195, hometown: "West Monroe, La." }, "unmarked"),
  player("jacob-lane", "Jacob Lane", { classYear: "4th", height: "6-5", weight: 260, hometown: "Puyallup, Wash." }, "back"),
  player("logan-george", "Logan George", { classYear: "4th", height: "6-4", weight: 265, hometown: "Pocatello, Idaho" }, "unmarked"),
  player("elinneus-davis", "Elinneus Davis", { classYear: "4th", height: "6-3", weight: 315, hometown: "Moorhead, Minn." }, "back"),
  player("kai-mcclendon", "Kai McClendon", { classYear: "3rd", height: "6-2", weight: 325, hometown: "Gulfport, Miss." }, "unmarked"),
  player("darin-conley", "Darin Conley", { classYear: "4th", height: "6-3", weight: 290, hometown: "Kansas City, Mo." }, "back"),
  player("desean-watts", "DeSean Watts", { classYear: "4th", height: "6-0", weight: 315, hometown: "Fresno, Calif." }, "back"),
  player("isaiah-ward", "Isaiah Ward", { classYear: "5th", height: "6-4", weight: 240, hometown: "Ontario, Calif." }, "graduating"),
  player("ramzak-fruean", "Ramzak Fruean", { classYear: "1st", height: "6-5", weight: 235, hometown: "Nanakuli, Hawai'i" }, "unmarked"),
  player("zaydrius-rainey-sale", "Zaydrius Rainey-Sale", { classYear: "2nd", height: "6-2", weight: 240, hometown: "Tacoma, Wash." }, "back"),
  player("xeree-alexander", "Xe'Ree Alexander", { classYear: "4th", height: "6-1", weight: 240, hometown: "Auburn, Wash." }, "waiting"),
  player("jacob-manu", "Jacob Manu", { classYear: "5th", height: "5-10", weight: 225, hometown: "Santa Ana, Calif." }, "graduating"),
  player("buddah-al-uqdah", "Buddah Al-Uqdah", { classYear: "5th", height: "5-10", weight: 230, hometown: "S. Central Los Angeles, Calif." }, "unmarked"),
  player("rahshawn-clark", "Rahshawn Clark", { classYear: "3rd", height: "6-0", weight: 200, hometown: "Seattle, Wash." }, "waiting"),
  player("jeron-jones", "Jeron Jones", { classYear: "1st", height: "5-11", weight: 190, hometown: "Mission Viejo, Calif." }, "back"),
  player("dylan-robinson", "Dylan Robinson", { classYear: "2nd", height: "6-3", weight: 210, hometown: "La Verne, Calif." }, "back"),
  player("emmanuel-karnley", "Emmanuel Karnley", { classYear: "4th", height: "6-1", weight: 195, hometown: "Antioch, Calif." }, "waiting"),
  player("elias-johnson", "Elias Johnson", { classYear: "3rd", height: "6-2", weight: 185, hometown: "Tualatin, Ore." }, "unmarked"),
  player("rylon-dillard-allen", "Rylon Dillard-Allen", { classYear: "2nd", height: "5-11", weight: 185, hometown: "Phoenix, Ariz." }, "waiting"),
  player("gavin-day", "Gavin Day", { classYear: "1st", height: "6-3", weight: 195, hometown: "Las Vegas, Nev." }, "unmarked"),
  player("alex-mclaughlin", "Alex McLaughlin", { classYear: "4th", height: "6-2", weight: 205, hometown: "Chandler, Ariz." }, "back"),
  player("rahim-wright-jr", "Rahim Wright Jr.", { classYear: "3rd", height: "5-10", weight: 195, hometown: "Fontana, Calif." }, "unmarked"),
  player(
    "dcb",
    "Derek Colman-Brusa",
    { classYear: "1st", height: "", weight: 0, hometown: "Seattle, Wash." },
    "back",
    "Defensive tackle · + DCB on Softy's chart",
  ),
  player("tyler-robles", "Tyler Robles", { classYear: "4th", height: "5-7", weight: 180, hometown: "Encinitas, Calif." }, "waiting"),
  player("hunter-green", "Hunter Green", { classYear: "5th", height: "6-4", weight: 235, hometown: "Redmond, Wash." }, "graduating"),
  player("luke-dunne", "Luke Dunne", { classYear: "4th", height: "6-2", weight: 215, hometown: "Benalla, Australia" }, "unmarked"),
  player("ryan-kean", "Ryan Kean", { classYear: "5th", height: "6-0", weight: 215, hometown: "Corona, Calif." }, "unmarked"),
  player("elijah-durr", "Elijah Durr", { classYear: "1st", height: "6-0", weight: 190, hometown: "Los Angeles, Calif." }, "unmarked"),
];

let appearanceOrder = 0;

function slot(
  unit: Unit,
  group: string,
  groupLabel: string,
  playerId: string,
  number: string,
  role: Role,
  orAfter = false,
): Appearance {
  appearanceOrder += 1;
  return {
    id: `${unit}-${group}-${playerId}-${appearanceOrder}`,
    playerId,
    unit,
    group,
    groupLabel,
    number,
    role,
    orAfter,
    order: appearanceOrder,
  };
}

export const APPEARANCES: Appearance[] = [
  slot("offense", "LT", "Left Tackle", "kodi-greene", "76", "starter"),
  slot("offense", "LT", "Left Tackle", "soane-faasolo", "68", "backup"),
  slot("offense", "LG", "Left Guard", "john-mills", "72", "starter"),
  slot("offense", "LG", "Left Guard", "geirean-hatchett", "56", "backup"),
  slot("offense", "C", "Center", "kolt-dieterich", "55", "co-starter", true),
  slot("offense", "C", "Center", "geirean-hatchett", "56", "co-starter"),
  slot("offense", "RG", "Right Guard", "champ-taulealea", "73", "starter"),
  slot("offense", "RG", "Right Guard", "geirean-hatchett", "56", "backup"),
  slot("offense", "RT", "Right Tackle", "drew-azzopardi", "74", "starter"),
  slot("offense", "RT", "Right Tackle", "justin-hylkema", "70", "backup"),
  slot("offense", "TE", "Tight End", "decker-degraaf", "86", "co-starter", true),
  slot("offense", "TE", "Tight End", "baron-naone", "85", "co-starter"),
  slot("offense", "TE", "Tight End", "kade-eldridge", "44", "backup"),
  slot("offense", "QB", "Quarterback", "demond-williams-jr", "1", "starter"),
  slot("offense", "QB", "Quarterback", "elijah-brown", "7", "backup"),
  slot("offense", "RB", "Running Back", "jayden-limar", "17", "co-starter", true),
  slot("offense", "RB", "Running Back", "brian-bonner-jr", "34", "co-starter"),
  slot("offense", "RB", "Running Back", "trey-cooley", "22", "backup"),
  slot("offense", "WR1", "Wide Receiver", "chris-lawson", "8", "starter"),
  slot("offense", "WR1", "Wide Receiver", "justice-williams", "16", "backup", true),
  slot("offense", "WR1", "Wide Receiver", "jordan-clay", "11", "backup"),
  slot("offense", "WR2", "Wide Receiver", "dezmen-roebuck", "2", "starter"),
  slot("offense", "WR2", "Wide Receiver", "mason-james", "6", "backup"),
  slot("offense", "WR3", "Wide Receiver", "rashid-williams", "3", "starter"),
  slot("offense", "WR3", "Wide Receiver", "trez-davis", "12", "backup"),

  slot("defense", "EDGE1", "Edge", "jacob-lane", "48", "starter"),
  slot("defense", "EDGE1", "Edge", "logan-george", "12", "backup"),
  slot("defense", "DT1", "Defensive Tackle", "elinneus-davis", "90", "starter"),
  slot("defense", "DT1", "Defensive Tackle", "dcb", "5", "backup"),
  slot("defense", "DT1", "Defensive Tackle", "kai-mcclendon", "18", "backup"),
  slot("defense", "DT2", "Defensive Tackle", "darin-conley", "33", "starter"),
  slot("defense", "DT2", "Defensive Tackle", "desean-watts", "58", "backup"),
  slot("defense", "EDGE2", "Edge", "isaiah-ward", "91", "starter"),
  slot("defense", "EDGE2", "Edge", "ramzak-fruean", "11", "backup"),
  slot("defense", "LB1", "Linebacker", "zaydrius-rainey-sale", "23", "co-starter", true),
  slot("defense", "LB1", "Linebacker", "xeree-alexander", "10", "co-starter"),
  slot("defense", "LB2", "Linebacker", "jacob-manu", "9", "starter"),
  slot("defense", "LB2", "Linebacker", "buddah-al-uqdah", "0", "backup"),
  slot("defense", "NICKEL", "Nickel", "rahshawn-clark", "2", "co-starter", true),
  slot("defense", "NICKEL", "Nickel", "jeron-jones", "24", "co-starter"),
  slot("defense", "CB1", "Cornerback", "dylan-robinson", "6", "starter"),
  slot("defense", "CB1", "Cornerback", "jeron-jones", "24", "backup"),
  slot("defense", "CB2", "Cornerback", "emmanuel-karnley", "3", "starter"),
  slot("defense", "CB2", "Cornerback", "elias-johnson", "26", "backup"),
  slot("defense", "S1", "Safety", "rylon-dillard-allen", "4", "starter"),
  slot("defense", "S1", "Safety", "gavin-day", "21", "backup"),
  slot("defense", "S2", "Safety", "alex-mclaughlin", "7", "starter"),
  slot("defense", "S2", "Safety", "rahim-wright-jr", "15", "backup"),

  slot("specialists", "FG", "FG / PAT", "tyler-robles", "95", "starter"),
  slot("specialists", "KO", "Kickoff", "hunter-green", "93", "starter"),
  slot("specialists", "P", "Punter", "hunter-green", "93", "starter"),
  slot("specialists", "H", "Holder", "luke-dunne", "45", "starter"),
  slot("specialists", "LS", "Long Snapper", "ryan-kean", "53", "starter"),
  slot("specialists", "PR", "Punt Return", "dezmen-roebuck", "2", "starter"),
  slot("specialists", "KOR", "Kick Return", "elijah-durr", "17", "starter"),
];

export const PLAYER_BY_ID = new Map(PLAYERS.map((item) => [item.id, item]));

export const SNAPSHOT_LABEL = "Softy's Dec 18, 2026 snapshot";

export function initialStatusMap(): Record<string, Status> {
  return Object.fromEntries(PLAYERS.map((item) => [item.id, item.initialStatus]));
}

export function appearancesFor(playerId: string): Appearance[] {
  return APPEARANCES.filter((item) => item.playerId === playerId);
}

// Fold backup assignments into one row per player and unit. Keep distinct
// starting jobs (such as kickoff and punter) in their own position groups.
export function depthRows(appearances: Appearance[], matchIds?: ReadonlySet<string>): Appearance[] {
  const primary = new Map<string, Appearance>();
  const key = (item: Appearance) => `${item.unit}:${item.playerId}`;
  const priority = (item: Appearance) =>
    (matchIds?.has(item.id) ? 2 : 0) + (item.role === "backup" ? 0 : 1);
  for (const item of appearances) {
    const current = primary.get(key(item));
    if (!current || priority(item) > priority(current)) primary.set(key(item), item);
  }
  return appearances.filter(item => item.role === "starter" || primary.get(key(item)) === item);
}

export function depthSlidesFor(
  playerId: string,
  context?: { unit: Unit; group: string },
): { slides: Appearance[]; initialIndex: number; groupLabel: string } {
  const anchor =
    (context &&
      APPEARANCES.find(
        (item) => item.playerId === playerId && item.unit === context.unit && item.group === context.group,
      )) ||
    (context && APPEARANCES.find((item) => item.unit === context.unit && item.group === context.group)) ||
    appearancesFor(playerId)[0];

  if (!anchor) {
    return { slides: [], initialIndex: 0, groupLabel: "" };
  }

  const seen = new Set<string>();
  const slides: Appearance[] = [];
  for (const item of APPEARANCES) {
    if (item.unit !== anchor.unit || item.group !== anchor.group) continue;
    if (seen.has(item.playerId)) continue;
    seen.add(item.playerId);
    slides.push(item);
  }

  const foundIndex = slides.findIndex((item) => item.playerId === playerId);
  return {
    slides,
    initialIndex: foundIndex >= 0 ? foundIndex : 0,
    groupLabel: anchor.groupLabel,
  };
}
