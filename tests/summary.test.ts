import assert from "node:assert/strict";
import test from "node:test";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { ProductionPanel } from "../src/components/ProductionPanel";
import { APPEARANCES, depthRows, depthSlidesFor, initialStatusMap, PLAYERS } from "../src/lib/roster";
import {
  formatPffGrade,
  LISTED_DEFENSE_SNAPS,
  LISTED_OFFENSE_SNAPS,
  missingSnapPlayers,
  pffCompactLabel,
  pffDetailLabel,
  pffGradeFor,
  pffRankFull,
  returningSnaps,
  snapCount,
  snapLabel,
} from "../src/lib/snaps";
import { isOffensiveStats, missingStatsPlayers, returningProduction, shortStatLine, STATS_BY_ID, statsFor, visibleDefenseStats } from "../src/lib/stats";
import { summarize } from "../src/lib/summary";

test("Softy snapshot starts at 16 returning starters (DCB as DT backup)", () => {
  const summary = summarize(initialStatusMap());
  assert.equal(summary.returningStarters, 16);
  assert.equal(summary.uniquePlayers, 50);
  assert.equal(summary.counts.back, 18);
  assert.equal(summary.counts.waiting, 27);
  assert.equal(summary.counts.graduating, 5);
  assert.equal(summary.counts.draft, 0);
  assert.equal(summary.counts.portal, 0);
  assert.equal(summary.goneTotal, 5);
  assert.equal("unmarked" in summary.counts, false);
  assert.equal(PLAYERS.find((player) => player.id === "drew-azzopardi")?.note, "Senior Bowl invite · NFL prospect");
  const offense = summary.units.find((unit) => unit.unit === "offense");
  const defense = summary.units.find((unit) => unit.unit === "defense");
  const specialists = summary.units.find((unit) => unit.unit === "specialists");
  assert.deepEqual(offense?.counts, { back: 9, waiting: 12, graduating: 2, draft: 0, portal: 0 });
  assert.deepEqual(defense?.counts, { back: 9, waiting: 11, graduating: 2, draft: 0, portal: 0 });
  assert.deepEqual(specialists?.counts, { back: 1, waiting: 4, graduating: 1, draft: 0, portal: 0 });
});

test("repeated players are counted once", () => {
  const hatchett = APPEARANCES.filter((item) => item.playerId === "geirean-hatchett");
  const jeron = APPEARANCES.filter((item) => item.playerId === "jeron-jones");
  const roebuck = APPEARANCES.filter((item) => item.playerId === "dezmen-roebuck");
  const green = APPEARANCES.filter((item) => item.playerId === "hunter-green");
  assert.equal(hatchett.length, 3);
  assert.equal(jeron.length, 2);
  assert.equal(roebuck.length, 2);
  assert.equal(green.length, 2);

  const statuses = initialStatusMap();
  statuses["dezmen-roebuck"] = "waiting";
  const summary = summarize(statuses);
  assert.equal(summary.returningStarters, 15);
  assert.equal(summary.counts.back, 17);
});

test("depth rows combine guard backups under Hatchett's center role and preserve position matches", () => {
  const rows = depthRows(APPEARANCES);
  const positions = (id: string) => rows.filter(item => item.playerId === id).map(item => item.group);
  assert.deepEqual(positions("geirean-hatchett"), ["C"]);
  assert.deepEqual(positions("jeron-jones"), ["NICKEL"]);
  assert.deepEqual(positions("hunter-green"), ["KO", "P"]);
  assert.deepEqual(positions("dezmen-roebuck"), ["WR2", "PR"]);
  assert.equal(new Set(rows.map(row => row.playerId)).size, PLAYERS.length);

  const assignments = APPEARANCES.filter(item => item.playerId === "geirean-hatchett");
  for (const assignment of assignments) {
    assert.deepEqual(depthRows(assignments, new Set([assignment.id])), [assignment]);
    const { slides, initialIndex } = depthSlidesFor(assignment.playerId, assignment);
    assert.equal(slides[initialIndex].id, assignment.id);
  }
});

test("every chart appearance belongs to a roster player", () => {
  const ids = new Set(PLAYERS.map((player) => player.id));
  for (const appearance of APPEARANCES) {
    assert.equal(ids.has(appearance.playerId), true, appearance.id);
  }
  assert.equal(APPEARANCES.length, 55);
});

test("every roster player has verified 2026 stats", () => {
  assert.deepEqual(missingStatsPlayers(), []);
  assert.equal(STATS_BY_ID.size, 50);
  const dcb = STATS_BY_ID.get("dcb");
  assert.equal(dcb?.games_played, 12);
  assert.equal(dcb?.games_started, 12);
  assert.equal(dcb?.defense?.tackles_total, 18);
  assert.equal(dcb?.defense?.sacks, 2);
  assert.equal(dcb?.defense?.fumble_recoveries, 1);
  const dcbSpot = APPEARANCES.find((item) => item.playerId === "dcb");
  assert.equal(dcbSpot?.group, "DT1");
  assert.equal(dcbSpot?.role, "backup");
});

test("returning production counts each Back player once", () => {
  const statuses = initialStatusMap();
  const panel = returningProduction(statuses);
  const pass = panel.offense.find((metric) => metric.key === "pass-yds");
  const rec = panel.offense.find((metric) => metric.key === "rec-yds");
  const pr = panel.specialTeams.find((metric) => metric.key === "pr");
  const tackles = panel.defense.find((metric) => metric.key === "tkl");
  assert.equal(panel.backPlayers, 18);
  assert.equal(pass?.value, 2510);
  assert.equal(rec?.value, 2136);
  assert.equal(pr?.value, 15);
  assert.equal(tackles?.value, 338);

  statuses["dezmen-roebuck"] = "waiting";
  const withoutRoebuck = returningProduction(statuses);
  assert.equal(withoutRoebuck.offense.find((metric) => metric.key === "rec-yds")?.value, 2136 - 728);
  assert.equal(withoutRoebuck.specialTeams.find((metric) => metric.key === "pr")?.value, 0);
  assert.equal(withoutRoebuck.backPlayers, 17);
});

test("portal receivers move out of Waiting with their catches, yards and touchdowns", () => {
  const statuses = initialStatusMap();
  const receiving = () => returningProduction(statuses).offense.find(metric => metric.key === "rec-yds")!;
  const before = receiving();
  statuses["rashid-williams"] = "portal";
  const after = receiving();
  assert.equal(after.waiting, before.waiting - 403);
  assert.equal(after.value, before.value);
  assert.equal(after.departing.portal, 403);
  assert.deepEqual(after.departingPlayers, [
    { id: "rashid-williams", name: "Rashid Williams", status: "portal", value: 403, detail: "34 rec · 403 yards · 3 TD" },
  ]);
  statuses["rashid-williams"] = "waiting";
  assert.deepEqual(receiving(), before);
});

test("Bonner's portal yards appear in the rushing bar even when Waiting is negative", () => {
  const statuses = initialStatusMap();
  statuses["trey-cooley"] = "graduating";
  statuses["kade-eldridge"] = "portal";
  const before = returningProduction(statuses).offense.find(metric => metric.key === "rush-yds")!;
  statuses["brian-bonner-jr"] = "portal";
  const panel = returningProduction(statuses);
  const rush = panel.offense.find(metric => metric.key === "rush-yds")!;
  assert.equal(rush.value, before.value);
  assert.equal(rush.waiting, before.waiting - 371);
  assert.equal(rush.waiting, -49);
  assert.deepEqual(rush.departing, { graduating: 177, draft: 0, portal: 383 });
  assert.deepEqual(panel.offense.flatMap(metric => metric.departingPlayers
    .filter(player => player.id === "brian-bonner-jr")
    .map(player => [metric.key, player.value])), [
    ["rush-yds", 371], ["rec-yds", 57], ["total-off", 371], ["off-snaps", 333],
  ]);

  const html = renderToStaticMarkup(createElement(ProductionPanel, {
    panel, reported: new Set(["brian-bonner-jr"]), onStats: () => {},
  }));
  const card = html.split("<article").find(part => part.includes("Rushing yards"))!;
  assert.match(card, /class="meter-portal" style="flex-grow:383"/);
  assert.match(card, /Waiting -49/);
  assert.match(card, /Brian Bonner Jr\..*Portal out.*Reported.*91 att · 371 yards · 1 TD/);
});

test("all production categories list each departing contributor once and reconcile by status", () => {
  const statuses = initialStatusMap();
  for (const [index, player] of PLAYERS.entries()) {
    statuses[player.id] = (["graduating", "draft", "portal"] as const)[index % 3];
  }
  const panel = returningProduction(statuses);
  const metrics = [...panel.offense, ...panel.defense, ...panel.specialTeams];
  assert.equal(metrics.length, 17);
  for (const { key, departing, departingPlayers } of metrics) {
    assert.ok(departingPlayers.length > 0, key);
    assert.equal(new Set(departingPlayers.map(player => player.id)).size, departingPlayers.length, key);
    const totals = { graduating: 0, draft: 0, portal: 0 };
    for (const player of departingPlayers) {
      assert.equal(player.status, statuses[player.id], key);
      assert.notEqual(player.value, 0, key);
      totals[player.status] += player.value;
    }
    assert.deepEqual(totals, departing, key);
  }
  const rush = metrics.find(metric => metric.key === "rush-yds")!;
  assert.equal(rush.departingPlayers.find(player => player.id === "elijah-brown")?.value, -46);
});

test("snap counts and position-aware lines use verified data", () => {
  assert.deepEqual(missingSnapPlayers(), []);
  assert.equal(snapCount("dcb"), 433);
  assert.equal(snapCount("tyler-robles"), null);
  assert.equal(snapCount("hunter-green"), null);
  assert.equal(snapCount("luke-dunne"), null);
  assert.equal(snapCount("ryan-kean"), null);
  assert.equal(snapCount("elijah-durr"), 6);
  assert.equal(snapLabel("tyler-robles"), "Snaps —");
  assert.equal(LISTED_OFFENSE_SNAPS, 8764);
  assert.equal(LISTED_DEFENSE_SNAPS, 8654);
  const snaps = returningSnaps(initialStatusMap());
  assert.equal(snaps.offense, 5263);
  assert.equal(snaps.defense, 4376);
  const production = returningProduction(initialStatusMap());
  assert.equal(production.offense.find((metric) => metric.key === "off-snaps")?.value, 5263);
  assert.equal(production.defense.find((metric) => metric.key === "def-snaps")?.value, 4376);
  assert.match(production.offense.find((metric) => metric.key === "ol-gs")?.detail ?? "", /40 of 60 team OL starts \(58 on this chart\)/);
  assert.match(shortStatLine("demond-williams-jr"), /389 rush yds/);
  assert.match(shortStatLine("jayden-limar"), /240 rush yds/);
  assert.match(shortStatLine("chris-lawson"), /68 rec/);
  assert.doesNotMatch(shortStatLine("chris-lawson"), /tkl/);
  assert.match(shortStatLine("hunter-green", "KO"), /34 KO/);
  assert.match(shortStatLine("hunter-green", "P"), /62 punts/);
  assert.doesNotMatch(shortStatLine("dylan-robinson"), /0 PR/);
  const hatchettCenter = APPEARANCES.find((item) => item.playerId === "geirean-hatchett" && item.group === "C");
  assert.equal(hatchettCenter?.role, "co-starter");
  assert.equal(APPEARANCES.find((item) => item.playerId === "justin-hylkema")?.number, "70");
  assert.equal(APPEARANCES.find((item) => item.playerId === "jeron-jones" && item.group === "CB1")?.number, "24");
  assert.equal(APPEARANCES.find((item) => item.playerId === "elias-johnson")?.number, "26");
});

test("depthSlidesFor returns ordered deduplicated slides for the requested position group", () => {
  const dt1 = depthSlidesFor("elinneus-davis", { unit: "defense", group: "DT1" });
  assert.deepEqual(dt1.slides.map((item) => item.playerId), ["elinneus-davis", "dcb", "kai-mcclendon"]);
  assert.equal(dt1.initialIndex, 0);
  assert.equal(dt1.groupLabel, "Defensive Tackle");

  const dcbDefault = depthSlidesFor("dcb");
  assert.deepEqual(dcbDefault.slides.map((item) => item.playerId), ["elinneus-davis", "dcb", "kai-mcclendon"]);
  assert.equal(dcbDefault.initialIndex, 1);

  const cb1 = depthSlidesFor("jeron-jones", { unit: "defense", group: "CB1" });
  assert.deepEqual(cb1.slides.map((item) => item.playerId), ["dylan-robinson", "jeron-jones"]);
  assert.equal(cb1.initialIndex, 1);

  const nickel = depthSlidesFor("jeron-jones", { unit: "defense", group: "NICKEL" });
  assert.deepEqual(nickel.slides.map((item) => item.playerId), ["rahshawn-clark", "jeron-jones"]);
  assert.equal(nickel.initialIndex, 1);

  const fg = depthSlidesFor("tyler-robles", { unit: "specialists", group: "FG" });
  assert.deepEqual(fg.slides.map((item) => item.playerId), ["tyler-robles"]);
  assert.equal(fg.initialIndex, 0);
});

test("visibleDefenseStats hides defensive stats for offensive players while keeping defense and specialists", () => {
  for (const id of ["drew-azzopardi", "dezmen-roebuck", "rashid-williams", "decker-degraaf"]) {
    const stats = statsFor(id);
    assert.equal(isOffensiveStats(stats), true, id);
    assert.equal(visibleDefenseStats(stats), null, id);
  }
  for (const [id, tackles] of [
    ["jacob-lane", 39],
    ["elijah-durr", 2],
    ["hunter-green", 3],
  ] as const) {
    const stats = statsFor(id);
    assert.equal(isOffensiveStats(stats), false, id);
    assert.equal(visibleDefenseStats(stats)?.tackles_total, tackles, id);
  }
});

test("PFF grades and position ranks cover 48 of 50 players without altering snap verification", () => {
  const withGrades = PLAYERS.filter((player) => pffGradeFor(player.id) !== null);
  const withoutGrades = PLAYERS.filter((player) => pffGradeFor(player.id) === null).map((player) => player.id);
  assert.equal(withGrades.length, 48);
  assert.deepEqual(withoutGrades, ["luke-dunne", "ryan-kean"]);

  const mclaughlin = pffGradeFor("alex-mclaughlin");
  assert.equal(mclaughlin?.overall, 91.4);
  assert.equal(pffRankFull(mclaughlin!), "2nd of 758 S");
  assert.equal(pffCompactLabel("alex-mclaughlin"), "PFF 91.4 (#2/758)");

  const roebuck = pffGradeFor("dezmen-roebuck");
  assert.equal(formatPffGrade(roebuck!.overall), "74.0");
  assert.equal(pffDetailLabel("dezmen-roebuck"), "PFF 74.0 (#167 of 1,051 WR)");

  const brown = pffGradeFor("elijah-brown");
  assert.equal(brown?.overall, 63.1);
  assert.equal(pffRankFull(brown!), "Unranked (<25% snaps)");
  assert.equal(pffCompactLabel("elijah-brown"), "PFF 63.1");

  const robles = pffGradeFor("tyler-robles");
  assert.equal(robles?.overall, 77.8);
  assert.equal(robles?.type, "FG/XP");
  assert.equal(pffCompactLabel("tyler-robles"), "PFF 77.8 FG/XP (#110/242)");
  assert.equal(snapCount("tyler-robles"), null);

  const green = pffGradeFor("hunter-green");
  assert.equal(green?.overall, 82.4);
  assert.equal(green?.type, "PUNT");
  assert.equal(pffRankFull(green!), "10th of 211 P");
  assert.equal(snapCount("hunter-green"), null);

  assert.equal(pffGradeFor("luke-dunne"), null);
  assert.equal(pffCompactLabel("luke-dunne"), null);
  assert.equal(pffGradeFor("ryan-kean"), null);
  assert.equal(pffCompactLabel("ryan-kean"), null);
});
