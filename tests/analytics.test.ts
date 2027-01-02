import assert from "node:assert/strict";
import test from "node:test";
import {
  createAnalyticsController,
  isAllowedAnalyticsHost,
  normalizeMeasurementId,
  parseAnalyticsQuery,
  resolveAnalyticsState,
  virtualPageForState,
} from "../src/lib/analytics";

test("normalizeMeasurementId accepts valid GA4 IDs and rejects invalid values", () => {
  assert.equal(normalizeMeasurementId("G-ABC12345"), "G-ABC12345");
  assert.equal(normalizeMeasurementId("  g-abc123  "), "G-ABC123");
  assert.equal(normalizeMeasurementId(""), null);
  assert.equal(normalizeMeasurementId("   "), null);
  assert.equal(normalizeMeasurementId(null), null);
  assert.equal(normalizeMeasurementId(undefined), null);
  assert.equal(normalizeMeasurementId("UA-12345-1"), null);
  assert.equal(normalizeMeasurementId("GTM-ABC123"), null);
  assert.equal(normalizeMeasurementId("G-"), null);
});

test("isAllowedAnalyticsHost permits only dawgportal.com production hosts", () => {
  assert.equal(isAllowedAnalyticsHost("dawgportal.com"), true);
  assert.equal(isAllowedAnalyticsHost("www.dawgportal.com"), true);
  assert.equal(isAllowedAnalyticsHost("DAWGPORTAL.COM"), true);
  assert.equal(isAllowedAnalyticsHost("localhost"), false);
  assert.equal(isAllowedAnalyticsHost("127.0.0.1"), false);
  assert.equal(isAllowedAnalyticsHost("uw-portal-tracker.dkirk15.workers.dev"), false);
  assert.equal(isAllowedAnalyticsHost("evil-dawgportal.com"), false);
  assert.equal(isAllowedAnalyticsHost("dawgportal.com.evil.com"), false);
});

test("parseAnalyticsQuery reads opt-out and debug flags", () => {
  assert.deepEqual(parseAnalyticsQuery(""), { optOutChange: null, debugMode: false });
  assert.deepEqual(parseAnalyticsQuery("?ga_opt_out=1"), { optOutChange: true, debugMode: false });
  assert.deepEqual(parseAnalyticsQuery("?ga_opt_out=0"), { optOutChange: false, debugMode: false });
  assert.deepEqual(parseAnalyticsQuery("?ga_debug=1"), { optOutChange: null, debugMode: true });
  assert.deepEqual(parseAnalyticsQuery("?ga_opt_out=invalid&ga_debug=true"), {
    optOutChange: null,
    debugMode: false,
  });
});

test("resolveAnalyticsState enforces host, ID, opt-out, and debug rules", () => {
  assert.deepEqual(
    resolveAnalyticsState({
      measurementId: "G-TEST12345",
      hostname: "dawgportal.com",
      search: "",
      storedOptOut: false,
    }),
    {
      enabled: true,
      measurementId: "G-TEST12345",
      optedOut: false,
      optOutChange: null,
      debugMode: false,
    },
  );

  assert.equal(
    resolveAnalyticsState({
      measurementId: "G-TEST12345",
      hostname: "localhost",
      search: "",
      storedOptOut: false,
    }).enabled,
    false,
  );
  assert.equal(
    resolveAnalyticsState({
      measurementId: "G-TEST12345",
      hostname: "uw-portal-tracker.dkirk15.workers.dev",
      search: "",
      storedOptOut: false,
    }).enabled,
    false,
  );
  assert.equal(
    resolveAnalyticsState({
      measurementId: "",
      hostname: "dawgportal.com",
      search: "",
      storedOptOut: false,
    }).enabled,
    false,
  );
  assert.equal(
    resolveAnalyticsState({
      measurementId: "UA-12345-1",
      hostname: "dawgportal.com",
      search: "",
      storedOptOut: false,
    }).enabled,
    false,
  );

  assert.deepEqual(
    resolveAnalyticsState({
      measurementId: "G-TEST12345",
      hostname: "dawgportal.com",
      search: "?ga_opt_out=1",
      storedOptOut: false,
    }),
    {
      enabled: false,
      measurementId: "G-TEST12345",
      optedOut: true,
      optOutChange: true,
      debugMode: false,
    },
  );

  assert.deepEqual(
    resolveAnalyticsState({
      measurementId: "G-TEST12345",
      hostname: "dawgportal.com",
      search: "?ga_opt_out=0",
      storedOptOut: true,
    }),
    {
      enabled: true,
      measurementId: "G-TEST12345",
      optedOut: false,
      optOutChange: false,
      debugMode: false,
    },
  );

  assert.equal(
    resolveAnalyticsState({
      measurementId: "G-TEST12345",
      hostname: "dawgportal.com",
      search: "",
      storedOptOut: true,
    }).enabled,
    false,
  );

  assert.deepEqual(
    resolveAnalyticsState({
      measurementId: "G-TEST12345",
      hostname: "dawgportal.com",
      search: "?ga_debug=1",
      storedOptOut: true,
    }),
    {
      enabled: true,
      measurementId: "G-TEST12345",
      optedOut: true,
      optOutChange: null,
      debugMode: true,
    },
  );

  assert.equal(
    resolveAnalyticsState({
      measurementId: "G-TEST12345",
      hostname: "dawgportal.com",
      search: "?ga_debug=1&ga_opt_out=1",
      storedOptOut: false,
    }).enabled,
    false,
  );
});

test("virtualPageForState maps all 8 tracker views to clean paths and titles", () => {
  assert.deepEqual(virtualPageForState("dashboard", "chart", null), {
    path: "/",
    title: "Dashboard | UW Husky Football Portal Tracker",
  });
  assert.deepEqual(virtualPageForState("dashboard", "chart", "portal"), {
    path: "/portal",
    title: "Transfer Portal | UW Husky Football Portal Tracker",
  });
  assert.deepEqual(virtualPageForState("dashboard", "chart", "rooms"), {
    path: "/rooms",
    title: "Room Health | UW Husky Football Portal Tracker",
  });
  assert.deepEqual(virtualPageForState("dashboard", "chart", "production"), {
    path: "/production",
    title: "Returning Production | UW Husky Football Portal Tracker",
  });
  assert.deepEqual(virtualPageForState("dashboard", "chart", "roster"), {
    path: "/roster",
    title: "Full Roster | UW Husky Football Portal Tracker",
  });
  assert.deepEqual(virtualPageForState("field", "chart", null), {
    path: "/chart",
    title: "2026 Depth Chart | UW Husky Football Portal Tracker",
  });
  assert.deepEqual(virtualPageForState("field", "projected", null), {
    path: "/projected",
    title: "2027 Projected Lineup | UW Husky Football Portal Tracker",
  });
  assert.deepEqual(virtualPageForState("field", "list", null), {
    path: "/list",
    title: "2026 Bowl List | UW Husky Football Portal Tracker",
  });
  assert.deepEqual(virtualPageForState("targets", "chart", null), {
    path: "/targets",
    title: "Portal Targets | UW Husky Football Portal Tracker",
  });
  assert.deepEqual(virtualPageForState("targets", "chart", null, "WR"), {
    path: "/targets/wr",
    title: "Portal Targets (WR) | UW Husky Football Portal Tracker",
  });
});

test("analytics controller dedupes consecutive views, suppresses editors, and shapes player events", () => {
  const sent: unknown[][] = [];
  const disableFlags: Array<[string, boolean]> = [];

  const controller = createAnalyticsController({
    measurementId: "G-TEST12345",
    send: (...args) => sent.push(args),
    setDisableFlag: (id, disabled) => disableFlags.push([id, disabled]),
    getOrigin: () => "https://dawgportal.com",
  });

  assert.deepEqual(disableFlags, [["G-TEST12345", false]]);

  assert.equal(controller.trackPageView("/chart", "Chart"), true);
  assert.equal(controller.trackPageView("/chart", "Chart"), false);
  assert.equal(controller.trackPageView("/projected", "Projected"), true);
  assert.equal(controller.trackPageView("/chart", "Chart"), true);

  assert.equal(sent.length, 3);
  assert.deepEqual(sent[0], [
    "event",
    "page_view",
    {
      page_path: "/chart",
      page_title: "Chart",
      page_location: "https://dawgportal.com/chart",
    },
  ]);

  controller.setEditorSuppressed(true);
  assert.equal(controller.isSuppressed(), true);
  assert.deepEqual(disableFlags.at(-1), ["G-TEST12345", true]);
  assert.equal(controller.trackPageView("/roster", "Roster"), false);
  assert.equal(
    controller.trackPlayerStatsOpen({
      playerId: "demond-williams-jr",
      playerName: "Demond Williams Jr.",
      positionGroup: "QB",
      unit: "offense",
      playerStatus: "back",
      sourceView: "chart",
    }),
    false,
  );
  assert.equal(sent.length, 3);

  controller.setEditorSuppressed(false);
  assert.equal(controller.isSuppressed(), false);
  assert.deepEqual(disableFlags.at(-1), ["G-TEST12345", false]);

  assert.equal(
    controller.trackPlayerStatsOpen({
      playerId: "demond-williams-jr",
      playerName: "Demond Williams Jr.",
      positionGroup: "QB",
      unit: "offense",
      playerStatus: "back",
      sourceView: "chart",
    }),
    true,
  );
  assert.deepEqual(sent.at(-1), [
    "event",
    "player_stats_open",
    {
      player_id: "demond-williams-jr",
      player_name: "Demond Williams Jr.",
      source_view: "chart",
      position_group: "QB",
      unit: "offense",
      player_status: "back",
    },
  ]);

  assert.equal(
    controller.trackPlayerStatsOpen({
      playerId: "custom-player",
      playerName: "Custom Player",
      sourceView: "roster",
    }),
    true,
  );
  assert.deepEqual(sent.at(-1), [
    "event",
    "player_stats_open",
    {
      player_id: "custom-player",
      player_name: "Custom Player",
      source_view: "roster",
    },
  ]);
});

test("analytics controller includes debug_mode only when enabled", () => {
  const debugSent: unknown[][] = [];
  const debugController = createAnalyticsController({
    measurementId: "G-TEST12345",
    send: (...args) => debugSent.push(args),
    setDisableFlag: () => {},
    getOrigin: () => "https://dawgportal.com",
    debugMode: true,
  });

  assert.equal(debugController.trackPageView("/targets", "Targets"), true);
  assert.equal(
    debugController.trackPlayerStatsOpen({
      playerId: "kodi-greene",
      playerName: "Kodi Greene",
      sourceView: "chart",
    }),
    true,
  );
  assert.equal((debugSent[0][2] as Record<string, unknown>).debug_mode, true);
  assert.equal((debugSent[1][2] as Record<string, unknown>).debug_mode, true);

  const normalSent: unknown[][] = [];
  const normalController = createAnalyticsController({
    measurementId: "G-TEST12345",
    send: (...args) => normalSent.push(args),
    setDisableFlag: () => {},
    getOrigin: () => "https://dawgportal.com",
    debugMode: false,
  });

  assert.equal(normalController.trackPageView("/targets", "Targets"), true);
  assert.equal(
    normalController.trackPlayerStatsOpen({
      playerId: "kodi-greene",
      playerName: "Kodi Greene",
      sourceView: "chart",
    }),
    true,
  );
  assert.equal("debug_mode" in (normalSent[0][2] as Record<string, unknown>), false);
  assert.equal("debug_mode" in (normalSent[1][2] as Record<string, unknown>), false);
});
