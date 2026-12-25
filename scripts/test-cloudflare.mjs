import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { Miniflare, convertV4MiniflareOptions } from "miniflare";

const dir = ".cloudflare/output/v1/workers/default";
const owner = crypto.randomUUID();
const editor = crypto.randomUUID();
const cron = crypto.randomUUID();
let reports = [];
const mf = new Miniflare(convertV4MiniflareOptions({ workers: [{
  name: "uw-test",
  modules: true,
  scriptPath: dir + "/bundle/index.mjs",
  compatibilityDate: "2026-12-01",
  compatibilityFlags: ["nodejs_compat"],
  d1Databases: ["DB"],
  bindings: { PORTAL_OWNER_KEY: owner, PORTAL_EDITOR_KEY_Writer: editor, CRON_SECRET: cron,
    XAI_API_KEY: "test-only", AUTO_PUBLISH_ENABLED: "true" },
  outboundService: request => {
    assert.equal(request.url, "https://api.x.ai/v1/responses");
    return Response.json({ output_text: JSON.stringify({ reports }) });
  },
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
  assert.equal(start.summary.returningStarters, 16);
  assert.equal(Object.keys(start.statuses).length, 103);
  assert.equal(start.summary.counts.waiting, 22);
  assert.equal(start.summary.counts.portal, 5);
  assert.equal("unmarked" in start.summary.counts, false);
  assert.equal(Object.values(start.statuses).includes("unmarked"), false);
  assert.equal((await api("status", { version: 0, playerId: "chris-lawson", source: "https://example.org", status: "unmarked" }, editor)).status, 400);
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
  assert.equal((await api("status", { version: 2, playerId: "chris-lawson", source: transfer.source, status: "portal", sourceLabel: "Local beat", certainty: "reported" }, editor)).status, 200);
  assert.equal((await read()).summary.returningStarters, 15);
  assert.equal((await api("reset", { version: 3 }, editor)).status, 403);
  assert.equal((await api("reset", { version: 3 }, owner)).status, 200);
  assert.equal((await read()).summary.returningStarters, 16);
  assert.equal((await read()).statuses["brian-bonner-jr"], "portal");
  assert.equal((await read()).statuses["uw-17670"], "portal");
  assert.equal((await read()).statuses["uw-17686"], "portal");
  assert.equal((await read()).statusMeta["brian-bonner-jr"].certainty, "reported");
  assert.equal((await api("arrivals", { ...player, action: "remove", revision: 2, version: 4 }, editor)).status, 200);
  assert.equal((await read()).arrivals.length, 0);
  assert.equal((await api("restore", { before: 4, version: 5 }, owner)).status, 200);
  const restored = await read();
  assert.equal(restored.arrivals[0].stage, "Signed");
  assert.equal(restored.summary.returningStarters, 15);
  assert.equal((await (await api("editor", undefined, owner)).json()).history.length, 6);
  const meta = restored.statusMeta["chris-lawson"];
  assert.equal(meta.certainty, "reported");
  assert.equal(meta.citations[0].label, "Local beat");
  assert.equal(meta.verifiedBy, "editor");
  assert.equal(restored.arrivalMeta[player.id].certainty, "confirmed");
  assert.equal((await api("candidates")).status, 403);
  assert.equal((await api("ingest", {}, editor)).status, 403);
  assert.equal((await api("candidates", undefined, cron)).status, 403);
  const queue = async () => (await api("candidates", undefined, editor)).json();
  assert.deepEqual((await queue()).candidates, []);
  const report = { rawPlayerName: "Decker DeGraaf", postedAt: new Date().toISOString(),
    verbatimText: "Decker DeGraaf is returning", certainty: "confirmed", moveType: "back" };
  reports = [{ ...report, url: "https://x.com/ChristianCaple/status/123" }];
  const poll = async (dryRun = false) => {
    const response = await api("ingest", { dryRun }, dryRun ? owner : cron);
    const result = await response.json();
    assert.equal(response.status, 200, JSON.stringify(result));
    return result;
  };
  assert.equal((await poll(true)).queued, 1);
  assert.deepEqual((await queue()).runs, []);
  assert.equal((await poll()).queued, 1);
  assert.equal((await poll()).newReports, 0);
  const pending = (await queue()).candidates[0];
  assert.equal(pending.playerId, "decker-degraaf");
  reports = [{ ...report, url: "https://x.com/LockedOnHuskies/status/124" }];
  assert.equal((await poll()).autoPublished, 1);
  const auto = (await read()).statusMeta["decker-degraaf"];
  assert.equal(auto.citations.length, 2);
  assert.equal(auto.verifiedBy, "auto");
  const undo = { action: "undo", candidateId: pending.id, version: 7 };
  assert.equal((await api("candidates", undo, editor)).status, 403);
  assert.equal((await api("candidates", undo, owner)).status, 200);
  assert.equal((await read()).statuses["decker-degraaf"], "waiting");
  reports = [{ ...report, url: "https://x.com/ChristianCaple/status/125", certainty: "reported" }];
  assert.equal((await poll()).queued, 1);
  const approve = { action: "approve", candidateId: (await queue()).candidates[0].id, version: 8 };
  assert.equal((await api("candidates", approve, editor)).status, 200);
  assert.equal((await read()).statusMeta["decker-degraaf"].certainty, "reported");
  assert.equal((await api("candidates", approve, editor)).status, 409);
  reports = [{ ...report, rawPlayerName: "New Player", position: "OL", previousSchool: "Example",
    moveType: "transfer_in_signed", url: "https://x.com/UW_Football/status/126", verbatimText: "New Player transfers to UW" }];
  assert.equal((await poll()).autoPublished, 1);
  const verify = { action: "verify", version: 10, candidateId: (await queue()).candidates[0].id };
  assert.equal((await api("candidates", verify, editor)).status, 200);
  assert.equal((await read()).arrivalMeta[10].verifiedBy, "editor");
  reports = [{ ...report, moveType: "portal_intent", url: "https://x.com/UW_Football/status/127" }];
  assert.equal((await poll()).queued, 1);
  assert.equal((await api("candidates", { action: "dismiss", candidateId: (await queue()).candidates[0].id, version: 11 }, editor)).status, 200);
  assert.deepEqual((await queue()).candidates, []);
  // Undo only the automated record, even if someone has since edited another player.
  reports = [{ ...report, rawPlayerName: "Mason James", url: "https://x.com/UW_Football/status/128",
    verbatimText: "Mason James is returning" }];
  assert.equal((await poll()).autoPublished, 1);
  const autoItem = (await queue()).candidates[0];
  const edit = { version: 12, playerId: "chris-lawson", source: transfer.source, status: "back" };
  assert.equal((await api("status", { ...edit, certainty: "guess" }, editor)).status, 400);
  assert.equal((await api("status", edit, editor)).status, 200);
  assert.equal((await api("candidates", { action: "undo", candidateId: autoItem.id, version: 13 }, owner)).status, 200);
  const afterUndo = await read();
  assert.equal(afterUndo.statuses["mason-james"], "waiting");
  assert.equal(afterUndo.statuses["chris-lawson"], "back");
  assert.equal(afterUndo.statusMeta["chris-lawson"].certainty, "confirmed");
  assert.equal(afterUndo.candidates, undefined);
  assert.equal(afterUndo.runs, undefined);
  // Stale reports still require manual approval.
  const plan = { ...report, rawPlayerName: "Trey Cooley", moveType: "portal_intent", certainty: "reported",
    verbatimText: "Trey Cooley plans to enter", url: "https://x.com/dubduphuskies/status/129" };
  reports = [{ ...plan, postedAt: new Date(Date.now() - 49 * 3600_000).toISOString() }];
  assert.equal((await poll()).queued, 1);
  const intent = (await queue()).candidates[0];
  assert.equal(intent.proposedStatus, "portal");
  const approveIntent = { action: "approve", candidateId: intent.id, version: afterUndo.revision, updatedAt: intent.updatedAt };
  assert.equal((await api("candidates", approveIntent)).status, 403);
  assert.equal((await api("candidates", { ...approveIntent, updatedAt: "stale" }, editor)).status, 409);
  assert.deepEqual((await read()).portalPlans, {});
  assert.equal((await api("candidates", approveIntent, editor)).status, 200);
  const withPlan = await read();
  assert.equal(withPlan.sources["trey-cooley"], plan.url);
  assert.deepEqual(withPlan.statuses, { ...afterUndo.statuses, "trey-cooley": "portal" });
  assert.equal(withPlan.statusMeta["trey-cooley"].certainty, "reported");
  assert.equal(withPlan.summary.counts.portal, afterUndo.summary.counts.portal + 1);
  assert.deepEqual((await queue()).candidates, []);
  assert.equal((await api("candidates", { ...approveIntent, version: withPlan.revision }, editor)).status, 409);
  reports = [{ ...plan, moveType: "portal_entry", certainty: "confirmed", verbatimText: "Trey Cooley entered the portal",
    url: "https://x.com/uw_football/status/130" }];
  assert.equal((await poll()).autoPublished, 1);
  const entered = await read();
  assert.equal(entered.statuses["trey-cooley"], "portal");
  assert.equal(entered.statusMeta["trey-cooley"].certainty, "confirmed");
  assert.deepEqual(entered.summary, withPlan.summary);
  assert.deepEqual(entered.portalPlans, {});
  const entryItem = (await queue()).candidates[0];
  assert.equal((await api("candidates", { action: "undo", candidateId: entryItem.id, version: entered.revision }, owner)).status, 200);
  assert.deepEqual((await read()).statusMeta, withPlan.statusMeta);
  // A single monitored source counts once as a reported departure.
  const beforePlan = await read();
  const freshPlan = { ...plan, rawPlayerName: "Elijah Brown", verbatimText: "Elijah Brown plans to enter the portal",
    isCitationEcho: true, citedHandle: "nick__wisinski", url: "https://x.com/dubduphuskies/status/131" };
  reports = [freshPlan];
  assert.equal((await poll(true)).autoPublished, 0);
  assert.deepEqual(await read(), beforePlan);
  assert.equal((await poll()).autoPublished, 1);
  const livePlan = await read();
  assert.deepEqual(livePlan.statuses, { ...beforePlan.statuses, "elijah-brown": "portal" });
  assert.equal(livePlan.statusMeta["elijah-brown"].certainty, "reported");
  assert.equal(livePlan.summary.counts.portal, beforePlan.summary.counts.portal + 1);
  assert.equal(livePlan.sources["elijah-brown"], freshPlan.url);
  assert.equal((await poll()).newReports, 0);
  reports = [{ ...freshPlan, url: "https://x.com/christiancaple/status/132" }];
  assert.equal((await poll()).autoPublished, 0);
  assert.equal((await read()).revision, livePlan.revision);
  const [autoPlan] = (await queue()).candidates;
  assert.equal(autoPlan.state, "auto_published");
  assert.equal(autoPlan.certainty, "reported");
  const undoPlan = { action: "undo", candidateId: autoPlan.id, version: livePlan.revision };
  assert.equal((await api("candidates", undoPlan, editor)).status, 403);
  assert.equal((await api("candidates", undoPlan, owner)).status, 200);
  assert.deepEqual((await read()).statuses, beforePlan.statuses);
  assert.deepEqual((await read()).statusMeta, beforePlan.statusMeta);
  reports = [{ ...freshPlan, url: "https://x.com/christiancaple/status/133" }];
  assert.equal((await poll()).autoPublished, 1);
  const [newPlan] = (await queue()).candidates;
  assert.equal((await api("candidates", { action: "verify", candidateId: newPlan.id, version: (await read()).revision }, editor)).status, 200);
  assert.deepEqual((await queue()).candidates, []);
  assert.equal((await read()).sources["elijah-brown"], reports[0].url);
  assert.equal((await read()).statusMeta["elijah-brown"].verifiedBy, "editor");
  assert.equal((await read()).statusMeta["elijah-brown"].certainty, "reported");
  reports = [{ ...freshPlan, rawPlayerName: "Mason James", url: "https://x.com/christiancaple/status/134" }];
  assert.equal((await poll()).queued, 1); // opposing return report from earlier in this run
  assert.equal((await read()).statuses["mason-james"], "waiting");
  // A full-roster player also counts on Transfers, without changing the bowl chart.
  const beforeHyde = await read();
  assert.equal(beforeHyde.statuses["devin-hyde"], "waiting");
  reports = [{ ...plan, rawPlayerName: "Devin Hyde", verbatimText: "Devin Hyde plans to enter the portal",
    url: "https://x.com/lockedonhuskies/status/135" }];
  assert.equal((await poll()).autoPublished, 1);
  const reportedHyde = await read();
  assert.equal(reportedHyde.statuses["devin-hyde"], "portal");
  assert.equal(reportedHyde.statusMeta["devin-hyde"].certainty, "reported");
  assert.deepEqual(reportedHyde.summary, beforeHyde.summary);
  const hydeIntent = (await queue()).candidates.find(c => c.playerId === "devin-hyde");
  reports = [{ ...reports[0], moveType: "portal_entry", certainty: "confirmed", verbatimText: "Devin Hyde entered the portal",
    url: "https://x.com/uw_football/status/136" }];
  assert.equal((await poll()).autoPublished, 1);
  const confirmedHyde = await read();
  assert.deepEqual(confirmedHyde.statuses, reportedHyde.statuses);
  assert.equal(confirmedHyde.statusMeta["devin-hyde"].certainty, "confirmed");
  assert.equal((await queue()).candidates.some(c => c.id === hydeIntent.id), false);
  assert.equal((await api("candidates", { action: "undo", candidateId: hydeIntent.id, version: confirmedHyde.revision }, owner)).status, 409);
  // Legacy D1 snapshots containing "unmarked" normalize to "waiting" on read and restore.
  const legacyRev = confirmedHyde.revision + 1;
  const legacySnapshot = JSON.stringify({
    overrides: { "elijah-brown": "unmarked" },
    sources: {},
    arrivals: [],
  });
  await db.prepare("INSERT INTO versions (revision, editor, description, changed_at, snapshot) VALUES (?, ?, ?, ?, ?)")
    .bind(legacyRev, "Legacy", "Legacy unmarked snapshot", new Date().toISOString(), legacySnapshot).run();
  const legacyRead = await read();
  assert.equal(legacyRead.statuses["elijah-brown"], "waiting");
  assert.equal(Object.values(legacyRead.statuses).includes("unmarked"), false);
  assert.equal("unmarked" in legacyRead.summary.counts, false);
  assert.equal((await api("status", { version: legacyRev, playerId: "chris-lawson", source: "https://example.org", status: "back" }, editor)).status, 200);
  assert.equal((await api("restore", { before: legacyRev + 1, version: legacyRev + 1 }, owner)).status, 200);
  const restoredLegacy = await read();
  assert.equal(restoredLegacy.statuses["elijah-brown"], "waiting");
  assert.equal(Object.values(restoredLegacy.statuses).includes("unmarked"), false);
  const savedRestored = await db.prepare("SELECT snapshot FROM versions WHERE revision=?").bind(legacyRev + 2).first();
  assert.equal(JSON.parse(savedRestored.snapshot).overrides["elijah-brown"], "waiting");

  // A national story cannot create a queue item or change a player based on a guessed ID.
  const hayes = { rawPlayerName: "Elijah Brown", playerId: "elijah-brown", postedAt: new Date().toISOString(),
    url: "https://x.com/Hayesfawcett3/status/137", moveType: "portal_intent", certainty: "reported",
    verbatimText: "Oregon QB Elijah Brown plans to enter the portal." };
  reports = [hayes];
  const unrelated = await poll();
  assert.equal(unrelated.droppedReports, 1);
  assert.deepEqual(unrelated.decisions, []);
  assert.equal((await read()).revision, restoredLegacy.revision);
  reports = [{ ...hayes, url: "https://x.com/Hayesfawcett3/status/138",
    verbatimText: "Washington QB Elijah Brown plans to enter the portal." }];
  assert.equal((await poll()).autoPublished, 1);
  assert.equal((await read()).statusMeta["elijah-brown"].certainty, "reported");
  const entry = { ...hayes, moveType: "portal_entry", certainty: "confirmed",
    verbatimText: "Washington QB Elijah Brown has entered the portal." };
  reports = [{ ...entry, url: "https://x.com/ANYamashita/status/139" }];
  assert.equal((await poll()).queued, 1);
  reports = [{ ...entry, url: "https://x.com/Hayesfawcett3/status/140" }];
  assert.equal((await poll()).autoPublished, 1);
  const confirmed = (await read()).statusMeta["elijah-brown"];
  assert.equal(confirmed.certainty, "confirmed");
  assert.deepEqual(confirmed.citations.map(c => c.tier), ["beat", "media"]);

  // Recreate a saved one-source entry from before the reported-departure rule.
  const clark = "gavin-day";
  const beforeClark = await read();
  assert.equal(beforeClark.statuses[clark], "waiting");
  const original = { ...entry, playerId: clark, rawPlayerName: "Gavin Day",
    verbatimText: "Washington DB Gavin Day is entering the portal.",
    handle: "hayesfawcett3", url: "https://x.com/hayesfawcett3/status/141", externalId: "x:141" };
  const echo = { ...original, handle: "anyamashita", url: "https://x.com/anyamashita/status/142",
    externalId: "x:142", isCitationEcho: true, citedHandle: original.handle };
  const saved = { id: 900, fingerprint: "roster:" + clark + ":portal_entry", state: "pending",
    kind: "roster_status", playerId: clark, proposedStatus: "portal", certainty: "confirmed",
    firstSeenAt: original.postedAt, updatedAt: original.postedAt, reports: [original, echo] };
  await db.prepare("INSERT INTO review_items (id,item) VALUES (?,?)").bind(saved.id, JSON.stringify(saved)).run();
  const retry = { action: "reprocess", candidateId: saved.id, updatedAt: saved.updatedAt, version: beforeClark.revision };
  assert.equal((await api("candidates", retry, editor)).status, 403);
  assert.equal((await api("candidates", { ...retry, updatedAt: "stale" }, owner)).status, 409);
  assert.equal((await api("candidates", retry, owner)).status, 200);
  const reportedClark = await read();
  assert.equal(reportedClark.revision, beforeClark.revision + 1);
  assert.deepEqual(reportedClark.statuses, { ...beforeClark.statuses, [clark]: "portal" });
  assert.equal(reportedClark.sources[clark], original.url);
  assert.equal(reportedClark.statusMeta[clark].certainty, "reported");
  assert.equal(reportedClark.statusMeta[clark].citations.length, 1);
  assert.equal((await api("candidates", { ...retry, version: reportedClark.revision }, owner)).status, 409);
  reports = [original, echo];
  assert.equal((await poll()).newReports, 0);
  reports = [{ ...original, url: "https://x.com/christiancaple/status/143", handle: "christiancaple" }];
  assert.equal((await poll()).autoPublished, 1);
  const confirmedClark = await read();
  assert.equal(confirmedClark.statusMeta[clark].certainty, "confirmed");
  assert.equal(confirmedClark.statusMeta[clark].citations.length, 2);
  assert.deepEqual(confirmedClark.summary, reportedClark.summary);
  const active = (await queue()).candidates.filter(c => c.playerId === clark);
  assert.equal(active.length, 1);
  assert.equal(active[0].certainty, "confirmed");
  assert.equal((await api("candidates", { action: "undo", candidateId: active[0].id, version: confirmedClark.revision }, owner)).status, 200);
  assert.deepEqual((await read()).statusMeta[clark], reportedClark.statusMeta[clark]);
  assert.deepEqual((await queue()).candidates.filter(c => c.playerId === clark).map(c => c.id), [saved.id]);
  console.log("Worker D1 integration checks passed");
} finally {
  await mf.dispose();
}
