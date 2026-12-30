import assert from "node:assert/strict";
import test from "node:test";
import { authenticate, canEditRoster, canSyncTargets } from "../src/lib/editor";
import { fetchGoogleSheetsWorkbook } from "../src/lib/googleSheets";
import {
  enrichTargetsWithPff,
  matchPffPlayer,
  PFF_DIRECTORY_SEED_URL,
  parsePffTeamHtml,
  parsePffTeamsDirectory,
  resolvePffTeamSlug,
} from "../src/lib/pffEnricher";
import { isUwConnection, matchTargetToArrival, normalizePositionTab } from "../src/lib/targets";
import { isInfoTab, isTargetPositionTab, parseInfoTab, parseTargetSheetTab } from "../src/lib/targetsParser";

test("parseTargetSheetTab handles RB screenshot layout with tier in A1 and duplicate YARDS/TD", () => {
  const rows = [
    ["P4 STARTERS", "TEAM", "", "", "CARRIES", "YARDS", "TOUCHDOWNS", "CATCHES", "YARDS", "TOUCHDOWNS", "PFF Grade"],
    ["Antwan Raymond", "Rutgers", "offered by Scottie", "", "162", "810", "6", "15", "181", "1", "78.4"],
    ["Fame Ijeboi", "Purdue", "", "Entering", "204", "831", "11", "24", "179", "1", ""],
    [],
    ["G5/FCS"],
    ["Kam Davis", "Liberty", "", "", "158", "1,011", "14", "3", "9", "1", ""],
    [],
    ["P4 BACKUPS"],
    ["Kyson Brown", "ASU", "", "Entering", "76", "389", "1", "21", "114", "", ""],
  ];

  const board = parseTargetSheetTab("RB", rows);
  assert.ok(board);
  assert.equal(board.tab, "RB");
  assert.equal(board.roomPosition, "RB");
  assert.deepEqual(board.tiers, ["P4 STARTERS", "G5/FCS", "P4 BACKUPS"]);
  assert.deepEqual(
    board.statColumns.map((c) => [c.key, c.label]),
    [
      ["carries", "Car"],
      ["rush_yards", "Rush Yds"],
      ["rush_td", "Rush TD"],
      ["catches", "Rec"],
      ["rec_yards", "Rec Yds"],
      ["rec_td", "Rec TD"],
    ],
  );
  assert.equal(board.players.length, 4);

  const antwan = board.players[0];
  assert.equal(antwan.tier, "P4 STARTERS");
  assert.equal(antwan.notes, "offered by Scottie");
  assert.equal(antwan.entering, false);
  assert.equal(antwan.pffGrade, 78.4);
  assert.equal(antwan.stats.rush_yards, 810);
  assert.equal(antwan.stats.rec_yards, 181);
  assert.equal(antwan.stats.rush_td, 6);
  assert.equal(antwan.stats.rec_td, 1);

  const fame = board.players[1];
  assert.equal(fame.entering, true);
  assert.equal(fame.pffGrade, null);

  const kam = board.players[2];
  assert.equal(kam.tier, "G5/FCS");
  assert.equal(kam.stats.rush_yards, 1011);

  const kyson = board.players[3];
  assert.equal(kyson.tier, "P4 BACKUPS");
  assert.equal(kyson.entering, true);
  assert.equal(kyson.stats.rec_td, null);
});

test("parseTargetSheetTab handles EDGE screenshot layout with blank A1 and tier in row 1", () => {
  const rows = [
    ["", "TEAM", "", "", "HEIGHT", "WEIGHT", "SNAPS", "TACKLES", "PRESSURES", "SACKS"],
    ["P4 STARTERS"],
    ["Wendell Gregory", "Kansas State", "", "Entering", "6'3\"", "265", "535", "33", "28", "3"],
    ["Zahir Mathis", "Maryland", "Injury", "", "6'6\"", "240", "", "", "", ""],
    [],
    ["G5/FCS STARTERS"],
    ["Matthew Stenbroten", "NDSU", "", "Entering", "6'4\"", "250", "609", "41", "49", "4"],
    [],
    ["BACKUPS"],
    ["Elijah Rushing", "Oregon", "offered by UW", "", "6'6\"", "290", "184", "9", "5", "1"],
  ];

  const board = parseTargetSheetTab("EDGE", rows);
  assert.ok(board);
  assert.equal(board.tab, "EDGE");
  assert.deepEqual(board.tiers, ["P4 STARTERS", "G5/FCS STARTERS", "BACKUPS"]);
  assert.equal(board.statColumns.find((c) => c.key === "height")?.numeric, false);
  assert.equal(board.statColumns.find((c) => c.key === "height")?.kind, "height");
  assert.equal(board.statColumns.find((c) => c.key === "weight")?.kind, "weight");
  assert.equal(board.statColumns.find((c) => c.key === "snaps")?.kind, "snaps");
  assert.equal(board.players[0].entering, true);
  assert.equal(board.players[0].stats.height, "6'3\"");
  assert.equal(board.players[0].stats.snaps, 535);
  assert.equal(board.players[1].notes, "Injury");
  assert.equal(board.players[1].stats.snaps, null);
  assert.equal(board.players[3].notes, "offered by UW");
  assert.equal(board.players[3].tier, "BACKUPS");
});

test("tab discovery ignores helper tabs and reads _Info attribution", () => {
  assert.equal(isTargetPositionTab("RB"), true);
  assert.equal(isTargetPositionTab("EDGE"), true);
  assert.equal(isTargetPositionTab("Safeties"), true);
  assert.equal(isTargetPositionTab("RB Targets"), true);
  assert.equal(isTargetPositionTab("_Info"), false);
  assert.equal(isTargetPositionTab("README"), false);
  assert.equal(isTargetPositionTab("Notes"), false);
  assert.equal(isInfoTab("_Info"), true);
  assert.equal(isInfoTab("Info"), true);
  assert.equal(normalizePositionTab("OT")?.roomPosition, "OL");
  assert.equal(
    parseInfoTab([["Attribution", "Curated with HuskyScout · Dub'd Up Huskies"]]).attribution,
    "Curated with HuskyScout · Dub'd Up Huskies",
  );
});

test("parsePffTeamsDirectory and resolvePffTeamSlug map FBS and FCS aliases", () => {
  const sampleHtml = `
    franchiseId:1,slug:"arizona-state-sun-devils",city:"Arizona State",nickname:"Sun Devils",name:"Arizona State Sun Devils",abbreviation:"AZST",displayAbbreviation:"ASU"
    franchiseId:2,slug:"florida-state-seminoles",city:"Florida State",nickname:"Seminoles",name:"Florida State Seminoles",abbreviation:"FLST",displayAbbreviation:"FSU"
    franchiseId:3,slug:"north-dakota-state-bison",city:"North Dakota State",nickname:"Bison",name:"North Dakota State Bison",abbreviation:"NDSU",displayAbbreviation:"NDSU"
    franchiseId:4,slug:"new-mexico-state-aggies",city:"New Mexico State",nickname:"Aggies",name:"New Mexico State Aggies",abbreviation:"NMST",displayAbbreviation:"NMSU"
    franchiseId:5,slug:"middle-tennessee-blue-raiders",city:"Middle Tennessee",nickname:"Blue Raiders",name:"Middle Tennessee Blue Raiders",abbreviation:"MTSU",displayAbbreviation:"MTSU"
    franchiseId:6,slug:"northern-arizona-lumberjacks",city:"Northern Arizona",nickname:"Lumberjacks",name:"Northern Arizona Lumberjacks",abbreviation:"NAU",displayAbbreviation:"NAU"
    franchiseId:7,slug:"western-michigan-broncos",city:"Western Michigan",nickname:"Broncos",name:"Western Michigan Broncos",abbreviation:"WMU",displayAbbreviation:"WMU"
    franchiseId:8,slug:"georgia-southern-eagles",city:"Georgia Southern",nickname:"Eagles",name:"Georgia Southern Eagles",abbreviation:"GASO",displayAbbreviation:"GS"
    franchiseId:9,slug:"jacksonville-state-gamecocks",city:"Jacksonville State",nickname:"Gamecocks",name:"Jacksonville State Gamecocks",abbreviation:"JXST",displayAbbreviation:"JSU"
    franchiseId:10,slug:"miami-oh-redhawks",city:"Miami (OH)",nickname:"RedHawks",name:"Miami (OH) RedHawks",abbreviation:"MIAOH",displayAbbreviation:"M-OH"
    franchiseId:11,slug:"pittsburgh-panthers",city:"Pittsburgh",nickname:"Panthers",name:"Pittsburgh Panthers",abbreviation:"PITT",displayAbbreviation:"PITT"
    franchiseId:12,slug:"california-golden-bears",city:"California",nickname:"Golden Bears",name:"California Golden Bears",abbreviation:"CAL",displayAbbreviation:"CAL"
  `;
  const dir = parsePffTeamsDirectory(sampleHtml);
  assert.equal(dir.length, 12);
  assert.equal(resolvePffTeamSlug("ASU", dir), "arizona-state-sun-devils");
  assert.equal(resolvePffTeamSlug("FSU", dir), "florida-state-seminoles");
  assert.equal(resolvePffTeamSlug("NDSU", dir), "north-dakota-state-bison");
  assert.equal(resolvePffTeamSlug("NMSU", dir), "new-mexico-state-aggies");
  assert.equal(resolvePffTeamSlug("MTSU", dir), "middle-tennessee-blue-raiders");
  assert.equal(resolvePffTeamSlug("NAU", dir), "northern-arizona-lumberjacks");
  assert.equal(resolvePffTeamSlug("W. Michigan", dir), "western-michigan-broncos");
  assert.equal(resolvePffTeamSlug("GA Southern", dir), "georgia-southern-eagles");
  assert.equal(resolvePffTeamSlug("Jax State", dir), "jacksonville-state-gamecocks");
  assert.equal(resolvePffTeamSlug("Miami-OH", dir), "miami-oh-redhawks");
  assert.equal(resolvePffTeamSlug("Pitt", dir), "pittsburgh-panthers");
  assert.equal(resolvePffTeamSlug("Cal", dir), "california-golden-bears");
});

test("parsePffTeamHtml keeps rank/total row-scoped and merges $R snaps/bio", () => {
  const html = `
    <table><tbody>
      <tr>
        <td><div><span data-grades-position-rank=""><span class="ord">184<span>th</span></span> of <!-- -->509</span></div></td>
        <th><a href="/ncaa/players/antwan-raymond/190489" data-section-row-id="190489" data-grades-player-position="hb"><span data-grades-player-name="">Antwan Raymond</span></a></th>
      </tr>
      <tr>
        <td><div><span data-grades-position-rank="">-</span></div></td>
        <th><a href="/ncaa/players/jaiden-thomas/222222" data-section-row-id="222222" data-grades-player-position="hb"><span data-grades-player-name="">Jai&#x27;Den Thomas</span></a></th>
      </tr>
    </tbody></table>
    <script>
      rows:$R[10]={playerId:$R[11]=[190489,222222],playerSlug:$R[12]=["antwan-raymond","jaiden-thomas"],name:$R[13]=["Antwan Raymond","Jai'Den Thomas"],jerseyNumber:$R[14]=["03","09"],teamSlug:$R[15]=["rutgers-scarlet-knights","rutgers-scarlet-knights"],rank:$R[16]=[184,null],qualifies:$R[17]=[!0,!1],overall:$R[18]=[null,null],snaps:$R[19]=[480,19],draftYear:$R[20]=[2029,2029],bio:$R[21]={heightInches:$R[22]=[71,69],weightLbs:$R[23]=[205,190]}}
    </script>
  `;
  const players = parsePffTeamHtml(html, "rutgers-scarlet-knights");
  assert.equal(players.length, 2);
  const antwan = players.find((p) => p.playerId === 190489)!;
  assert.equal(antwan.rank, 184);
  assert.equal(antwan.total, 509);
  assert.equal(antwan.snaps, 480);
  assert.equal(antwan.heightInches, 71);
  assert.equal(antwan.weightLbs, 205);

  const jaiden = players.find((p) => p.playerId === 222222)!;
  assert.equal(jaiden.name, "Jai'Den Thomas");
  assert.equal(jaiden.rank, null);
  assert.equal(jaiden.total, null);
  assert.equal(jaiden.snaps, 19);

  // Fuzzy match works with apostrophe/nickname variance, stays position-safe.
  const matched = matchPffPlayer({ name: "Jaiden Thomas", roomPosition: "RB" }, players);
  assert.equal(matched?.playerId, 222222);
  const wrongPos = matchPffPlayer({ name: "J. Thomas", roomPosition: "OL" }, players);
  assert.equal(wrongPos, null);
});

test("matchTargetToArrival and isUwConnection work cleanly", () => {
  const arrivals = [
    {
      id: 1,
      revision: 1,
      name: "Rod Robinson",
      school: "UAB",
      position: "RB" as const,
      stage: "Committed" as const,
      announced: "2026-12-28",
      source: "https://x.com/UW_Football/status/123",
    },
  ];
  assert.equal(matchTargetToArrival({ name: "Rod Robinson II", team: "UAB" }, arrivals)?.id, 1);
  assert.equal(matchTargetToArrival({ name: "Someone Else", team: "UAB" }, arrivals), null);
  assert.equal(isUwConnection("offered by Scottie"), true);
  assert.equal(isUwConnection("followed by Walters"), true);
  assert.equal(isUwConnection("likely draft"), false);
  assert.equal(isUwConnection("Injury"), false);
});

test("authenticate scopes PORTAL_TARGETS_KEY separately from editor and owner keys", () => {
  const env = {
    PORTAL_OWNER_KEY: "owner-secret-123",
    PORTAL_EDITOR_KEY_Alex: "editor-secret-456",
    PORTAL_TARGETS_KEY_Scout: "targets-secret-789",
  };
  const owner = authenticate(new Request("https://dawgportal.com", { headers: { Authorization: "Bearer owner-secret-123" } }), env);
  const editor = authenticate(new Request("https://dawgportal.com", { headers: { Authorization: "Bearer editor-secret-456" } }), env);
  const scout = authenticate(new Request("https://dawgportal.com", { headers: { Authorization: "Bearer targets-secret-789" } }), env);

  assert.equal(owner?.role, "owner");
  assert.equal(canEditRoster(owner), true);
  assert.equal(canSyncTargets(owner), true);

  assert.equal(editor?.role, "editor");
  assert.equal(canEditRoster(editor), true);
  assert.equal(canSyncTargets(editor), true);

  assert.equal(scout?.role, "targets");
  assert.equal(scout?.owner, false);
  assert.equal(scout?.name, "Scout");
  assert.equal(canEditRoster(scout), false);
  assert.equal(canSyncTargets(scout), true);
});

test("fetchGoogleSheetsWorkbook reads hidden _Info tab and preserves untrimmed tab names in range requests", async () => {
  const seenUrls: string[] = [];
  const mockFetch: typeof fetch = async (input) => {
    const url = String(input);
    seenUrls.push(url);
    if (!url.includes("/values:batchGet")) {
      return Response.json({
        properties: { title: "UW Targets" },
        sheets: [
          { properties: { title: "_Info", hidden: true } },
          { properties: { title: "QB", hidden: true } },
          { properties: { title: "RB ", hidden: false } },
        ],
      });
    }
    const parsed = new URL(url);
    assert.deepEqual(parsed.searchParams.getAll("ranges"), ["'_Info'!A1:Z250", "'RB '!A1:Z250"]);
    return Response.json({
      valueRanges: [
        { values: [["Attribution", "Curated with Scout"]] },
        {
          values: [
            ["P4 STARTERS", "TEAM", "", "", "CARRIES", "YARDS"],
            ["Antwan Raymond", "Rutgers", "offered by Scottie", "Entering", "162", "810"],
          ],
        },
      ],
    });
  };

  const workbook = await fetchGoogleSheetsWorkbook(
    {
      GOOGLE_SHEETS_SPREADSHEET_ID: "testSpreadsheet123456",
      GOOGLE_SHEETS_API_KEY: "test-api-key-123456",
    },
    mockFetch,
  );
  assert.equal(seenUrls.length, 2);
  assert.equal(workbook.attributionFromSheet, "Curated with Scout");
  assert.deepEqual(workbook.boards.map((b) => b.tab), ["RB"]);
  assert.equal(workbook.boards[0].players.length, 1);
});

test("enrichTargetsWithPff caps failed live team fetches at maxLiveTeamFetches", async () => {
  const directoryHtml = `
    franchiseId:1,slug:"rutgers-scarlet-knights",city:"Rutgers",nickname:"Scarlet Knights",name:"Rutgers Scarlet Knights",abbreviation:"RUTG",displayAbbreviation:"RUTG"
    franchiseId:2,slug:"purdue-boilermakers",city:"Purdue",nickname:"Boilermakers",name:"Purdue Boilermakers",abbreviation:"PUR",displayAbbreviation:"PUR"
    franchiseId:3,slug:"oregon-ducks",city:"Oregon",nickname:"Ducks",name:"Oregon Ducks",abbreviation:"ORE",displayAbbreviation:"ORE"
    franchiseId:4,slug:"georgia-bulldogs",city:"Georgia",nickname:"Bulldogs",name:"Georgia Bulldogs",abbreviation:"UGA",displayAbbreviation:"UGA"
  `;
  const mem = new Map<string, { fetchedAt: string; data: unknown }>();
  const cache = {
    async get(key: string) { return mem.get(key) ?? null; },
    async set(key: string, fetchedAt: string, data: unknown) { mem.set(key, { fetchedAt, data }); },
  };
  const board = parseTargetSheetTab("RB", [
    ["P4 STARTERS", "TEAM", "CARRIES"],
    ["Player One", "Rutgers", "100"],
    ["Player Two", "Purdue", "110"],
    ["Player Three", "Oregon", "120"],
    ["Player Four", "Georgia", "130"],
  ]);
  assert.ok(board);

  let teamFetchAttempts = 0;
  const mockFetch: typeof fetch = async (input) => {
    const url = String(input);
    if (url === PFF_DIRECTORY_SEED_URL) {
      return new Response(directoryHtml, { status: 200, headers: { "content-type": "text/html" } });
    }
    teamFetchAttempts += 1;
    return new Response("Unavailable", { status: 503 });
  };

  const { report } = await enrichTargetsWithPff([board], cache, {
    fetcher: mockFetch,
    maxLiveTeamFetches: 2,
  });
  assert.equal(teamFetchAttempts, 2);
  assert.equal(report.pendingTeams, 4);
  assert.equal(report.fetchedTeams, 0);
  assert.equal(report.matchedPlayers, 0);
});
