import assert from "node:assert/strict";
import test from "node:test";
import { buildPollBatches, isHuskiesReport, pollGrokXSearch, validateRawReports } from "../src/lib/grokPoller";
import {
  buildConflictFingerprint,
  buildFingerprint,
  evaluateQuorum,
  isOpposingMove,
  looksNonTransfer,
  matchRosterPlayer,
  type NormalizedReport,
} from "../src/lib/quorum";
import {
  ACCOUNT_BY_HANDLE,
  inferSourceFromUrl,
  MONITORED_ACCOUNTS,
  OUTLET_LABELS,
  parseXStatusUrl,
} from "../src/lib/sources";
import { sendPortalWebhook } from "../src/lib/webhook";

function makeReport(overrides: Partial<NormalizedReport> = {}): NormalizedReport {
  const handle = (overrides.handle ?? "christiancaple").toLowerCase();
  const tweetId = overrides.externalId?.replace(/^x:/, "") ?? "2135000000000000001";
  const account = ACCOUNT_BY_HANDLE.get(handle);
  const info = account
    ? { outlet: account.outlet, tier: account.tier }
    : { outlet: `unmonitored:${handle}`, tier: "player" as const };
  return {
    externalId: `x:${tweetId}`,
    url: `https://x.com/${handle}/status/${tweetId}`,
    handle,
    outlet: info.outlet,
    tier: info.tier,
    postedAt: new Date().toISOString(),
    verbatimText: "Washington QB Elijah Brown is entering the transfer portal.",
    imageText: null,
    isCitationEcho: false,
    citedHandle: null,
    amplifiedByHandles: [],
    amplifyingUrls: [],
    echoStance: "neutral",
    moveType: "portal_entry",
    certainty: "confirmed",
    playerId: "elijah-brown",
    rawPlayerName: "Elijah Brown",
    previousSchool: null,
    position: "QB",
    reasoning: "Direct announcement",
    rawJson: {},
    ...overrides,
  };
}

test("source URL parsing, 16-account config, canonical outlet labels, initials roster matching, and visit/HS guard", () => {
  assert.equal(MONITORED_ACCOUNTS.length, 16);
  assert.equal(ACCOUNT_BY_HANDLE.has("lockedonhuskies"), false);
  assert.equal(ACCOUNT_BY_HANDLE.has("dubduphuskies"), false);
  assert.equal(MONITORED_ACCOUNTS.filter((a) => !a.requiresUwFilter).length, 5);
  assert.equal(MONITORED_ACCOUNTS.filter((a) => a.requiresUwFilter).length, 11);

  assert.equal(OUTLET_LABELS.get("on3"), "On3");
  assert.equal(OUTLET_LABELS.get("247_cbs"), "247Sports / CBS Sports");
  assert.equal(OUTLET_LABELS.get("espn"), "ESPN");
  assert.equal(OUTLET_LABELS.get("si_huskies"), "Washington Huskies on SI");
  assert.equal(OUTLET_LABELS.get("uw_huskies_wire"), "UW Huskies Wire");

  assert.deepEqual(parseXStatusUrl("https://twitter.com/ChristianCaple/status/123456?s=20#top"), {
    handle: "christiancaple",
    tweetId: "123456",
    normalizedUrl: "https://x.com/christiancaple/status/123456",
  });
  assert.equal(parseXStatusUrl("http://x.com/ChristianCaple/status/123456"), null);
  assert.equal(parseXStatusUrl("https://x.com/ChristianCaple"), null);

  assert.equal(inferSourceFromUrl("https://x.com/UW_Football/status/999").tier, "official");
  assert.equal(inferSourceFromUrl("https://x.com/UW_Football/status/999").label, "@UW_Football");
  assert.equal(inferSourceFromUrl("https://x.com/ChristianCaple/status/999").outlet, "on_montlake");
  assert.equal(inferSourceFromUrl("https://x.com/TransferPortal/status/999").outlet, "on3");
  assert.equal(inferSourceFromUrl("https://x.com/chris_hummer/status/999").outlet, "247_cbs");
  assert.equal(inferSourceFromUrl("https://gohuskies.com/news/2026/12/2/signing").tier, "official");
  assert.equal(inferSourceFromUrl("https://247sports.com/college/washington/article").outlet, "247_cbs");
  assert.equal(inferSourceFromUrl("https://cbssports.com/college-football/news").outlet, "247_cbs");
  assert.equal(inferSourceFromUrl("https://rivals.com/news/uw-transfer").outlet, "on3");
  assert.equal(inferSourceFromUrl("https://www.si.com/college/washington/football/story").outlet, "si_huskies");
  assert.equal(inferSourceFromUrl("https://huskieswire.usatoday.com/story").outlet, "uw_huskies_wire");
  assert.equal(inferSourceFromUrl("https://x.com/somebodyelse/status/999").label, "@somebodyelse (X)");

  assert.equal(matchRosterPlayer("Buddah Al-Uqdah"), "buddah-al-uqdah");
  assert.equal(matchRosterPlayer("Taariq Al-Uqdah"), "buddah-al-uqdah");
  assert.equal(matchRosterPlayer("DCB"), "dcb");
  assert.equal(matchRosterPlayer("Derek Colman-Brusa"), "dcb");
  assert.equal(matchRosterPlayer("Xe'ree Alexander"), "xeree-alexander");
  assert.equal(matchRosterPlayer('Treston "Kini" McMillan'), "uw-17694");
  // Initials regressions (C.J. vs CJ, J.D. vs JD)
  assert.equal(matchRosterPlayer("CJ Wallace"), "uw-17827");
  assert.equal(matchRosterPlayer("C.J. Wallace"), "uw-17827");
  assert.equal(matchRosterPlayer("J.D. Hill"), "uw-17816");
  assert.equal(matchRosterPlayer("JD Hill"), "uw-17816");
  assert.equal(matchRosterPlayer("Completely Unknown Transfer"), null);

  assert.equal(
    looksNonTransfer({ rawPlayerName: "Osani Gayles", verbatimText: "Osani Gayles commits to UW transfer portal!" }),
    true,
  );
  assert.equal(
    looksNonTransfer({ rawPlayerName: "Jane Doe", verbatimText: "Class of 2027 WR received an offer from UW." }),
    true,
  );
  assert.equal(
    looksNonTransfer({ rawPlayerName: "Jordan Portal", verbatimText: "Washington gets a visit from transfer OL Jordan Portal." }),
    true,
  );
  assert.equal(
    looksNonTransfer({
      rawPlayerName: "Alex Transfer",
      verbatimText: "Former Oregon State OL Alex Transfer commits to Washington via the transfer portal.",
    }),
    false,
  );
  assert.equal(
    looksNonTransfer({
      rawPlayerName: "Alex Transfer",
      verbatimText: "Former Alabama transfer OL Alex Transfer commits to Washington after official visit.",
    }),
    false,
  );
  assert.equal(buildFingerprint(makeReport({ moveType: "ignore" })), null);
  assert.equal(buildFingerprint(makeReport({ moveType: "conflict" })), null);
  assert.equal(buildConflictFingerprint(makeReport({ moveType: "conflict", externalId: "x:99" })), "conflict:elijah-brown:x:99");
});

test("quorum enforces network grouping, stance rules, @UW_Football proof, echoes, reversals, and conflicts", () => {
  // 1. Direct @UW_Football URL alone auto-publishes confirmed
  const officialMove = evaluateQuorum({
    kind: "roster_status",
    moveType: "portal_entry",
    playerId: "elijah-brown",
    proposedStatus: "portal",
    arrivalCandidate: null,
    reports: [makeReport({ handle: "uw_football", externalId: "x:1001" })],
    conflictingReportsInWindow: [],
    currentStatus: "waiting",
  });
  assert.equal(officialMove.decision, "auto_publish");
  assert.equal(officialMove.certainty, "confirmed");

  // 2. Direct @ChristianCaple post with default "neutral" stance still counts as a report!
  const directNeutral = evaluateQuorum({
    kind: "roster_status",
    moveType: "back",
    playerId: "elijah-brown",
    proposedStatus: "back",
    arrivalCandidate: null,
    reports: [makeReport({ handle: "christiancaple", externalId: "x:1002", moveType: "back", echoStance: "neutral" })],
    conflictingReportsInWindow: [],
    currentStatus: "waiting",
  });
  assert.equal(directNeutral.decision, "auto_publish");
  assert.equal(directNeutral.certainty, "reported");

  // 3. Same-network pair (@TransferPortal + @PeteNakos, both on3) = 1 outlet -> reported only
  const sameNetwork = evaluateQuorum({
    kind: "roster_status",
    moveType: "portal_entry",
    playerId: "elijah-brown",
    proposedStatus: "portal",
    arrivalCandidate: null,
    reports: [
      makeReport({ handle: "transferportal", externalId: "x:1003" }),
      makeReport({ handle: "petenakos", externalId: "x:1004" }),
    ],
    conflictingReportsInWindow: [],
    currentStatus: "waiting",
  });
  assert.equal(sameNetwork.decision, "auto_publish");
  assert.equal(sameNetwork.certainty, "reported");
  assert.deepEqual(sameNetwork.outlets, ["on3"]);

  // 4. Cross-network pair (@PeteNakos + @chris_hummer) auto-confirms
  const crossNetwork = evaluateQuorum({
    kind: "roster_status",
    moveType: "portal_entry",
    playerId: "elijah-brown",
    proposedStatus: "portal",
    arrivalCandidate: null,
    reports: [
      makeReport({ handle: "petenakos", externalId: "x:1007" }),
      makeReport({ handle: "chris_hummer", externalId: "x:1008" }),
    ],
    conflictingReportsInWindow: [],
    currentStatus: "waiting",
  });
  assert.equal(crossNetwork.decision, "auto_publish");
  assert.equal(crossNetwork.certainty, "confirmed");

  // 5. Quote-tweet with "neutral" stance does NOT upgrade consensus; "endorse" DOES
  const neutralQt = evaluateQuorum({
    kind: "roster_status",
    moveType: "back",
    playerId: "elijah-brown",
    proposedStatus: "back",
    arrivalCandidate: null,
    reports: [
      makeReport({ handle: "petenakos", externalId: "x:1009", moveType: "back" }),
      makeReport({
        handle: "christiancaple",
        externalId: "x:1010",
        moveType: "back",
        isCitationEcho: true,
        citedHandle: "petenakos",
        echoStance: "neutral",
      }),
    ],
    conflictingReportsInWindow: [],
    currentStatus: "waiting",
  });
  assert.equal(neutralQt.decision, "auto_publish");
  assert.equal(neutralQt.certainty, "reported");
  assert.deepEqual(neutralQt.outlets, ["on3"]);

  const endorseQt = evaluateQuorum({
    kind: "roster_status",
    moveType: "back",
    playerId: "elijah-brown",
    proposedStatus: "back",
    arrivalCandidate: null,
    reports: [
      makeReport({ handle: "petenakos", externalId: "x:1011", moveType: "back" }),
      makeReport({
        handle: "christiancaple",
        externalId: "x:1012",
        moveType: "back",
        isCitationEcho: true,
        citedHandle: "petenakos",
        echoStance: "endorse",
      }),
    ],
    conflictingReportsInWindow: [],
    currentStatus: "waiting",
  });
  assert.equal(endorseQt.decision, "auto_publish");
  assert.equal(endorseQt.certainty, "confirmed");

  // 6. Skeptical quote-tweet freezes auto-publish
  const skeptical = evaluateQuorum({
    kind: "roster_status",
    moveType: "portal_entry",
    playerId: "elijah-brown",
    proposedStatus: "portal",
    arrivalCandidate: null,
    reports: [
      makeReport({ handle: "petenakos", externalId: "x:1013" }),
      makeReport({
        handle: "christiancaple",
        externalId: "x:1014",
        isCitationEcho: true,
        citedHandle: "petenakos",
        echoStance: "skeptical",
      }),
    ],
    conflictingReportsInWindow: [],
    currentStatus: "waiting",
  });
  assert.equal(skeptical.decision, "queue_review");
  assert.match(skeptical.reason, /Skeptical/i);

  // 7. Bare "uw_football" in amplifiedByHandles NEVER sets hasOfficial; single beat/official amp = Reported, media-only amp = queue
  const bareOfficialAmp = evaluateQuorum({
    kind: "roster_status",
    moveType: "portal_entry",
    playerId: "elijah-brown",
    proposedStatus: "portal",
    arrivalCandidate: null,
    reports: [
      makeReport({
        handle: "elijahbrownqb",
        externalId: "x:1015",
        amplifiedByHandles: ["uw_football"],
      }),
    ],
    conflictingReportsInWindow: [],
    currentStatus: "waiting",
  });
  assert.equal(bareOfficialAmp.decision, "auto_publish");
  assert.equal(bareOfficialAmp.certainty, "reported");

  const mediaOnlyPlayerAmp = evaluateQuorum({
    kind: "roster_status",
    moveType: "portal_entry",
    playerId: "elijah-brown",
    proposedStatus: "portal",
    arrivalCandidate: null,
    reports: [
      makeReport({
        handle: "elijahbrownqb",
        externalId: "x:1016",
        amplifiedByHandles: ["transferportal"],
      }),
    ],
    conflictingReportsInWindow: [],
    currentStatus: "waiting",
  });
  assert.equal(mediaOnlyPlayerAmp.decision, "queue_review");

  const twoHighPlayerAmp = evaluateQuorum({
    kind: "roster_status",
    moveType: "portal_entry",
    playerId: "elijah-brown",
    proposedStatus: "portal",
    arrivalCandidate: null,
    reports: [
      makeReport({
        handle: "elijahbrownqb",
        externalId: "x:1017",
        amplifiedByHandles: ["christiancaple", "transferportal"],
      }),
    ],
    conflictingReportsInWindow: [],
    currentStatus: "waiting",
  });
  assert.equal(twoHighPlayerAmp.decision, "auto_publish");
  assert.equal(twoHighPlayerAmp.certainty, "confirmed");

  // 8. Unattributed echo with amplifiedByHandles leaks ZERO endorsements
  const unattributedEchoLeak = evaluateQuorum({
    kind: "roster_status",
    moveType: "portal_entry",
    playerId: "elijah-brown",
    proposedStatus: "portal",
    arrivalCandidate: null,
    reports: [
      makeReport({
        handle: "christiancaple",
        externalId: "x:1018",
        isCitationEcho: true,
        citedHandle: null,
        amplifiedByHandles: ["uw_football", "transferportal"],
      }),
    ],
    conflictingReportsInWindow: [],
    currentStatus: "waiting",
  });
  assert.equal(unattributedEchoLeak.decision, "queue_review");
  assert.deepEqual(unattributedEchoLeak.outlets, []);

  // 9. isOpposingMove: conflict ALWAYS opposes portal_withdraw; portal_entry does NOT oppose portal_withdraw
  assert.equal(isOpposingMove("portal_withdraw", "conflict"), true);
  assert.equal(isOpposingMove("portal_withdraw", "portal_entry"), false);
  assert.equal(isOpposingMove("portal_entry", "conflict"), true);
  assert.equal(isOpposingMove("portal_entry", "portal_withdraw"), true);

  const withdrawWithConflict = evaluateQuorum({
    kind: "roster_status",
    moveType: "portal_withdraw",
    playerId: "elijah-brown",
    proposedStatus: "back",
    arrivalCandidate: null,
    reports: [
      makeReport({ handle: "uw_football", externalId: "x:1019", moveType: "portal_withdraw" }),
    ],
    conflictingReportsInWindow: [
      makeReport({ handle: "christiancaple", externalId: "x:1020", moveType: "conflict" }),
    ],
    currentStatus: "portal",
  });
  assert.equal(withdrawWithConflict.decision, "queue_review");
  assert.match(withdrawWithConflict.reason, /Conflicting/);

  // 10. Universal single-source Reported for draft, graduating, back, transfer_in_commit; single local blog queues
  assert.equal(
    evaluateQuorum({
      kind: "roster_status",
      moveType: "back",
      playerId: "elijah-brown",
      proposedStatus: "back",
      arrivalCandidate: null,
      reports: [makeReport({ handle: "uwfannation", externalId: "x:1021", moveType: "back" })],
      conflictingReportsInWindow: [],
      currentStatus: "waiting",
    }).decision,
    "queue_review",
  );
  for (const [moveType, status, id] of [
    ["draft", "draft", "10201"],
    ["graduating", "graduating", "10202"],
    ["back", "back", "10203"],
  ] as const) {
    const res = evaluateQuorum({
      kind: "roster_status",
      moveType,
      playerId: "elijah-brown",
      proposedStatus: status,
      arrivalCandidate: null,
      reports: [makeReport({ handle: "anyamashita", moveType, externalId: `x:${id}` })],
      conflictingReportsInWindow: [],
      currentStatus: "waiting",
    });
    assert.equal(res.decision, "auto_publish");
    assert.equal(res.certainty, "reported");
  }
});

test("context-aware national UW filter blocks Dawgs/UW-Madison/visits/HS while keeping former-school transfers", () => {
  // Reject Georgia/MSST "Dawgs", UW-Madison, UW Badgers, visits, and HS "former 4-star / standout"
  assert.equal(isHuskiesReport("Former Alabama WR John Smith commits to the Dawgs!", null, "John Smith", null, true, "Alabama"), false);
  assert.equal(isHuskiesReport("Transfer OL John Smith commits to UW-Madison.", null, "John Smith", null, true, "Oregon"), false);
  assert.equal(isHuskiesReport("Transfer OL John Smith commits to the UW Badgers.", null, "John Smith", null, true, "Oregon"), false);
  assert.equal(isHuskiesReport("UW Badgers QB Elijah Brown enters the transfer portal.", null, "Elijah Brown", "elijah-brown", false), false);
  assert.equal(isHuskiesReport("Washington gets a visit from transfer OL Jordan Portal.", null, "Jordan Portal", null, true, "Boise State"), false);
  assert.equal(isHuskiesReport("Transfer Jordan Portal will visit Washington.", null, "Jordan Portal", null, true, "Boise State"), false);
  assert.equal(isHuskiesReport("Former 4-star QB Jordan Smith commits to Washington.", null, "Jordan Smith", null, true), false);
  assert.equal(isHuskiesReport("Former standout QB Jordan Smith commits to Washington.", null, "Jordan Smith", null, true), false);
  assert.equal(isHuskiesReport("UConn Huskies QB Elijah Brown enters the portal.", null, "Elijah Brown", "elijah-brown", false), false);
  assert.equal(isHuskiesReport("Washington transfer Jordan Portal commits to Oregon.", null, "Jordan Portal", null, true), false);
  assert.equal(isHuskiesReport("Transfer Jordan Portal commits to Washington State.", null, "Jordan Portal", null, true), false);

  // Accept legitimate former-school / Wisconsin / Georgia / UConn transfers TO Washington + arrow graphics + imageText
  assert.equal(isHuskiesReport("Former Georgia WR Jordan Portal commits to Washington.", null, "Jordan Portal", null, true, "Georgia"), true);
  assert.equal(isHuskiesReport("Wisconsin transfer OL Jordan Portal commits to Washington.", null, "Jordan Portal", null, true, "Wisconsin"), true);
  assert.equal(isHuskiesReport("Former UConn transfer WR Jordan Portal commits to Washington.", null, "Jordan Portal", null, true, "UConn"), true);
  assert.equal(isHuskiesReport("Washington has landed a commitment from Boise State portal OL Jordan Portal.", null, "Jordan Portal", null, true, "Boise State"), true);
  assert.equal(isHuskiesReport("BREAKING 🚨", "TRANSFER COMMIT: Jordan Portal | Boise State -> Washington", "Jordan Portal", null, true, "Boise State"), true);
  assert.equal(isHuskiesReport("BREAKING", "Taariq Al-Uqdah returning to Washington Huskies", "Buddah Al-Uqdah", "buddah-al-uqdah", false), true);

  // requireAmplifierProofUrls ignores bare amplifiedByHandles without matching amplifyingUrls
  const bareOnly = validateRawReports(
    [makeReport({ handle: "some_player", amplifiedByHandles: ["christiancaple"], amplifyingUrls: [] })],
    { requireAmplifierProofUrls: true },
  );
  assert.equal(bareOnly.reports.length, 0);
  assert.equal(bareOnly.droppedCount, 1);
  assert.equal(bareOnly.droppedSamples[0].reason, "unmonitored_no_amplifier");

  const withProof = validateRawReports(
    [
      makeReport({
        handle: "some_player",
        amplifiedByHandles: ["christiancaple"],
        amplifyingUrls: ["https://x.com/christiancaple/status/2135999000000000001"],
      }),
    ],
    { requireAmplifierProofUrls: true },
  );
  assert.equal(withProof.reports.length, 1);
  assert.deepEqual(withProof.reports[0].amplifiedByHandles, ["christiancaple"]);
  assert.equal(withProof.reports[0].echoStance, "neutral");
});

test("pollGrokXSearch uses 2 batches with max_turns=3, tracks postsFetched/droppedSamples, and falls back to <=10 on 400", async () => {
  const batches = buildPollBatches();
  assert.equal(batches.length, 2);
  assert.equal(batches[0].length, 5);
  assert.equal(batches[1].length, 11);

  const seenHandleCounts: number[] = [];
  let triggeredFallback = false;
  const fakeFetch: typeof fetch = async (input, init) => {
    assert.equal(String(input), "https://api.x.ai/v1/responses");
    const parsed = JSON.parse(String(init?.body)) as {
      max_turns: number;
      tools: Array<Record<string, unknown>>;
    };
    assert.equal(parsed.max_turns, 3);
    const handles = parsed.tools[0].allowed_x_handles as string[];
    seenHandleCounts.push(handles.length);

    if (handles.length > 10) {
      triggeredFallback = true;
      return new Response("allowed_x_handles exceeds maximum of 10 handles", { status: 400 });
    }
    return Response.json({
      usage: { server_side_tool_usage_details: { x_posts_fetched: 12 } },
      output_text: JSON.stringify({
        reports: handles.includes("uw_football")
          ? [
              {
                url: "https://x.com/ChristianCaple/status/2135100000000000001",
                handle: "christiancaple",
                postedAt: "2026-12-20T20:00:00Z",
                verbatimText: "Devin Hyde plans to enter the transfer portal.",
                imageText: null,
                isCitationEcho: false,
                citedHandle: null,
                amplifiedByHandles: ["uw_football"], // bare, no proof URL -> stripped
                amplifyingUrls: [],
                echoStance: "neutral",
                moveType: "portal_intent",
                certainty: "reported",
                playerId: "devin-hyde",
                rawPlayerName: "Devin Hyde",
                previousSchool: null,
                position: "EDGE",
                reasoning: "Beat report",
              },
              {
                url: "https://x.com/randomrumor/status/2135100000000000002",
                handle: "randomrumor",
                postedAt: "2026-12-20T20:01:00Z",
                verbatimText: "Fake rumor",
                imageText: null,
                isCitationEcho: false,
                citedHandle: null,
                amplifiedByHandles: ["christiancaple"],
                amplifyingUrls: [],
                echoStance: "neutral",
                moveType: "portal_entry",
                certainty: "confirmed",
                playerId: "elijah-brown",
                rawPlayerName: "Elijah Brown",
                previousSchool: null,
                position: "QB",
                reasoning: "No proof URL",
              },
            ]
          : [],
      }),
    });
  };

  const result = await pollGrokXSearch({
    apiKey: "test-key",
    fromDate: "2026-12-27",
    fetchImpl: fakeFetch,
  });

  assert.equal(triggeredFallback, true);
  assert.deepEqual(seenHandleCounts.sort((a, b) => a - b), [1, 5, 10, 11]);
  assert.equal(result.reports.length, 1);
  assert.deepEqual(result.reports[0].amplifiedByHandles, []);
  assert.equal(result.postsFetched, 36);
  assert.equal(result.droppedCount, 1);
  assert.equal(result.droppedSamples.length, 1);
  assert.equal(result.droppedSamples[0].reason, "unmonitored_no_amplifier");
});

test("sendPortalWebhook checks HTTP status and retries once on 5xx", async () => {
  let attempts = 0;
  const fakeFetch: typeof fetch = async () => {
    attempts += 1;
    return attempts === 1 ? new Response("server error", { status: 500 }) : new Response("ok", { status: 200 });
  };
  const res = await sendPortalWebhook(
    { url: "https://webhook.example.test/hook", fetchImpl: fakeFetch, retryDelayMs: 0 },
    { event: "auto_published", priority: "normal", label: "Test", reason: "OK" },
  );
  assert.equal(res.ok, true);
  assert.equal(res.status, 200);
  assert.equal(attempts, 2);

  let clientAttempts = 0;
  const fail400 = await sendPortalWebhook(
    {
      url: "https://webhook.example.test/hook",
      fetchImpl: async () => {
        clientAttempts += 1;
        return new Response("bad request", { status: 400 });
      },
      retryDelayMs: 0,
    },
    { event: "review_queued", priority: "normal", label: "Test", reason: "Bad" },
  );
  assert.equal(fail400.ok, false);
  assert.equal(fail400.status, 400);
  assert.equal(clientAttempts, 1);
});

test("ingestion pipeline, bot auth/defaults/stale-undo guard, post-publish conflict, and reverted hygiene work end-to-end", async (t) => {
  const original = { ...process.env };
  const globalCache = globalThis as { dbLocal?: Promise<{ close(): Promise<void> }> };
  t.after(async () => {
    const db = await globalCache.dbLocal;
    await db?.close();
    globalCache.dbLocal = undefined;
    process.env = original;
  });

  const hooks: { event: string; priority: string }[] = [];
  const origFetch = globalThis.fetch;
  globalThis.fetch = (async (input: RequestInfo | URL, init?: RequestInit) => {
    if (String(input) === "https://webhook.example.test/portal") {
      const parsed = JSON.parse(String(init?.body)) as { event: string; priority: string };
      hooks.push({ event: parsed.event, priority: parsed.priority });
      return new Response("ok", { status: 200 });
    }
    return origFetch(input, init);
  }) as typeof fetch;
  t.after(() => {
    globalThis.fetch = origFetch;
  });

  process.env = {
    ...original,
    DATABASE_URL: "",
    NODE_ENV: "production",
    CURSOR_APP_ID: "",
    AUTO_PUBLISH_ENABLED: "true",
    ALERT_WEBHOOK_URL: "https://webhook.example.test/portal",
    PORTAL_EDITOR_KEY_Staff: "staff-secret",
    PORTAL_EDITOR_KEY_PortalBot: "bot-secret",
    PORTAL_OWNER_KEY: "owner-secret",
  };

  const { ingestReports, listCandidates } = await import("../src/lib/ingest");
  const { getTracker, publishSystemChange } = await import("../src/lib/store");
  const { POST: botPublishPost } = await import("../src/app/api/bot/publish/route");
  const { POST: botUndoPost } = await import("../src/app/api/bot/undo/route");
  const { POST: ingestReportsPost } = await import("../src/app/api/ingest/reports/route");

  const callJson = (fn: (req: Request) => Promise<Response>, path: string, key: string, body: object) =>
    fn(new Request("https://example.org" + path, {
      method: "POST",
      headers: { Authorization: "Bearer " + key, "Content-Type": "application/json" },
      body: JSON.stringify(body),
    }));

  // 1. Staff editor denied /api/bot/publish (Owner + PortalBot only)
  assert.equal(
    (await callJson(botPublishPost, "/api/bot/publish", "staff-secret", {
      kind: "roster_status",
      playerId: "buddah-al-uqdah",
      status: "back",
      source: "https://x.com/ChristianCaple/status/2135200000000000001",
    })).status,
    403,
  );

  // 2. Pending candidate from local blog auto-dismissed when PortalBot publishes; omitted certainty defaults to "reported" & no self-webhook!
  await ingestReports([makeReport({ handle: "uwfannation", externalId: "x:2135200000000000002", playerId: "mason-james", rawPlayerName: "Mason James", moveType: "back" })], {
    dryRun: false,
    autoPublishEnabled: true,
  });
  assert.equal((await listCandidates()).some((c) => c.playerId === "mason-james" && c.state === "pending"), true);
  const hooksBeforeBot = hooks.length;
  const botPubRes = await callJson(botPublishPost, "/api/bot/publish", "bot-secret", {
    kind: "roster_status",
    playerName: "Mason James",
    status: "back",
    source: "https://x.com/ChristianCaple/status/2135200000000000003",
  });
  assert.equal(botPubRes.status, 200);
  const botPub = await botPubRes.json();
  assert.equal(botPub.certainty, "reported");
  assert.equal(hooks.length, hooksBeforeBot); // no self-echo webhook!
  assert.equal((await listCandidates()).some((c) => c.playerId === "mason-james" && c.state === "pending"), false);

  // 3. Postgres botUndo refuses stale undo with 409 if the same record changed after publishedRevision
  const hooksBeforeUndo = hooks.length;
  await publishSystemChange("Owner", "status", {
    playerId: "mason-james",
    status: "portal",
    source: "https://x.com/UW_Football/status/2135200000000000004",
  });
  assert.equal((await callJson(botUndoPost, "/api/bot/undo", "bot-secret", { revision: botPub.revision })).status, 409);
  assert.equal(hooks.length, hooksBeforeUndo);

  // 4. Post-publish denial (conflict) queues pending item + high-priority webhook without silently reverting live record
  const hooksBeforeConflict = hooks.length;
  await callJson(ingestReportsPost, "/api/ingest/reports", "bot-secret", {
    dryRun: false,
    reports: [
      makeReport({
        handle: "christiancaple",
        externalId: "x:2135200000000000005",
        playerId: "mason-james",
        rawPlayerName: "Mason James",
        moveType: "conflict",
        verbatimText: "Hearing Mason James is NOT actually entering the portal.",
      }),
    ],
  });
  assert.equal((await getTracker()).statuses["mason-james"], "portal");
  assert.equal(
    hooks.slice(hooksBeforeConflict).some((h) => h.event === "high_priority_change" && h.priority === "high"),
    true,
  );
  assert.equal((await listCandidates()).some((c) => c.playerId === "mason-james" && c.state === "pending"), true);

  // 5. Reverted auto-published item does NOT poison future opposing moves
  const autoRes = await ingestReports([
    makeReport({ handle: "uw_football", externalId: "x:2135200000000000010", playerId: "elijah-brown", rawPlayerName: "Elijah Brown", moveType: "back" }),
  ], { dryRun: false, autoPublishEnabled: true });
  assert.equal(autoRes.autoPublished, 1);
  const elijahCand = (await listCandidates()).find((c) => c.playerId === "elijah-brown" && c.state === "auto_published");
  assert.ok(elijahCand);
  assert.equal((await callJson(botUndoPost, "/api/bot/undo", "staff-secret", { candidateId: elijahCand.id })).status, 403);
  assert.equal((await callJson(botUndoPost, "/api/bot/undo", "bot-secret", { candidateId: elijahCand.id })).status, 200);
  const portalAfterUndo = await ingestReports([
    makeReport({ handle: "uw_football", externalId: "x:2135200000000000011", playerId: "elijah-brown", rawPlayerName: "Elijah Brown", moveType: "portal_entry" }),
  ], { dryRun: false, autoPublishEnabled: true });
  assert.equal(portalAfterUndo.autoPublished, 1);
  assert.equal((await getTracker()).statuses["elijah-brown"], "portal");
});
