declare const __GA_MEASUREMENT_ID__: string | undefined;

declare global {
  interface Window {
    dataLayer?: unknown[];
    gtag?: (...args: unknown[]) => void;
  }
}

export const ALLOWED_ANALYTICS_HOSTS = new Set(["dawgportal.com", "www.dawgportal.com"]);
export const OPT_OUT_STORAGE_KEY = "uw-ga-opt-out";

const MEASUREMENT_ID_RE = /^G-[A-Z0-9]+$/i;
const SITE_TITLE = "UW Husky Football Portal Tracker";

export type AnalyticsMode = "dashboard" | "targets" | "field";
export type AnalyticsFieldView = "chart" | "projected" | "list";
export type AnalyticsDashboardSection = "portal" | "rooms" | "production" | "roster";

export type PlayerStatsOpenEvent = {
  playerId: string;
  playerName: string;
  positionGroup?: string;
  unit?: string;
  playerStatus?: string;
  sourceView: string;
};

export type ResolvedAnalyticsState = {
  enabled: boolean;
  measurementId: string | null;
  optedOut: boolean;
  optOutChange: boolean | null;
  debugMode: boolean;
};

export type AnalyticsController = {
  setEditorSuppressed: (suppressed: boolean) => void;
  trackPageView: (path: string, title: string) => boolean;
  trackPlayerStatsOpen: (params: PlayerStatsOpenEvent) => boolean;
  isSuppressed: () => boolean;
};

export function normalizeMeasurementId(raw: string | undefined | null): string | null {
  if (typeof raw !== "string") return null;
  const trimmed = raw.trim().toUpperCase();
  return MEASUREMENT_ID_RE.test(trimmed) ? trimmed : null;
}

export function isAllowedAnalyticsHost(hostname: string): boolean {
  return ALLOWED_ANALYTICS_HOSTS.has(hostname.trim().toLowerCase());
}

export function parseAnalyticsQuery(search: string): { optOutChange: boolean | null; debugMode: boolean } {
  const params = new URLSearchParams(search);
  const rawOptOut = params.get("ga_opt_out");
  const optOutChange = rawOptOut === "1" ? true : rawOptOut === "0" ? false : null;
  const debugMode = params.get("ga_debug") === "1";
  return { optOutChange, debugMode };
}

export function resolveAnalyticsState(input: {
  measurementId: string | undefined | null;
  hostname: string;
  search: string;
  storedOptOut: boolean;
}): ResolvedAnalyticsState {
  const measurementId = normalizeMeasurementId(input.measurementId);
  const { optOutChange, debugMode } = parseAnalyticsQuery(input.search);
  const optedOut = optOutChange !== null ? optOutChange : input.storedOptOut;
  const allowedHost = isAllowedAnalyticsHost(input.hostname);
  // Allow one-off DebugView verification on an opted-out browser unless ga_opt_out=1 is explicitly set.
  const enabled = Boolean(measurementId) && allowedHost && (!optedOut || (debugMode && optOutChange !== true));

  return {
    enabled,
    measurementId,
    optedOut,
    optOutChange,
    debugMode,
  };
}

export function virtualPageForState(
  mode: AnalyticsMode,
  fieldView: AnalyticsFieldView,
  section: AnalyticsDashboardSection | null,
  targetTab?: string | null,
): { path: string; title: string } {
  if (mode === "targets") {
    const trimmedTab = targetTab?.trim();
    const slug = trimmedTab
      ? trimmedTab
          .toLowerCase()
          .replace(/[^a-z0-9-]+/g, "-")
          .replace(/^-+|-+$/g, "")
      : "";
    if (slug) {
      return { path: `/targets/${slug}`, title: `Portal Targets (${trimmedTab!.toUpperCase()}) | ${SITE_TITLE}` };
    }
    return { path: "/targets", title: `Portal Targets | ${SITE_TITLE}` };
  }

  if (mode === "field") {
    switch (fieldView) {
      case "projected":
        return { path: "/projected", title: `2027 Projected Lineup | ${SITE_TITLE}` };
      case "list":
        return { path: "/list", title: `2026 Bowl List | ${SITE_TITLE}` };
      case "chart":
      default:
        return { path: "/chart", title: `2026 Depth Chart | ${SITE_TITLE}` };
    }
  }

  switch (section) {
    case "portal":
      return { path: "/portal", title: `Transfer Portal | ${SITE_TITLE}` };
    case "rooms":
      return { path: "/rooms", title: `Room Health | ${SITE_TITLE}` };
    case "production":
      return { path: "/production", title: `Returning Production | ${SITE_TITLE}` };
    case "roster":
      return { path: "/roster", title: `Full Roster | ${SITE_TITLE}` };
    default:
      return { path: "/", title: `Dashboard | ${SITE_TITLE}` };
  }
}

export function createAnalyticsController(options: {
  measurementId: string;
  send: (...args: unknown[]) => void;
  setDisableFlag: (measurementId: string, disabled: boolean) => void;
  getOrigin?: () => string;
  initialEditorSuppressed?: boolean;
  debugMode?: boolean;
}): AnalyticsController {
  let editorSuppressed = Boolean(options.initialEditorSuppressed);
  let lastPagePath: string | null = null;

  options.setDisableFlag(options.measurementId, editorSuppressed);

  return {
    setEditorSuppressed(suppressed: boolean) {
      editorSuppressed = suppressed;
      options.setDisableFlag(options.measurementId, suppressed);
    },
    trackPageView(path: string, title: string): boolean {
      if (editorSuppressed || path === lastPagePath) return false;
      lastPagePath = path;
      const origin = options.getOrigin?.() ?? "";
      const payload: Record<string, string | boolean> = {
        page_path: path,
        page_title: title,
        page_location: origin ? `${origin}${path}` : path,
      };
      if (options.debugMode) payload.debug_mode = true;
      options.send("event", "page_view", payload);
      return true;
    },
    trackPlayerStatsOpen(params: PlayerStatsOpenEvent): boolean {
      if (editorSuppressed) return false;
      const payload: Record<string, string | boolean> = {
        player_id: params.playerId,
        player_name: params.playerName,
        source_view: params.sourceView,
      };
      if (params.positionGroup) payload.position_group = params.positionGroup;
      if (params.unit) payload.unit = params.unit;
      if (params.playerStatus) payload.player_status = params.playerStatus;
      if (options.debugMode) payload.debug_mode = true;
      options.send("event", "player_stats_open", payload);
      return true;
    },
    isSuppressed() {
      return editorSuppressed;
    },
  };
}

let activeController: AnalyticsController | null = null;
let activeMeasurementId: string | null = null;
let pendingEditorSuppressed = false;

function setWindowDisableFlag(measurementId: string, disabled: boolean): void {
  if (typeof window === "undefined") return;
  const key = `ga-disable-${measurementId}`;
  (window as unknown as Record<string, unknown>)[key] = disabled;
}

function readStoredOptOut(): boolean {
  try {
    return window.localStorage.getItem(OPT_OUT_STORAGE_KEY) === "1";
  } catch {
    return false;
  }
}

function persistOptOut(optOutChange: boolean | null): void {
  if (optOutChange === null) return;
  try {
    if (optOutChange) {
      window.localStorage.setItem(OPT_OUT_STORAGE_KEY, "1");
    } else {
      window.localStorage.removeItem(OPT_OUT_STORAGE_KEY);
    }
  } catch {
    /* Storage is optional. */
  }
}

export function initAnalytics(): boolean {
  if (typeof window === "undefined" || typeof document === "undefined") return false;

  const configuredId = typeof __GA_MEASUREMENT_ID__ === "string" ? __GA_MEASUREMENT_ID__ : "";
  const state = resolveAnalyticsState({
    measurementId: configuredId,
    hostname: window.location.hostname,
    search: window.location.search,
    storedOptOut: readStoredOptOut(),
  });

  persistOptOut(state.optOutChange);

  if (!state.enabled || !state.measurementId) {
    if (state.measurementId && state.optedOut) {
      setWindowDisableFlag(state.measurementId, true);
    }
    return false;
  }

  const measurementId = state.measurementId;

  if (activeController && activeMeasurementId === measurementId) {
    activeController.setEditorSuppressed(pendingEditorSuppressed);
    return true;
  }

  const dataLayer = (window.dataLayer = window.dataLayer || []);
  function gtag() {
    // eslint-disable-next-line prefer-rest-params
    dataLayer.push(arguments);
  }
  window.gtag = gtag as (...args: unknown[]) => void;

  const config: Record<string, unknown> = {
    send_page_view: false,
    allow_google_signals: false,
    allow_ad_personalization_signals: false,
  };
  if (state.debugMode) config.debug_mode = true;

  window.gtag("set", config);
  window.gtag("js", new Date());
  window.gtag("config", measurementId, config);

  activeMeasurementId = measurementId;
  activeController = createAnalyticsController({
    measurementId,
    send: (...args: unknown[]) => window.gtag?.(...args),
    setDisableFlag: setWindowDisableFlag,
    getOrigin: () => window.location.origin,
    initialEditorSuppressed: pendingEditorSuppressed,
    debugMode: state.debugMode,
  });

  if (!document.querySelector(`script[data-ga-id="${measurementId}"]`)) {
    const script = document.createElement("script");
    script.async = true;
    script.src = `https://www.googletagmanager.com/gtag/js?id=${encodeURIComponent(measurementId)}`;
    script.setAttribute("data-ga-id", measurementId);
    document.head.appendChild(script);
  }

  return true;
}

export function setEditorSuppressed(suppressed: boolean): void {
  pendingEditorSuppressed = suppressed;
  activeController?.setEditorSuppressed(suppressed);
}

export function trackPageView(path: string, title: string): void {
  activeController?.trackPageView(path, title);
}

export function trackPlayerStatsOpen(params: PlayerStatsOpenEvent): void {
  activeController?.trackPlayerStatsOpen(params);
}
