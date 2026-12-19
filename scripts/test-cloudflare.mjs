import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { Miniflare, convertV4MiniflareOptions } from "miniflare";

const dir = ".cloudflare/output/v1/workers/default";
const owner = crypto.randomUUID();
const editor = crypto.randomUUID();
const mf = new Miniflare(convertV4MiniflareOptions({ workers: [{
  name: "uw-test",
  modules: true,
  scriptPath: dir + "/bundle/index.mjs",
  compatibilityDate: "2026-12-01",
  compatibilityFlags: ["nodejs_compat"],
  d1Databases: ["DB"],
  bindings: { PORTAL_OWNER_KEY: owner, PORTAL_EDITOR_KEY_Writer: editor },
}] }));

try {
  const db = await mf.getD1Database("DB");
  const schema = await readFile("cloudflare/schema.sql", "utf8");
  await db.batch(schema.replace(/^--.*$/gm, "").split(";").filter((s) => s.trim()).map((s) => db.prepare(s)));
  const api = (path, body, key) => mf.dispatchFetch("http://localhost/api/" + path, {
    method: body ? "POST" : "GET",
    headers: key ? { Authorization: "Bearer " + key } : {},
    body: body && JSON.stringify(body),
  });
  const read = async () => (await api("tracker")).json();
  const start = await read();
  assert.equal(start.summary.returningStarters, 17);
  assert.equal(Object.keys(start.statuses).length, 103);
  for (const endpoint of ["status", "arrivals", "restore", "reset"]) {
    assert.equal((await api(endpoint, { version: 0 })).status, 403);
  }
  assert.equal((await api("editor")).status, 403);
  const transfer = { action: "add", version: 0, name: "Test Player", school: "Example", position: "OL",
    stage: "Committed", source: "https://example.org", announced: "2027-01-10" };
  const results = await Promise.all([api("arrivals", transfer, editor), api("arrivals", transfer, editor)]);
  assert.deepEqual(results.map((r) => r.status).sort(), [200, 409]);
  const player = (await read()).arrivals[0];
  assert.equal((await api("arrivals", { ...player, action: "edit", stage: "Signed", version: 1 }, editor)).status, 200);
  assert.equal((await api("status", { version: 2, playerId: "chris-lawson", source: transfer.source, status: "portal" }, editor)).status, 200);
  assert.equal((await read()).summary.returningStarters, 16);
  assert.equal((await api("reset", { version: 3 }, editor)).status, 403);
  assert.equal((await api("reset", { version: 3 }, owner)).status, 200);
  assert.equal((await read()).summary.returningStarters, 17);
  assert.equal((await api("arrivals", { ...player, action: "remove", revision: 2, version: 4 }, editor)).status, 200);
  assert.equal((await read()).arrivals.length, 0);
  assert.equal((await api("restore", { before: 4, version: 5 }, owner)).status, 200);
  const restored = await read();
  assert.equal(restored.arrivals[0].stage, "Signed");
  assert.equal(restored.summary.returningStarters, 16);
  assert.equal((await (await api("editor", undefined, owner)).json()).history.length, 6);
  console.log("Worker D1 integration checks passed");
} finally {
  await mf.dispose();
}
