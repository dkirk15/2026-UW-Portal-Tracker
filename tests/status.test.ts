import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";
import { PGlite } from "@electric-sql/pglite";
import { normalizeDbStatus } from "../src/lib/store";
import { isStatus } from "../src/lib/types";

test("legacy gone rows never fall back to portal", () => {
  assert.equal(normalizeDbStatus("geirean-hatchett", "gone"), "graduating");
  assert.equal(normalizeDbStatus("drew-azzopardi", "gone"), "graduating");
  assert.equal(normalizeDbStatus("isaiah-ward", "gone"), "graduating");
  assert.equal(normalizeDbStatus("jacob-manu", "gone"), "graduating");
  assert.equal(normalizeDbStatus("hunter-green", "gone"), "graduating");
  assert.equal(normalizeDbStatus("kodi-greene", "gone"), "unmarked");
  assert.equal(normalizeDbStatus("trey-cooley", "gone"), "unmarked");
  assert.equal(normalizeDbStatus("kodi-greene", "back"), "back");
  assert.equal(isStatus("gone"), false);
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
