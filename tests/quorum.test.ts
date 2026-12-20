import assert from "node:assert/strict";
import test from "node:test";
import { pollGrokXSearch, validateRawReports } from "../src/lib/grokPoller";
import {
  buildFingerprint,
  evaluateQuorum,
  looksNonTransfer,
  matchRosterPlayer,
  type NormalizedReport,
} from "../src/lib/quorum";
import { inferSourceFromUrl, MONITORED_ACCOUNTS, parseXStatusUrl } from "../src/lib/sources";

function makeReport(overrides: Partial<NormalizedReport> = {}): NormalizedReport {
  const handle = overrides.handle ?? "christiancaple";
  const tweetId = overrides.externalId?.replace(/^x:/, "") ?? "2135000000000000001";
  const outletMap: Record<string, { outlet: string; tier: NormalizedReport["tier"] }> = {
    uw_football: { outlet: "uw_athletics", tier: "official" },
    christiancaple: { outlet: "on_montlake", tier: "beat" },
    lockedonhuskies: { outlet: "locked_on_huskies", tier: "beat" },
    dubduphuskies: { outlet: "dubd_up", tier: "media" },
  };
  const info = outletMap[handle] ?? { outlet: "other", tier: "media" };
  return {
    externalId: `x:${tweetId}`,
    url: `https://x.com/${handle}/status/${tweetId}`,
    handle,
    outlet: info.outlet,
    tier: info.tier,
    postedAt: new Date().toISOString(),
    verbatimText: "Washington QB Elijah Brown is entering the transfer portal.",
    isCitationEcho: false,
    citedHandle: null,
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

test("source URL parsing, attribution inference, roster matching, and HS guard", () => {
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
  assert.equal(inferSourceFromUrl("https://gohuskies.com/news/2026/12/2/signing").tier, "official");
  assert.equal(inferSourceFromUrl("https://x.com/somebodyelse/status/999").label, "@somebodyelse (X)");

  assert.equal(matchRosterPlayer("Buddah Al-Uqdah"), "buddah-al-uqdah");
  assert.equal(matchRosterPlayer("Taariq Al-Uqdah"), "buddah-al-uqdah");
  assert.equal(matchRosterPlayer("DCB"), "dcb");
  assert.equal(matchRosterPlayer("Derek Colman-Brusa"), "dcb");
  assert.equal(matchRosterPlayer("Xe'ree Alexander"), "xeree-alexander");
  assert.equal(matchRosterPlayer("Treston \"Kini\" McMillan"), "uw-17694");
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
    looksNonTransfer({
      rawPlayerName: "Alex Transfer",
      verbatimText: "Former Oregon State OL Alex Transfer commits to Washington via the transfer portal.",
    }),
    false,
  );
  assert.equal(buildFingerprint(makeReport({ moveType: "ignore" })), null);
});

test("quorum enforces Tier-1 fast-track, independent outlets, echo dedupe, intent safeguards, conflicts, and reversals", () => {
  // 1. @UW_Football alone auto-publishes forward roster move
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
  assert.match(officialMove.reason, /UW_Football/);

  // 2. @UW_Football alone auto-publishes incoming transfer
  const officialArrival = evaluateQuorum({
    kind: "arrival",
    moveType: "transfer_in_signed",
    playerId: null,
    proposedStatus: null,
    arrivalCandidate: {
      name: "Jordan Portal",
      school: "Boise State",
      position: "OL",
      stage: "Signed",
      announced: "2026-12-21",
      source: "https://x.com/uw_football/status/1002",
    },
    reports: [
      makeReport({
        handle: "uw_football",
        externalId: "x:1002",
        moveType: "transfer_in_signed",
        playerId: null,
        rawPlayerName: "Jordan Portal",
        previousSchool: "Boise State",
        position: "OL",
        verbatimText: "Signed transfer OL Jordan Portal from Boise State!",
      }),
    ],
    conflictingReportsInWindow: [],
    existingArrivals: [],
  });
  assert.equal(officialArrival.decision, "auto_publish");

  // 3. Single beat report publishes only as reported
  const singleBeat = evaluateQuorum({
    kind: "roster_status",
    moveType: "portal_entry",
    playerId: "elijah-brown",
    proposedStatus: "portal",
    arrivalCandidate: null,
    reports: [makeReport({ handle: "christiancaple", externalId: "x:1003" })],
    conflictingReportsInWindow: [],
    currentStatus: "waiting",
  });
  assert.equal(singleBeat.decision, "auto_publish");
  assert.equal(singleBeat.certainty, "reported");

  // 4. @ChristianCaple + @LockedOnHuskies auto-publish
  const twoOutlets = evaluateQuorum({
    kind: "roster_status",
    moveType: "portal_entry",
    playerId: "elijah-brown",
    proposedStatus: "portal",
    arrivalCandidate: null,
    reports: [
      makeReport({ handle: "christiancaple", externalId: "x:1004" }),
      makeReport({ handle: "lockedonhuskies", externalId: "x:1005" }),
    ],
    conflictingReportsInWindow: [],
    currentStatus: "waiting",
  });
  assert.equal(twoOutlets.decision, "auto_publish");
  assert.equal(twoOutlets.certainty, "confirmed");
  assert.deepEqual(twoOutlets.outlets.sort(), ["locked_on_huskies", "on_montlake"]);

  // 5. Intra-quorum echo (@dubduphuskies citing @ChristianCaple) counts as 1 outlet
  const echo = evaluateQuorum({
    kind: "roster_status",
    moveType: "portal_entry",
    playerId: "elijah-brown",
    proposedStatus: "portal",
    arrivalCandidate: null,
    reports: [
      makeReport({ handle: "christiancaple", externalId: "x:1006" }),
      makeReport({
        handle: "dubduphuskies",
        externalId: "x:1007",
        isCitationEcho: true,
        citedHandle: "christiancaple",
      }),
    ],
    conflictingReportsInWindow: [],
    currentStatus: "waiting",
  });
  assert.equal(echo.decision, "auto_publish");
  assert.equal(echo.certainty, "reported");
  assert.equal(echo.outlets.length, 1);

  // 6. Unattributed echo is ignored for quorum
  const unattributedEcho = evaluateQuorum({
    kind: "roster_status",
    moveType: "portal_entry",
    playerId: "elijah-brown",
    proposedStatus: "portal",
    arrivalCandidate: null,
    reports: [
      makeReport({ handle: "christiancaple", externalId: "x:1008" }),
      makeReport({
        handle: "dubduphuskies",
        externalId: "x:1009",
        isCitationEcho: true,
        citedHandle: null,
      }),
    ],
    conflictingReportsInWindow: [],
    currentStatus: "waiting",
  });
  assert.equal(unattributedEcho.decision, "auto_publish");
  assert.equal(unattributedEcho.certainty, "reported");
  assert.equal(unattributedEcho.outlets.length, 1);

  // 7. A future-dated report is held even with several outlets.
  const intent = evaluateQuorum({
    kind: "roster_status",
    moveType: "portal_intent",
    playerId: "devin-hyde",
    proposedStatus: null,
    arrivalCandidate: null,
    reports: [
      makeReport({ handle: "christiancaple", externalId: "x:1010", moveType: "portal_intent", certainty: "reported", playerId: "devin-hyde", rawPlayerName: "Devin Hyde" }),
      makeReport({ handle: "lockedonhuskies", externalId: "x:1011", moveType: "portal_intent", certainty: "reported", playerId: "devin-hyde", rawPlayerName: "Devin Hyde" }),
      makeReport({ handle: "dubduphuskies", externalId: "x:1012", moveType: "portal_intent", certainty: "reported", playerId: "devin-hyde", rawPlayerName: "Devin Hyde" }),
    ].map(r => ({ ...r, postedAt: new Date(Date.now() + 3600_000).toISOString() })),
    conflictingReportsInWindow: [],
    currentStatus: "waiting",
  });
  assert.equal(intent.decision, "queue_review");
  assert.match(intent.reason, /intent/i);

  // 8. Conflicting report freezes auto-publish
  const conflict = evaluateQuorum({
    kind: "roster_status",
    moveType: "portal_entry",
    playerId: "elijah-brown",
    proposedStatus: "portal",
    arrivalCandidate: null,
    reports: [
      makeReport({ handle: "christiancaple", externalId: "x:1013" }),
      makeReport({ handle: "lockedonhuskies", externalId: "x:1014" }),
    ],
    conflictingReportsInWindow: [
      makeReport({ handle: "dubduphuskies", externalId: "x:1015", moveType: "conflict" }),
    ],
    currentStatus: "waiting",
  });
  assert.equal(conflict.decision, "queue_review");
  assert.match(conflict.reason, /Conflicting/);

  // 9. Reversal (back -> portal) and portal_withdraw require editor approval
  const reversal = evaluateQuorum({
    kind: "roster_status",
    moveType: "portal_entry",
    playerId: "demond-williams-jr",
    proposedStatus: "portal",
    arrivalCandidate: null,
    reports: [
      makeReport({ handle: "uw_football", externalId: "x:1016", playerId: "demond-williams-jr", rawPlayerName: "Demond Williams Jr." }),
    ],
    conflictingReportsInWindow: [],
    currentStatus: "back",
  });
  assert.equal(reversal.decision, "queue_review");
  assert.match(reversal.reason, /reversal/i);

  const withdraw = evaluateQuorum({
    kind: "roster_status",
    moveType: "portal_withdraw",
    playerId: "elijah-brown",
    proposedStatus: "back",
    arrivalCandidate: null,
    reports: [
      makeReport({ handle: "uw_football", externalId: "x:1017", moveType: "portal_withdraw" }),
    ],
    conflictingReportsInWindow: [],
    currentStatus: "portal",
  });
  assert.equal(withdraw.decision, "queue_review");
  assert.match(withdraw.reason, /withdrawal/i);

  // 10. Editor-locked status requires manual review
  const editorLocked = evaluateQuorum({
    kind: "roster_status",
    moveType: "portal_entry",
    playerId: "elijah-brown",
    proposedStatus: "portal",
    arrivalCandidate: null,
    reports: [
      makeReport({ handle: "christiancaple", externalId: "x:1018" }),
      makeReport({ handle: "lockedonhuskies", externalId: "x:1019" }),
    ],
    conflictingReportsInWindow: [],
    currentStatus: "waiting",
    currentMeta: {
      sourceTier: "beat",
      sourceLabel: "Manual",
      certainty: "confirmed",
      verifiedBy: "editor",
      reportedAt: null,
      citations: [],
    },
  });
  assert.equal(editorLocked.decision, "queue_review");
  assert.match(editorLocked.reason, /editor\/official/i);
});

test("a portal entry still needs a current, attributable report for the right player", () => {
  const check = (fields: Partial<NormalizedReport>) => evaluateQuorum({
    kind: "roster_status", moveType: "portal_entry", proposedStatus: "portal", currentStatus: "waiting",
    playerId: "elijah-brown", arrivalCandidate: null, reports: [makeReport(fields)], conflictingReportsInWindow: [],
  });
  assert.equal(check({ certainty: "reported" }).decision, "auto_publish");
  assert.equal(check({ certainty: "reported" }).certainty, "reported");
  assert.equal(check({ rawPlayerName: "Someone Else" }).decision, "queue_review");
  assert.equal(check({ isCitationEcho: true }).decision, "queue_review");
  assert.equal(check({ handle: "randomrumor" }).decision, "queue_review");
  assert.equal(check({ postedAt: new Date(Date.now() - 49 * 3600_000).toISOString() }).decision, "queue_review");
  assert.equal(check({ postedAt: new Date(Date.now() + 3600_000).toISOString() }).decision, "queue_review");
});

test("national reports need independent UW evidence before they can enter the queue", () => {
  const national = makeReport({ handle: "hayesfawcett3" });
  const accepts = (overrides: Partial<NormalizedReport>) =>
    validateRawReports([{ ...national, ...overrides }]).reports.length === 1;
  assert.ok(accepts({ playerId: null }));
  assert.ok(!accepts({ playerId: "devin-hyde" }));
  assert.ok(!accepts({ rawPlayerName: "Unknown Player", verbatimText: "Washington QB Unknown Player enters the portal." }));
  assert.ok(!accepts({ verbatimText: "Washington QB Someone Else is entering the portal." }));
  assert.ok(!accepts({ verbatimText: "Oregon QB Elijah Brown enters the portal." }));
  assert.ok(!accepts({ verbatimText: "Washington State QB Elijah Brown enters the portal." }));

  const arrival = { moveType: "transfer_in_commit", rawPlayerName: "Jordan Portal",
    playerId: null, previousSchool: "Boise State" } as const;
  const incoming = (verbatimText: string) => accepts({ ...arrival, verbatimText });
  assert.ok(incoming("Boise State transfer Jordan Portal has committed to Washington!"));
  assert.ok(incoming("Transfer Jordan Portal signs with @UW_Football."));
  assert.ok(!incoming("Washington transfer Jordan Portal commits to Oregon."));
  assert.ok(!incoming("Transfer Jordan Portal commits to Washington State."));
  assert.ok(!incoming("Transfer Jordan Portal will visit Washington."));
  assert.ok(!incoming("High school QB Jordan Portal commits to Washington."));
});

test("pollGrokXSearch sends the allowed handles with image understanding and drops invalid URLs", async () => {
  let capturedBody: Record<string, unknown> | null = null;
  const fakeFetch: typeof fetch = async (input, init) => {
    assert.equal(String(input), "https://api.x.ai/v1/responses");
    capturedBody = JSON.parse(String(init?.body));
    return Response.json({
      output: [
        {
          content: [
            {
              type: "output_text",
              text: JSON.stringify({
                reports: [
                  {
                    url: "https://x.com/ChristianCaple/status/2135100000000000001",
                    handle: "@ChristianCaple",
                    postedAt: "2026-12-20T20:00:00Z",
                    verbatimText: "Devin Hyde plans to enter the transfer portal.",
                    isCitationEcho: false,
                    citedHandle: null,
                    moveType: "portal_intent",
                    certainty: "reported",
                    playerId: null,
                    rawPlayerName: "Devin Hyde",
                    previousSchool: null,
                    position: "EDGE",
                    reasoning: "Beat report of intent",
                  },
                  {
                    url: "https://x.com/randomrumor/status/2135100000000000002",
                    handle: "randomrumor",
                    postedAt: "2026-12-20T20:01:00Z",
                    verbatimText: "Fake rumor",
                    isCitationEcho: false,
                    citedHandle: null,
                    moveType: "portal_entry",
                    certainty: "confirmed",
                    playerId: "elijah-brown",
                    rawPlayerName: "Elijah Brown",
                    previousSchool: null,
                    position: "QB",
                    reasoning: "Unlisted handle",
                  },
                  {
                    url: "https://example.com/not-a-tweet",
                    handle: "uw_football",
                    postedAt: "2026-12-20T20:02:00Z",
                    verbatimText: "Bad URL",
                    isCitationEcho: false,
                    citedHandle: null,
                    moveType: "back",
                    certainty: "confirmed",
                    playerId: "elijah-brown",
                    rawPlayerName: "Elijah Brown",
                    previousSchool: null,
                    position: "QB",
                    reasoning: "Invalid URL",
                  },
                ],
              }),
            },
          ],
        },
      ],
    });
  };

  const result = await pollGrokXSearch({
    apiKey: "test-key",
    fromDate: "2026-12-19",
    fetchImpl: fakeFetch,
  });

  assert.ok(capturedBody);
  const tools = (capturedBody as { tools: Array<Record<string, unknown>> }).tools;
  assert.deepEqual(MONITORED_ACCOUNTS.map(a => a.displayName), [
    "@UW_Football", "@ChristianCaple", "@LockedOnHuskies", "@dubduphuskies", "@ANYamashita", "@Hayesfawcett3",
  ]);
  assert.deepEqual(
    tools[0].allowed_x_handles,
    MONITORED_ACCOUNTS.map((a) => a.handle),
  );
  assert.equal(tools[0].enable_image_understanding, true);
  assert.equal(tools[0].from_date, "2026-12-19");

  assert.equal(result.reports.length, 1);
  assert.equal(result.droppedCount, 2);
  assert.equal(result.reports[0].playerId, "devin-hyde");
  assert.equal(result.reports[0].externalId, "x:2135100000000000001");
  assert.equal(result.reports[0].outlet, "on_montlake");
});

test("one current monitored source can publish intent only for a matching undecided player", () => {
  const report = makeReport({ moveType: "portal_intent", certainty: "reported", postedAt: new Date().toISOString() });
  const evaluate = (changes: Partial<Parameters<typeof evaluateQuorum>[0]>) => evaluateQuorum({
    kind: "roster_status", moveType: "portal_intent", playerId: report.playerId, currentStatus: "waiting",
    arrivalCandidate: null, proposedStatus: null, reports: [report], conflictingReportsInWindow: [], ...changes,
  });
  assert.equal(evaluate({}).decision, "auto_publish");
  assert.equal(evaluate({ reports: [{ ...report, certainty: "confirmed" }] }).certainty, "reported");
  assert.equal(evaluate({ currentStatus: "back" }).decision, "queue_review");
  assert.equal(evaluate({ currentStatus: "portal" }).decision, "ignore");
  assert.equal(evaluate({ reports: [{ ...report, rawPlayerName: "Wrong Player" }] }).decision, "queue_review");
  assert.equal(evaluate({ reports: [{ ...report, url: "https://x.com/unknown/status/123" }] }).decision, "queue_review");
  assert.equal(evaluate({ conflictingReportsInWindow: [makeReport({ moveType: "back" })] }).decision, "queue_review");
});

test("ingestion pipeline deduplicates, supports dry-run, auto-publishes quorum, verifies, approves, dismisses, and owner-undos", async (t) => {
  const original = { ...process.env };
  const globalCache = globalThis as { dbLocal?: Promise<{ close(): Promise<void> }> };
  t.after(async () => {
    const db = await globalCache.dbLocal;
    await db?.close();
    globalCache.dbLocal = undefined;
    process.env = original;
  });

  process.env = {
    ...original,
    DATABASE_URL: "",
    NODE_ENV: "production",
    CURSOR_APP_ID: "",
    PORTAL_EDITOR_KEY_Staff: "staff-secret",
    PORTAL_OWNER_KEY: "owner-secret",
  };

  const { ingestReports, listCandidates } = await import("../src/lib/ingest");
  const { getTracker } = await import("../src/lib/store");
  const { POST: candidatesPost, GET: candidatesGet } = await import("../src/app/api/candidates/route");

  const callCandidates = (method: "GET" | "POST", key: string, body?: object) =>
    method === "GET"
      ? candidatesGet(
          new Request("https://example.org/api/candidates", {
            headers: { Authorization: "Bearer " + key },
          }),
        )
      : candidatesPost(
          new Request("https://example.org/api/candidates", {
            method: "POST",
            headers: { Authorization: "Bearer " + key, "Content-Type": "application/json" },
            body: JSON.stringify(body),
          }),
        );

  const reportA = makeReport({
    handle: "christiancaple",
    externalId: "x:2135200000000000001",
    playerId: "elijah-brown",
    rawPlayerName: "Elijah Brown",
    moveType: "portal_entry",
  });
  const reportB = makeReport({
    handle: "lockedonhuskies",
    externalId: "x:2135200000000000002",
    playerId: "elijah-brown",
    rawPlayerName: "Elijah Brown",
    moveType: "portal_entry",
  });

  // Dry-run does not mutate tracker or create candidates
  const dry = await ingestReports([reportA, reportB], { dryRun: true, autoPublishEnabled: true });
  assert.equal(dry.dryRun, true);
  assert.equal(dry.autoPublished, 0);
  assert.equal(dry.decisions[0].decision, "auto_publish");
  assert.equal((await getTracker()).statuses["elijah-brown"], "waiting");
  assert.equal((await listCandidates()).length, 0);

  // Separate runs publish the departure and then upgrade the same player.
  const first = await ingestReports([reportA], { dryRun: false, autoPublishEnabled: true });
  assert.equal(first.autoPublished, 1);
  const reported = await getTracker();
  assert.equal(reported.statusMeta["elijah-brown"].certainty, "reported");
  const live1 = await ingestReports([reportB], { dryRun: false, autoPublishEnabled: true });
  assert.equal(live1.newReports, 1);
  assert.equal(live1.autoPublished, 1);

  const afterAuto = await getTracker();
  assert.equal(afterAuto.statusMeta["elijah-brown"].certainty, "confirmed");
  assert.deepEqual(afterAuto.summary, reported.summary);
  assert.equal(afterAuto.statuses["elijah-brown"], "portal");
  assert.equal(afterAuto.statusMeta["elijah-brown"].verifiedBy, "auto");
  assert.equal(afterAuto.statusMeta["elijah-brown"].citations.length, 2);

  // Re-ingesting the same reports is deduplicated
  const liveDup = await ingestReports([reportA, reportB], { dryRun: false, autoPublishEnabled: true });
  assert.equal(liveDup.newReports, 0);
  assert.equal(liveDup.autoPublished, 0);

  // Staff editor cannot undo auto-published item, but can verify it
  let queue = await (await callCandidates("GET", "staff-secret")).json();
  const autoCand = queue.candidates.find((c: { state: string }) => c.state === "auto_published");
  assert.ok(autoCand);
  assert.equal(
    (await callCandidates("POST", "staff-secret", { action: "undo", candidateId: autoCand.id, version: afterAuto.revision }))
      .status,
    403,
  );

  // Owner undoes the auto-published move
  const undoRes = await callCandidates("POST", "owner-secret", {
    action: "undo",
    candidateId: autoCand.id,
    version: afterAuto.revision,
  });
  assert.equal(undoRes.status, 200);
  const afterUndo = await getTracker();
  assert.equal(afterUndo.statuses["elijah-brown"], "portal");
  assert.equal(afterUndo.statusMeta["elijah-brown"].certainty, "reported");

  // Single beat report queues for review; staff verifies another auto-published official move
  const singleQueued = makeReport({
    handle: "dubduphuskies",
    externalId: "x:2135200000000000003",
    playerId: "mason-james",
    rawPlayerName: "Mason James",
    moveType: "back",
  });
  const officialMove = makeReport({
    handle: "uw_football",
    externalId: "x:2135200000000000004",
    playerId: "gavin-day",
    rawPlayerName: "Gavin Day",
    moveType: "back",
  });
  const dismissCandidateReport = makeReport({
    handle: "lockedonhuskies",
    externalId: "x:2135200000000000005",
    playerId: "devin-hyde",
    rawPlayerName: "Devin Hyde",
    postedAt: new Date(Date.now() - 72 * 3600_000).toISOString(),
    moveType: "portal_intent",
    certainty: "reported",
  });

  const live2 = await ingestReports([singleQueued, officialMove, dismissCandidateReport], {
    dryRun: false,
    autoPublishEnabled: true,
  });
  assert.equal(live2.autoPublished, 1);
  assert.equal(live2.queued, 2);

  queue = await (await callCandidates("GET", "staff-secret")).json();
  const masonCand = queue.candidates.find((c: { playerId: string }) => c.playerId === "mason-james");
  const gavinCand = queue.candidates.find((c: { playerId: string }) => c.playerId === "gavin-day");
  const devinCand = queue.candidates.find((c: { playerId: string }) => c.playerId === "devin-hyde");
  assert.equal(masonCand.state, "pending");
  assert.equal(gavinCand.state, "auto_published");
  assert.equal(devinCand.state, "pending");

  // Staff verifies Gavin Day (auto -> editor)
  const verifyRes = await callCandidates("POST", "staff-secret", {
    action: "verify",
    candidateId: gavinCand.id,
  });
  assert.equal(verifyRes.status, 200);
  const afterVerify = await getTracker();
  assert.equal(afterVerify.statuses["gavin-day"], "back");
  assert.equal(afterVerify.statusMeta["gavin-day"].verifiedBy, "editor");

  // Staff approves Mason James
  const approveRes = await callCandidates("POST", "staff-secret", {
    action: "approve",
    candidateId: masonCand.id,
    version: afterVerify.revision,
  });
  assert.equal(approveRes.status, 200);
  const afterApprove = await getTracker();
  assert.equal(afterApprove.statuses["mason-james"], "back");
  assert.equal(afterApprove.statusMeta["mason-james"].verifiedBy, "editor");

  // Staff dismisses Devin Hyde intent
  const dismissRes = await callCandidates("POST", "staff-secret", {
    action: "dismiss",
    candidateId: devinCand.id,
  });
  assert.equal(dismissRes.status, 200);
  assert.equal((await listCandidates()).length, 0);

  const plan = makeReport({
    handle: "dubduphuskies", externalId: "x:2135200000000000006", playerId: "rashid-williams",
    rawPlayerName: "Rashid Williams", moveType: "portal_intent", certainty: "reported",
  });
  plan.postedAt = new Date().toISOString();
  await ingestReports([plan], { dryRun: false, autoPublishEnabled: false });
  const [pending] = await listCandidates();
  const before = await getTracker();
  const approval = { action: "approve", candidateId: pending.id, version: before.revision, updatedAt: pending.updatedAt };
  assert.equal((await callCandidates("POST", "staff-secret", { ...approval, updatedAt: "stale" })).status, 409);
  assert.equal((await callCandidates("POST", "staff-secret", approval)).status, 200);
  const published = await getTracker();
  assert.equal(published.sources["rashid-williams"], plan.url);
  assert.deepEqual(published.statuses, { ...before.statuses, "rashid-williams": "portal" });
  assert.equal(published.statusMeta["rashid-williams"].certainty, "reported");
  assert.equal(published.summary.counts.waiting, before.summary.counts.waiting - 1);
  assert.equal(published.summary.counts.portal, before.summary.counts.portal + 1);
  assert.equal((await listCandidates()).length, 0);
  const { publishSystemChange } = await import("../src/lib/store");
  const entry = await publishSystemChange("Test editor", "status", {
    playerId: "rashid-williams", status: "portal", source: "https://example.org/entry",
  });
  assert.deepEqual(entry.payload.portalPlans, {});
  const restored = await publishSystemChange("Owner", "restore", { before: entry.revision });
  assert.deepEqual(restored.payload.statusMeta, published.statusMeta);

  for (const action of ["undo", "verify"]) {
    const next = makeReport({ handle: "dubduphuskies", externalId: action === "undo" ? "x:10200" : "x:10201",
      playerId: "brian-bonner-jr", rawPlayerName: "Brian Bonner Jr.", moveType: "portal_intent",
      certainty: "reported", postedAt: new Date().toISOString() });
    assert.equal((await ingestReports([next], { dryRun: false, autoPublishEnabled: true })).autoPublished, 1);
    const [item] = await listCandidates();
    assert.equal(item.state, "auto_published");
    const live = await getTracker();
    assert.equal(live.sources["brian-bonner-jr"], next.url);
    assert.deepEqual(live.statuses, { ...restored.payload.statuses, "brian-bonner-jr": "portal" });
    assert.equal(live.statusMeta["brian-bonner-jr"].certainty, "reported");
    assert.equal((await callCandidates("POST", action === "undo" ? "owner-secret" : "staff-secret",
      { action, candidateId: item.id, version: live.revision })).status, 200);
    const reviewed = await getTracker();
    assert.equal(reviewed.sources["brian-bonner-jr"], action === "undo" ? undefined : next.url);
    assert.equal(reviewed.statuses["brian-bonner-jr"], action === "undo" ? "waiting" : "portal");
    assert.equal(reviewed.statusMeta["brian-bonner-jr"]?.verifiedBy, action === "undo" ? undefined : "editor");
    assert.deepEqual(await listCandidates(), []);
  }
});
