import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { Miniflare, convertV4MiniflareOptions } from "miniflare";

const dir = ".cloudflare/output/v1/workers/default";
const owner = crypto.randomUUID();
const editor = crypto.randomUUID();
const bot = crypto.randomUUID();
const cron = crypto.randomUUID();
const webhookSecret = crypto.randomUUID();
let reports = [];
let onXaiCall = null;
const webhookCalls = [];

function createMf(extraBindings = {}) {
  return new Miniflare(convertV4MiniflareOptions({
    workers: [{
      name: "uw-test",
      modules: true,
      scriptPath: dir + "/bundle/index.mjs",
      compatibilityDate: "2026-12-01",
      compatibilityFlags: ["nodejs_compat"],
      d1Databases: ["DB"],
      bindings: {
        PORTAL_OWNER_KEY: owner,
        PORTAL_EDITOR_KEY_Writer: editor,
        PORTAL_EDITOR_KEY_PortalBot: bot,
        CRON_SECRET: cron,
        XAI_API_KEY: "test-only",
        AUTO_PUBLISH_ENABLED: "true",
        ALERT_WEBHOOK_URL: "https://webhook.example.test/portal",
        ALERT_WEBHOOK_SECRET: webhookSecret,
        ...extraBindings,
      },
      outboundService: async (request) => {
        if (request.url === "https://webhook.example.test/portal") {
          webhookCalls.push({
            secret: request.headers.get("x-webhook-secret"),
            auth: request.headers.get("authorization"),
            body: await request.json(),
          });
          return new Response("ok", { status: 200 });
        }
        assert.equal(request.url, "https://api.x.ai/v1/responses");
        const body = await request.json();
        assert.equal(body.max_turns, 3);
        const allowed = body.tools[0].allowed_x_handles;
        assert.ok(Array.isArray(allowed) && allowed.length <= 20);
        if (onXaiCall) await onXaiCall(allowed);
        const allowedSet = new Set(allowed.map((h) => h.toLowerCase()));
        const matching = reports.filter((r) => {
          const match = /^https:\/\/(?:x|twitter)\.com\/([A-Za-z0-9_]+)\/status\//.exec(r.url);
          return match && allowedSet.has(match[1].toLowerCase());
        });
        return Response.json({
          usage: { server_side_tool_usage_details: { x_posts_fetched: 5 } },
          output_text: JSON.stringify({ reports: matching }),
        });
      },
    }],
  }));
}

const mf = createMf();

try {
  const db = await mf.getD1Database("DB");
  const schema = await readFile("cloudflare/schema.sql", "utf8");
  await db.batch(schema.replace(/^--.*$/gm, "").split(";").filter((s) => s.trim()).map((s) => db.prepare(s)));
  const api = (path, body, key) =>
    mf.dispatchFetch("http://localhost/api/" + path, {
      method: body ? "POST" : "GET",
      headers: key ? { Authorization: "Bearer " + key } : {},
      body: body && JSON.stringify(body),
    });
  const read = async () => (await api("tracker")).json();
  const start = await read();
  assert.equal(start.summary.returningStarters, 16);
  assert.equal(Object.keys(start.statuses).length, 103);
  assert.equal(start.summary.counts.waiting, 27);
  assert.equal("unmarked" in start.summary.counts, false);
  assert.equal((await api("status", { version: 0, playerId: "chris-lawson", source: "https://example.org", status: "unmarked" }, editor)).status, 400);
  for (const endpoint of ["status", "arrivals", "restore", "reset", "bot/publish", "bot/undo", "ingest/reports"]) {
    assert.equal((await api(endpoint, { version: 0 })).status, 403);
  }
  assert.equal((await api("editor")).status, 403);
  // Writer cannot use /api/bot/publish (Owner + PortalBot only)
  assert.equal((await api("bot/publish", { playerId: "decker-degraaf", status: "back", source: "https://example.org" }, editor)).status, 403);
  assert.equal((await api("bot/publish", { playerId: "decker-degraaf", status: "back", source: "https://example.org" }, cron)).status, 403);

  const transfer = {
    action: "add", version: 0, name: "Test Player", school: "Example", position: "OL",
    stage: "Committed", source: "https://example.org", announced: "2027-01-10",
  };
  const results = await Promise.all([api("arrivals", transfer, editor), api("arrivals", transfer, editor)]);
  assert.deepEqual(results.map((r) => r.status).sort(), [200, 409]);
  const player = (await read()).arrivals[0];
  assert.equal((await api("arrivals", { ...player, action: "edit", stage: "Signed", version: 1 }, editor)).status, 200);
  assert.equal((await api("status", { version: 2, playerId: "chris-lawson", source: transfer.source, status: "portal", sourceLabel: "Local beat", certainty: "reported" }, editor)).status, 200);
  assert.equal((await api("reset", { version: 3 }, editor)).status, 403);
  assert.equal((await api("reset", { version: 3 }, owner)).status, 200);
  assert.equal((await api("arrivals", { ...player, action: "remove", revision: 2, version: 4 }, editor)).status, 200);
  assert.equal((await api("restore", { before: 4, version: 5 }, owner)).status, 200);
  const restored = await read();
  assert.equal(restored.arrivals[0].stage, "Signed");
  assert.equal(restored.summary.returningStarters, 15);
  assert.equal(restored.statusMeta["chris-lawson"].certainty, "reported");
  assert.equal((await api("candidates")).status, 403);
  assert.equal((await api("ingest", {}, editor)).status, 403);
  assert.equal((await api("candidates", undefined, cron)).status, 403);

  const queue = async () => (await api("candidates", undefined, editor)).json();
  const report = {
    rawPlayerName: "Decker DeGraaf",
    postedAt: new Date().toISOString(),
    verbatimText: "Washington TE Decker DeGraaf is returning.",
    certainty: "confirmed",
    moveType: "back",
  };
  const poll = async (dryRun = false) => {
    const response = await api("ingest", { dryRun }, dryRun ? owner : cron);
    const result = await response.json();
    assert.equal(response.status, 200, JSON.stringify(result));
    return result;
  };

  // Single local blog (@UWFanNation) queues for review and emits review_queued once
  reports = [{ ...report, url: "https://x.com/UWFanNation/status/123" }];
  assert.equal((await poll(true)).queued, 1);
  assert.deepEqual((await queue()).runs, []);
  const hooksBeforeQueue = webhookCalls.length;
  assert.equal((await poll()).queued, 1);
  assert.equal(webhookCalls.slice(hooksBeforeQueue).filter((c) => c.body.event === "review_queued").length, 1);
  assert.equal((await poll()).newReports, 0);
  const pending = (await queue()).candidates[0];
  assert.equal(pending.playerId, "decker-degraaf");

  // Second independent outlet (@ChristianCaple) confirms -> auto-publishes Confirmed
  reports = [{ ...report, url: "https://x.com/ChristianCaple/status/124" }];
  const pollRes2 = await poll();
  assert.equal(pollRes2.autoPublished, 1);
  assert.equal(pollRes2.postsFetched, 10); // 2 batches * 5 posts fetched
  assert.equal((await read()).statusMeta["decker-degraaf"].certainty, "confirmed");

  // Writer CANNOT undo auto_published item via /api/bot/undo OR /api/candidates
  const autoCand = (await queue()).candidates.find((c) => c.playerId === "decker-degraaf");
  assert.equal((await api("candidates", { action: "undo", candidateId: autoCand.id, version: 7 }, editor)).status, 403);
  assert.equal((await api("bot/undo", { candidateId: autoCand.id }, editor)).status, 403);
  assert.equal((await api("candidates", { action: "undo", candidateId: autoCand.id, version: 7 }, owner)).status, 200);
  assert.equal((await read()).statuses["decker-degraaf"], "waiting");

  // Reverted item does NOT poison a subsequent opposing move!
  reports = [
    { ...report, moveType: "portal_entry", verbatimText: "Washington TE Decker DeGraaf enters the transfer portal.", url: "https://x.com/ChristianCaple/status/125" },
    { ...report, moveType: "portal_entry", verbatimText: "Washington TE Decker DeGraaf enters the transfer portal.", url: "https://x.com/TransferPortal/status/126" },
  ];
  assert.equal((await poll()).autoPublished, 1);
  assert.equal((await read()).statuses["decker-degraaf"], "portal");

  // Portal withdrawal (portal -> back) auto-publishes within 48h of entry with high_priority_change webhook
  const revBefore = webhookCalls.length;
  reports = [
    { ...report, moveType: "portal_withdraw", verbatimText: "Washington TE Decker DeGraaf withdraws from the transfer portal.", url: "https://x.com/ChristianCaple/status/127" },
    { ...report, moveType: "portal_withdraw", verbatimText: "Washington TE Decker DeGraaf withdraws from the transfer portal.", url: "https://x.com/ANYamashita/status/128" },
  ];
  assert.equal((await poll()).autoPublished, 1);
  assert.equal((await read()).statuses["decker-degraaf"], "back");
  const highHook = webhookCalls.slice(revBefore).find((c) => c.body.event === "high_priority_change");
  assert.ok(highHook);
  assert.equal(highHook.secret, webhookSecret);
  assert.equal(highHook.auth, "Bearer " + webhookSecret);

  // Post-publish denial (conflict) queues pending item + high_priority_change webhook without reverting live record!
  const beforeConflictHook = webhookCalls.length;
  reports = [
    { ...report, moveType: "conflict", verbatimText: "Decker DeGraaf has NOT withdrawn from the portal.", url: "https://x.com/ChristianCaple/status/129" },
  ];
  assert.equal((await poll()).queued, 1);
  assert.equal((await read()).statuses["decker-degraaf"], "back");
  const conflictHook = webhookCalls.slice(beforeConflictHook).find((c) => c.body.event === "high_priority_change");
  assert.ok(conflictHook, "expected high_priority_change webhook on post-publish denial");
  assert.equal(conflictHook.body.moveType, "conflict");

  // Concurrent edit during pollGrokXSearch triggers 409 reload+retry without losing poll results!
  let injected = false;
  onXaiCall = async () => {
    if (!injected) {
      injected = true;
      await api("bot/publish", {
        kind: "roster_status",
        playerName: "Rashid Williams",
        status: "back",
        source: "https://x.com/UW_Football/status/130",
      }, bot);
    }
  };
  reports = [{ ...report, rawPlayerName: "Gavin Day", verbatimText: "Washington S Gavin Day is returning.", url: "https://x.com/UW_Football/status/131" }];
  const retryPollRes = await poll();
  onXaiCall = null;
  assert.equal(retryPollRes.autoPublished, 1);
  assert.equal((await read()).statuses["rashid-williams"], "back");
  assert.equal((await read()).statuses["gavin-day"], "back");

  // Direct bot/publish defaults to "reported", auto-dismisses pending candidate, sends NO self-webhook, and upgrades on 2nd outlet!
  reports = [{ ...report, rawPlayerName: "Mason James", verbatimText: "Washington WR Mason James is returning.", url: "https://x.com/UWFanNation/status/132" }];
  assert.equal((await poll()).queued, 1);
  const hooksBeforeBot = webhookCalls.length;
  const botPubRes = await api("bot/publish", {
    kind: "roster_status",
    playerName: "Mason James",
    status: "back",
    source: "https://x.com/ChristianCaple/status/133",
  }, bot);
  assert.equal(botPubRes.status, 200);
  const botPub = await botPubRes.json();
  assert.equal(botPub.certainty, "reported");
  assert.equal(webhookCalls.length, hooksBeforeBot);
  assert.equal((await queue()).candidates.some((c) => c.playerId === "mason-james" && c.state === "pending"), false);

  // National filter drops Dawgs/UW-Madison/visits and logs droppedSamples
  reports = [
    { ...report, rawPlayerName: "John Smith", playerId: null, previousSchool: "Alabama", moveType: "transfer_in_commit", verbatimText: "Former Alabama WR John Smith commits to the Dawgs!", url: "https://x.com/TransferPortal/status/134" },
  ];
  const dropPoll = await poll();
  assert.equal(dropPoll.droppedReports, 1);
  assert.equal(dropPoll.droppedSamples[0].reason, "failed_uw_filter");

  // Invoke Worker scheduled() handler directly via Miniflare Fetcher.scheduled()
  reports = [{ ...report, rawPlayerName: "Rahshawn Clark", moveType: "portal_entry", verbatimText: "Washington CB Rahshawn Clark enters the portal.", url: "https://x.com/UW_Football/status/135" }];
  const worker = await mf.getWorker();
  const schedRes = await worker.scheduled({ cron: "30 * * * *" });
  assert.equal(schedRes.outcome, "ok");
  assert.equal((await read()).statuses["rahshawn-clark"], "portal");
  const runsAfterSched = (await queue()).runs;
  assert.equal(runsAfterSched[0].bucket, "uw_quorum_cron");
  assert.equal(runsAfterSched[0].postsFetched, 10);

  // Verify PortalBot CAN undo auto_published item via /api/bot/undo
  const clarkAuto = (await queue()).candidates.find((c) => c.playerId === "rahshawn-clark");
  assert.ok(clarkAuto);
  assert.equal((await api("bot/undo", { candidateId: clarkAuto.id }, bot)).status, 200);
  assert.equal((await read()).statuses["rahshawn-clark"], "waiting");

  console.log("Worker D1 integration checks passed");
} finally {
  await mf.dispose();
}

// Verify CRON_INGEST_DISABLED skips scheduled() cleanly without calling xAI
const mfDisabled = createMf({ CRON_INGEST_DISABLED: "true" });
try {
  const db2 = await mfDisabled.getD1Database("DB");
  const schema = await readFile("cloudflare/schema.sql", "utf8");
  await db2.batch(schema.replace(/^--.*$/gm, "").split(";").filter((s) => s.trim()).map((s) => db2.prepare(s)));
  let called = false;
  onXaiCall = async () => { called = true; };
  const disabledWorker = await mfDisabled.getWorker();
  const schedRes = await disabledWorker.scheduled({ cron: "30 * * * *" });
  assert.equal(schedRes.outcome, "ok");
  assert.equal(called, false);
  console.log("CRON_INGEST_DISABLED check passed");
} finally {
  await mfDisabled.dispose();
}
