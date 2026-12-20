import assert from "node:assert/strict";
import { readdir, readFile } from "node:fs/promises";
import test from "node:test";
import { PGlite } from "@electric-sql/pglite";
import { normalizeDbStatus, restoreSnapshot } from "../src/lib/store";
import { isStatus } from "../src/lib/types";

test("legacy gone rows never fall back to portal", () => {
  assert.equal(normalizeDbStatus("geirean-hatchett", "gone"), "graduating");
  assert.equal(normalizeDbStatus("drew-azzopardi", "gone"), "graduating");
  assert.equal(normalizeDbStatus("isaiah-ward", "gone"), "graduating");
  assert.equal(normalizeDbStatus("jacob-manu", "gone"), "graduating");
  assert.equal(normalizeDbStatus("hunter-green", "gone"), "graduating");
  assert.equal(normalizeDbStatus("kodi-greene", "gone"), "waiting");
  assert.equal(normalizeDbStatus("trey-cooley", "gone"), "waiting");
  assert.equal(normalizeDbStatus("kodi-greene", "unmarked"), "waiting");
  assert.equal(normalizeDbStatus("kodi-greene", "back"), "back");
  assert.equal(isStatus("gone"), false);
  assert.equal(isStatus("unmarked"), false);
  assert.equal(isStatus("graduating"), true);
  assert.equal(isStatus("draft"), true);
  assert.equal(isStatus("portal"), true);
});

test("gone split migration maps seeded seniors to graduating and other gone rows to unmarked", async () => {
  const db = new PGlite();
  await db.exec(await readFile("migrations/001_create_tracker.sql", "utf8"));
  await db.query(
    `insert into player_status (player_id, status) values
      ('geirean-hatchett', 'gone'),
      ('drew-azzopardi', 'gone'),
      ('isaiah-ward', 'gone'),
      ('jacob-manu', 'gone'),
      ('hunter-green', 'gone'),
      ('kodi-greene', 'gone'),
      ('john-mills', 'back')`,
  );

  const migration = await readFile("migrations/002_split_gone_status.sql", "utf8");
  await db.exec(migration);
  await db.exec(migration);

  const rows = (await db.query<{ player_id: string; status: string }>("select player_id, status from player_status order by player_id")).rows;
  const byId = Object.fromEntries(rows.map((row) => [row.player_id, row.status]));
  assert.equal(byId["geirean-hatchett"], "graduating");
  assert.equal(byId["drew-azzopardi"], "graduating");
  assert.equal(byId["isaiah-ward"], "graduating");
  assert.equal(byId["jacob-manu"], "graduating");
  assert.equal(byId["hunter-green"], "graduating");
  assert.equal(byId["kodi-greene"], "unmarked");
  assert.equal(byId["john-mills"], "back");
  assert.equal(rows.some((row) => row.status === "gone" || row.status === "portal"), false);

  await assert.rejects(() => db.query("update player_status set status = 'gone' where player_id = 'john-mills'"));
  await db.close();
});

test("merge unmarked migration moves unmarked rows to waiting and blocks unmarked writes", async () => {
  const db = new PGlite();
  await db.exec(await readFile("migrations/001_create_tracker.sql", "utf8"));
  await db.query(
    `insert into player_status (player_id, status) values
      ('geirean-hatchett', 'gone'),
      ('kodi-greene', 'unmarked'),
      ('trey-cooley', 'gone'),
      ('john-mills', 'back')`,
  );
  await db.exec(await readFile("migrations/002_split_gone_status.sql", "utf8"));
  const migration = await readFile("migrations/007_merge_unmarked_into_waiting.sql", "utf8");
  await db.exec(migration);
  await db.exec(migration);

  const rows = (await db.query<{ player_id: string; status: string }>("select player_id, status from player_status order by player_id")).rows;
  const byId = Object.fromEntries(rows.map((row) => [row.player_id, row.status]));
  assert.equal(byId["geirean-hatchett"], "graduating");
  assert.equal(byId["kodi-greene"], "waiting");
  assert.equal(byId["trey-cooley"], "waiting");
  assert.equal(byId["john-mills"], "back");
  assert.equal(rows.some((row) => row.status === "unmarked" || row.status === "gone"), false);

  await assert.rejects(() => db.query("update player_status set status = 'unmarked' where player_id = 'john-mills'"));
  await db.close();
});

test("restoreSnapshot normalizes legacy unmarked rows to waiting before insert", async () => {
  const db = new PGlite();
  const files = (await readdir("migrations")).filter((f) => f.endsWith(".sql")).sort();
  for (const file of files) {
    await db.exec(await readFile(`migrations/${file}`, "utf8"));
  }
  const previous = {
    rows: [
      {
        player_id: "kodi-greene",
        status: "unmarked",
        source: null,
        source_tier: null,
        source_label: null,
        certainty: "confirmed",
        verified_by: "editor",
        reported_at: null,
        sources: [],
      },
    ],
    arrivals: [],
    arrivalMeta: [],
    portalPlans: {},
  };
  await db.query(
    "insert into tracker_changes (revision, editor, description, previous) values (1, 'Owner', 'Legacy snapshot', $1::jsonb)",
    [JSON.stringify(previous)],
  );
  await db.transaction(async (tx) => {
    await restoreSnapshot(async <R>(text: string, params?: unknown[]) => (await tx.query<R>(text, params)).rows, 1);
  });
  const rows = (await db.query<{ player_id: string; status: string }>("select player_id, status from player_status")).rows;
  assert.deepEqual(rows, [{ player_id: "kodi-greene", status: "waiting" }]);
  await db.close();
});
