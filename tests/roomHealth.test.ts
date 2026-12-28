import assert from "node:assert/strict";
import test from "node:test";
import type { Arrival } from "../src/lib/portal";
import { project } from "../src/lib/projection";
import { buildRoomHealth, summarizeProjectedUnit } from "../src/lib/roomHealth";
import { initialStatusMap } from "../src/lib/roster";
import { SQUAD } from "../src/lib/squad";

const sampleTransfer: Arrival = {
  id: 7,
  revision: 1,
  name: "Jordan Portal",
  school: "Oregon State",
  position: "OL",
  stage: "Committed",
  announced: "2026-12-27",
  source: "https://example.org/transfer",
};

test("buildRoomHealth reconciles room counts, OL starts, PFF averages, and need levels", () => {
  const statuses = { ...Object.fromEntries(SQUAD.map(({ id }) => [id, "waiting"])), ...initialStatusMap() };
  const rooms = buildRoomHealth(statuses, [sampleTransfer]);

  assert.equal(rooms.length, 11);
  assert.equal(rooms.reduce((sum, r) => sum + r.back + r.waiting + r.gone, 0), SQUAD.length);

  const ol = rooms.find((r) => r.position === "OL")!;
  assert.equal(ol.experienceUnit, "starts");
  assert.equal(ol.incoming, 1);
  assert.ok(ol.experienceBack >= 0 && ol.experienceGone > 0);
  // Incoming transfer lifts OL out of the zero-incoming high-need rule.
  assert.notEqual(ol.needLevel, "high");

  const st = rooms.find((r) => r.position === "ST")!;
  assert.equal(st.experienceUnit, null);
  assert.equal(st.experienceBack, 0);

  statuses["demond-williams-jr"] = "portal";
  const after = buildRoomHealth(statuses, []);
  const qb = after.find((r) => r.position === "QB")!;
  assert.equal(qb.portalOut, 1);
  assert.equal(qb.needLevel, "high");
});

test("summarizeProjectedUnit counts returners, waiting, transfers, freshmen, open spots, and snaps", () => {
  const statuses = { ...Object.fromEntries(SQUAD.map(({ id }) => [id, "waiting"])), ...initialStatusMap() };
  const projected = project(statuses, [sampleTransfer], false, { LT: "transfer-7" });
  const offense = summarizeProjectedUnit(projected, ["QB", "RB", "WR", "TE", "OL"], statuses);

  assert.equal(offense.totalSpots, 11);
  assert.equal(offense.transfers, 1);
  assert.equal(
    offense.returners + offense.waitingCount + offense.transfers + offense.freshmen + offense.openSpots,
    offense.totalSpots,
  );
  assert.ok(offense.returningSnaps > 0);

  const projectedWithWaiting = project(statuses, [sampleTransfer], true, {});
  const defense = summarizeProjectedUnit(projectedWithWaiting, ["EDGE", "DL", "LB", "CB", "S"], statuses);
  assert.equal(defense.totalSpots, 11);
  assert.ok(defense.waitingCount > 0);
});
