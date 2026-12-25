import assert from "node:assert/strict";
import test from "node:test";
import { POSITIONS, parseArrival, portalBoard, type Arrival } from "../src/lib/portal";
import { project } from "../src/lib/projection";
import { defaultStatusMap, room, SEEDED_PORTAL_IDS, SQUAD, SIGNEES } from "../src/lib/squad";
import { initialStatusMap } from "../src/lib/roster";
import { returningProduction } from "../src/lib/stats";
import { summarize } from "../src/lib/summary";

const player: Arrival = {
  id: 1, revision: 1, name: "Example Player", school: "Example State",
  position: "OL", stage: "Committed", announced: "2027-01-02", source: "https://example.org/news",
};

test("arrivals require a known stage and position, calendar date and HTTPS evidence", () => {
  assert.equal(parseArrival({ ...player, name: "  Example   Player  " })?.name, player.name);
  for (const invalid of [{ name: " " }, { school: "" }, { stage: "Target" }, { position: "XYZ" },
    { announced: "2027-02-29" }, { source: "javascript:alert(1)" }, { source: "https://user@host" }]) {
    assert.equal(parseArrival({ ...player, ...invalid }), null);
  }
});

test("room counts reconcile with unique players, including repeated WR, OL and specialist spots", () => {
  const statuses = defaultStatusMap();
  const baseline = returningProduction(statuses);
  const { rooms, outgoing, net } = portalBoard(statuses, [player]);
  assert.equal(net, 1 - SEEDED_PORTAL_IDS.length);
  assert.equal(outgoing.length, SEEDED_PORTAL_IDS.length);
  const line = rooms.find((r) => r.position === "OL")!;
  assert.equal(line.gone, 3);
  assert.equal(line.incoming, 1);
  const totals = summarize(statuses);
  for (const field of ["back", "waiting", "gone"] as const) {
    assert.equal(rooms.reduce((sum, room) => sum + room[field], 0),
      field === "gone" ? 12 : field === "waiting" ? 73 : totals.counts[field]);
  }
  assert.deepEqual(returningProduction(statuses), baseline);
  statuses["dezmen-roebuck"] = "portal";
  statuses["geirean-hatchett"] = "portal";
  statuses["jacob-lane"] = "draft";
  const changed = portalBoard(statuses, [player]);
  assert.equal(changed.net, 1 - (SEEDED_PORTAL_IDS.length + 2));
  assert.deepEqual(changed.outgoing.map((row) => row.position).sort(), ["CB", "DL", "OL", "OL", "RB", "S", "ST", "WR", "WR"]);
});

test("arrival API protects writes, prevents duplicate and stale records, and survives roster resets", async (t) => {
  // Load DB code only after isolating this test process from any real database.
  const original = { ...process.env };
  t.after(async () => {
    const db = await (globalThis as { dbLocal?: Promise<{ close(): Promise<void> }> }).dbLocal;
    await db?.close();
    process.env = original;
  });
  process.env = { ...original, DATABASE_URL: "", NODE_ENV: "production", CURSOR_APP_ID: "", PORTAL_EDITOR_KEY: "" };
  for (const name of Object.keys(process.env)) if (name.startsWith("PORTAL_")) delete process.env[name];
  const { POST: arrivals } = await import("../src/app/api/arrivals/route");
  const { POST: reset } = await import("../src/app/api/reset/route");
  const { POST: restore } = await import("../src/app/api/restore/route");
  const { POST: status } = await import("../src/app/api/status/route");
  const { GET: editor } = await import("../src/app/api/editor/route");
  const { getTracker } = await import("../src/lib/store");
  const request = (body: object, key: string) => new Request("https://example.org/api", {
    method: "POST", headers: { Authorization: "Bearer " + key }, body: JSON.stringify(body),
  });
  for (const route of [arrivals, reset, restore, status, editor]) {
    assert.equal((await route(request({}, ""))).status, 403);
  }
  process.env.PORTAL_EDITOR_KEY_Reporter = "testing";
  process.env.PORTAL_OWNER_KEY = "owner";
  const post = (body: object) => arrivals(request(body, "testing"));
  const add = { action: "add", ...player, version: 0 };
  assert.equal((await arrivals(request(add, "invalid"))).status, 403);
  assert.equal((await post({ ...add, source: "" })).status, 400);
  assert.equal((await post(add)).status, 200);
  assert.equal((await post({ ...add, version: 1, name: "EXAMPLE PLAYER" })).status, 409);
  assert.deepEqual((await getTracker()).arrivals, [player]);
  const edit = { action: "edit", ...player, stage: "Enrolled", version: 1 };
  assert.equal((await post(edit)).status, 200);
  assert.equal((await post(edit)).status, 409);
  assert.equal((await post({ ...player, version: 2, action: "remove" })).status, 409);
  for (const route of [reset, restore]) assert.equal((await route(request({ version: 2 }, "testing"))).status, 403);
  const news = { playerId: "devin-hyde", status: "portal", version: 2 };
  assert.equal((await status(request(news, "testing"))).status, 400);
  const save = () => status(request({ ...news, source: player.source }, "testing"));
  assert.deepEqual((await Promise.all([save(),save()])).map((r) => r.status).sort(), [200,409]);
  assert.equal((await getTracker()).sources["devin-hyde"], player.source);
  assert.equal((await status(request({ ...news, source: player.source, playerId: "chris-lawson", version: 3 }, "testing"))).status, 200);
  const res = await reset(request({ version: 4 }, "owner"));
  assert.equal(res.status, 200);
  const state = await res.json();
  assert.equal(state.summary.returningStarters, 16);
  assert.equal(state.statuses["devin-hyde"], "portal");
  assert.deepEqual(state.arrivals, [{ ...player, stage: "Enrolled", revision: 2 }]);
  assert.equal((await post({ ...player, version: 5, revision: 2, action: "remove" })).status, 200);
  assert.deepEqual((await getTracker()).arrivals, []);
  assert.equal((await restore(request({ version: 6, before: 5 }, "owner"))).status, 200);
  const restored = await getTracker();
  assert.equal(restored.arrivals.length, 1);
  assert.equal(restored.summary.returningStarters, 15);
  assert.equal(restored.sources["chris-lawson"], player.source);
  const log = await (await editor(request({}, "testing"))).json();
  assert.equal(log.history.length, 7);
  assert.equal(log.history[0].editor, "Owner");
  assert.equal(log.history.at(-1).editor, "Reporter");
});

test("season directory reconciles chart aliases, recruits and all UW positions", () => {
  assert.equal(SQUAD.length, 103);
  assert.equal(SIGNEES.length, 26);
  assert.equal(new Set([...SQUAD,...SIGNEES].map((p) => p.id)).size, 129);
  assert.equal(SQUAD.filter((p) => p.chartName).length, 50);
  for (const p of [...SQUAD, ...SIGNEES]) assert.ok(POSITIONS.some((pos) => room(p.position) === pos));
  const statuses = defaultStatusMap();
  assert.deepEqual(
    SEEDED_PORTAL_IDS.map((id) => statuses[id]),
    SEEDED_PORTAL_IDS.map(() => "portal"),
  );
  assert.equal(statuses["jack-shaffer"], "waiting");
  assert.equal(statuses["devin-hyde"], "waiting");
});

test("projection excludes departures, respects private picks and does not duplicate starters", () => {
  const statuses = initialStatusMap();
  const rooms = project(statuses, [player], false, { RT: "transfer-1", LT: "kodi-greene" });
  const starters = rooms.flatMap((r) => r.spots.map((s) => s.selected?.id)).filter(Boolean);
  assert.equal(starters.length, new Set(starters).size);
  assert.ok(starters.includes("transfer-1"));
  assert.ok(!starters.includes("drew-azzopardi"));
  assert.equal(rooms.flatMap((r) => r.candidates).length, 18 + 26 + 1);
  assert.equal(project(defaultStatusMap(), [], true, {}).flatMap((r) => r.candidates).length, 18 + 26 + 73);
  statuses["kodi-greene"] = "portal";
  const after = project(statuses, [], false, { LT: "kodi-greene" });
  assert.equal(after.find((r) => r.position === "OL")?.spots[0].selected, undefined);
});
