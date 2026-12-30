import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { Miniflare, convertV4MiniflareOptions } from "miniflare";

const dir = ".cloudflare/output/v1/workers/default";
const owner = crypto.randomUUID();
const editor = crypto.randomUUID();
const bot = crypto.randomUUID();
const scout = crypto.randomUUID();
const cron = crypto.randomUUID();
const webhookSecret = crypto.randomUUID();
let reports = [];
let onXaiCall = null;
const webhookCalls = [];
let mockSheetsMode = "ok";
let pffFetchCount = 0;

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
        PORTAL_TARGETS_KEY_Scout: scout,
        GOOGLE_SHEETS_SPREADSHEET_ID: "testSpreadsheet123456",
        GOOGLE_SHEETS_API_KEY: "test-sheets-api-key-123",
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
        if (request.url.startsWith("https://sheets.googleapis.com/v4/spreadsheets/")) {
          if (mockSheetsMode === "error") {
            return new Response("Sheets outage", { status: 500 });
          }
          if (!request.url.includes("/values:batchGet")) {
            return Response.json({
              properties: { title: "UW Targets Workbook" },
              sheets: [
                { properties: { title: "_Info", hidden: false } },
                { properties: { title: "RB", hidden: false } },
              ],
            });
          }
          if (mockSheetsMode === "empty") {
            return Response.json({
              valueRanges: [
                { values: [["Attribution", "Curated with Scout · Dub'd Up Huskies"]] },
                { values: [["P4 STARTERS", "TEAM", "", "", "CARRIES", "YARDS"]] },
              ],
            });
          }
          return Response.json({
            valueRanges: [
              { values: [["Attribution", "Curated with Scout · Dub'd Up Huskies"]] },
              {
                values: [
                  ["P4 STARTERS", "TEAM", "", "", "CARRIES", "YARDS", "TOUCHDOWNS", "CATCHES", "YARDS", "TOUCHDOWNS", "PFF Grade"],
                  ["Antwan Raymond", "Rutgers", "offered by Scottie", "Entering", "162", "810", "6", "15", "181", "1", "79.5"],
                ],
              },
            ],
          });
        }
        if (request.url.startsWith("https://www.pff.com/grades/ncaa/teams/")) {
          pffFetchCount += 1;
          return new Response(`
            franchiseId:1,slug:"rutgers-scarlet-knights",city:"Rutgers",nickname:"Scarlet Knights",name:"Rutgers Scarlet Knights",abbreviation:"RUTG",displayAbbreviation:"RUTG"
            <table><tbody><tr>
              <td><div><span data-grades-position-rank=""><span class="ord">184<span>th</span></span> of <!-- -->509</span></div></td>
              <th><a href="/ncaa/players/antwan-raymond/190489" data-section-row-id="190489" data-grades-player-position="hb"><span data-grades-player-name="">Antwan Raymond</span></a></th>
            </tr></tbody></table>
            <script>rows:$R[1]={playerId:$R[2]=[190489],playerSlug:$R[3]=["antwan-raymond"],name:$R[4]=["Antwan Raymond"],jerseyNumber:$R[5]=["03"],teamSlug:$R[6]=["rutgers-scarlet-knights"],rank:$R[7]=[184],qualifies:$R[8]=[!0],overall:$R[9]=[null],snaps:$R[10]=[480],draftYear:$R[11]=[2029],bio:$R[12]={heightInches:$R[13]=[71],weightLbs:$R[14]=[205]}}</script>
          `, { status: 200, headers: { "content-type": "text/html" } });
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

  // Portal Targets: seed fallback before any sync runs
  const seedTargets = await (await api("targets")).json();
  assert.equal(seedTargets.source, "seed");
  assert.equal(seedTargets.boards.length, 2);
  assert.equal(seedTargets.boards[0].players.length, 38);
  assert.equal(seedTargets.boards[1].players.length, 29);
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

  // worker.scheduled() already ran runScheduledTargetsSync -> populated targets_state & pff_team_cache
  const afterCronTargets = await (await api("targets")).json();
  assert.equal(afterCronTargets.source, "google_sheets");
  assert.equal(afterCronTargets.boards[0].players[0].name, "Antwan Raymond");

  // Clear targets_state & pff_team_cache to verify explicit Scout sync + cache hit lifecycle
  await db.batch([
    db.prepare("DELETE FROM targets_state"),
    db.prepare("DELETE FROM pff_team_cache"),
  ]);
  const reSeeded = await (await api("targets")).json();
  assert.equal(reSeeded.source, "seed");

  // Scoped PORTAL_TARGETS_KEY_Scout permissions
  assert.equal((await api("targets/sync")).status, 403);
  assert.equal((await api("targets/sync", {})).status, 403);
  const scoutEditor = await (await api("editor", undefined, scout)).json();
  assert.equal(scoutEditor.role, "targets");
  assert.equal(scoutEditor.name, "Scout");
  assert.deepEqual(scoutEditor.history, []);
  for (const forbidden of ["status", "arrivals", "reset", "restore", "bot/publish", "bot/undo", "ingest", "ingest/reports"]) {
    assert.equal((await api(forbidden, { version: 0 }, scout)).status, 403, `Scout should be 403 on ${forbidden}`);
  }
  assert.equal((await api("candidates", undefined, scout)).status, 403);
  assert.equal((await api("targets/sync", undefined, scout)).status, 200);

  // Sync Google Sheet + PFF enrichment via Scout key
  pffFetchCount = 0;
  mockSheetsMode = "ok";
  const syncRes1 = await api("targets/sync", {}, scout);
  assert.equal(syncRes1.status, 200);
  const syncData1 = await syncRes1.json();
  assert.equal(syncData1.meta.pffReport.matchedPlayers, 1);
  assert.equal(syncData1.payload.source, "google_sheets");
  assert.equal(syncData1.payload.attribution, "Curated with Scout · Dub'd Up Huskies");
  assert.equal(syncData1.payload.boards[0].players[0].pffGrade, 79.5);
  assert.equal(syncData1.payload.boards[0].players[0].pff.rank, 184);
  assert.equal(syncData1.payload.boards[0].players[0].pff.total, 509);
  const fetchesFirstSync = pffFetchCount;
  assert.equal(fetchesFirstSync, 2); // 1 directory + 1 Rutgers team page

  // Second sync hits D1 pff_team_cache -> zero repeat PFF fetches
  const syncRes2 = await api("targets/sync", {}, scout);
  assert.equal(syncRes2.status, 200);
  assert.equal(pffFetchCount, fetchesFirstSync);

  // Failure & empty sheet guards preserve last known good targets
  mockSheetsMode = "error";
  assert.equal((await api("targets/sync", {}, scout)).status, 502);
  const afterError = await (await api("targets")).json();
  assert.equal(afterError.source, "google_sheets");
  assert.equal(afterError.boards[0].players[0].name, "Antwan Raymond");

  mockSheetsMode = "empty";
  assert.equal((await api("targets/sync", {}, scout)).status, 422);
  const afterEmpty = await (await api("targets")).json();
  assert.equal(afterEmpty.boards[0].players.length, 1);
  const syncMetaAfterFail = await (await api("targets/sync", undefined, scout)).json();
  assert.ok(syncMetaAfterFail.lastError);

  console.log("Worker D1 integration checks passed");
} finally {
  await mf.dispose();
}

// Verify CRON_INGEST_DISABLED and CRON_TARGETS_SYNC_DISABLED skip scheduled() cleanly without calling xAI or PFF
const mfDisabled = createMf({ CRON_INGEST_DISABLED: "true", CRON_TARGETS_SYNC_DISABLED: "true" });
try {
  const db2 = await mfDisabled.getD1Database("DB");
  const schema = await readFile("cloudflare/schema.sql", "utf8");
  await db2.batch(schema.replace(/^--.*$/gm, "").split(";").filter((s) => s.trim()).map((s) => db2.prepare(s)));
  let called = false;
  onXaiCall = async () => { called = true; };
  const pffBefore = pffFetchCount;
  const disabledWorker = await mfDisabled.getWorker();
  const schedRes = await disabledWorker.scheduled({ cron: "30 * * * *" });
  assert.equal(schedRes.outcome, "ok");
  assert.equal(called, false);
  assert.equal(pffFetchCount, pffBefore);
  console.log("CRON_INGEST_DISABLED and CRON_TARGETS_SYNC_DISABLED check passed");
} finally {
  await mfDisabled.dispose();
}
