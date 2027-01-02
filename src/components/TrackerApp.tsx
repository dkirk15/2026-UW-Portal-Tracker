"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import {
  initAnalytics,
  setEditorSuppressed,
  trackPageView,
  trackPlayerStatsOpen,
  virtualPageForState,
} from "@/lib/analytics";
import { DepthChartBoard } from "@/components/DepthChartBoard";
import { PlayerStatsDrawer } from "@/components/PlayerStatsDrawer";
import { PortalTargetsBoard } from "@/components/PortalTargetsBoard";
import { ProjectedFieldBoard } from "@/components/ProjectedFieldBoard";
import { StatusIcon } from "@/components/StatusIcon";
import { StatusPicker } from "@/components/StatusPicker";
import { WarRoomDashboard, type DashboardTab } from "@/components/WarRoomDashboard";
import { buildRoomHealth, type PositionCode } from "@/lib/roomHealth";
import { APPEARANCES, appearancesFor, depthRows, PLAYERS, PLAYER_BY_ID } from "@/lib/roster";
import { pffDetailLabel, snapLabel } from "@/lib/snaps";
import { returningProduction, shortStatLine } from "@/lib/stats";
import { STATUS_META } from "@/lib/statusMeta";
import { roleLabel, summarize } from "@/lib/summary";
import {
  STATUSES,
  type Status,
  type StatusFilter,
  type StatusMap,
  type Unit,
  UNITS,
  isDepartureStatus,
  isStarterRole,
} from "@/lib/types";
import { EditorControls, type Session, type Save } from "./EditorControls";
import { SQUAD_BY_ID } from "@/lib/squad";
import type { Arrival } from "@/lib/portal";
import type { Certainty, EvidenceMeta } from "@/lib/sources";
import type { TargetsPayload } from "@/lib/targets";

type TrackerPayload = {
  revision: number;
  arrivals: Arrival[];
  sources: Record<string, string>;
  statusMeta?: Record<string, EvidenceMeta>;
  portalPlans?: Record<string, string>;
  arrivalMeta?: Record<number, EvidenceMeta>;
  updatedAt: string;
  statuses: StatusMap;
  summary: ReturnType<typeof summarize>;
};

type Mode = "dashboard" | "targets" | "field";
type FieldView = "chart" | "projected" | "list";

const THEME_STORAGE_KEY = "uw-theme-v2";

const SECTION_HASHES: Record<string, string> = {
  portal: "section-portal",
  rooms: "section-rooms",
  production: "section-production",
  roster: "section-roster",
};

const UNIT_LABEL: Record<Unit, string> = {
  offense: "Offense",
  defense: "Defense",
  specialists: "Specialists",
};

function formatUpdated(iso: string | null): string {
  if (!iso) return "Loading...";
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return "Unknown";
  return `${new Intl.DateTimeFormat("en-US", {
    timeZone: "America/Los_Angeles",
    month: "short",
    day: "numeric",
    year: "numeric",
    hour: "numeric",
    minute: "2-digit",
  }).format(date)} PT`;
}

function positionCode(group: string): string {
  if (group === "DCB") return "+ DCB";
  if (group === "WR1" || group === "WR2" || group === "WR3") return "WR";
  if (group === "EDGE1" || group === "EDGE2") return "EDGE";
  if (group === "DT1" || group === "DT2") return "DT";
  if (group === "LB1" || group === "LB2") return "LB";
  if (group === "CB1" || group === "CB2") return "CB";
  if (group === "S1" || group === "S2") return "S";
  return group;
}

function bioLine(playerId: string): string {
  const player = PLAYER_BY_ID.get(playerId);
  if (!player) return "";
  return [
    player.classYear,
    player.height,
    player.weight ? String(player.weight) : "",
    player.hometown,
    player.note ?? "",
  ]
    .filter(Boolean)
    .join(" · ");
}

function displayName(playerId: string, fallback: string): string {
  return playerId === "dcb" ? "Derek Colman-Brusa (+ DCB)" : fallback;
}

function appearanceMatches(
  appearance: (typeof APPEARANCES)[number],
  statuses: StatusMap,
  statusFilter: StatusFilter,
  needle: string,
): boolean {
  const player = PLAYER_BY_ID.get(appearance.playerId);
  if (!player) return false;
  const status = statuses[player.id] ?? "waiting";
  if (statusFilter === "gone") {
    if (!isDepartureStatus(status)) return false;
  } else if (statusFilter !== "all" && status !== statusFilter) {
    return false;
  }
  if (!needle) return true;
  const haystack = [
    player.name,
    appearance.number,
    appearance.group,
    appearance.groupLabel,
    player.hometown,
    player.classYear,
    player.note ?? "",
    player.id === "dcb" ? "DCB Derek Colman-Brusa" : "",
    UNIT_LABEL[appearance.unit],
  ]
    .join(" ")
    .toLowerCase();
  return haystack.includes(needle);
}

export function TrackerApp() {
  const [tracker, setTracker] = useState<TrackerPayload | null>(null);
  const statuses = tracker?.statuses;
  const updatedAt = tracker?.updatedAt ?? null;
  const [session, setSession] = useState<Session | null>(null);
  const busy = useRef(false);
  const [pending, setPending] = useState<Status | null>(null);
  const [source, setSource] = useState("");
  const [sourceLabel, setSourceLabel] = useState("");
  const [certainty, setCertainty] = useState<Certainty>("confirmed");
  const [loadError, setLoadError] = useState<string | null>(null);
  const [saveError, setSaveError] = useState<string | null>(null);
  const [savingId, setSavingId] = useState<string | null>(null);
  const [statusFilter, setStatusFilter] = useState<StatusFilter>("all");
  // Broadcast Dark ("Stadium Night") is default on first load.
  const [night, setNight] = useState(true);
  const [unitFilter, setUnitFilter] = useState<Unit | "all">("all");
  const [startersOnly, setStartersOnly] = useState(false);
  const [query, setQuery] = useState("");
  const [pickerId, setPickerId] = useState<string | null>(null);
  const [statsTarget, setStatsTarget] = useState<{ playerId: string; unit?: Unit; group?: string } | null>(null);
  const [mode, setMode] = useState<Mode>("dashboard");
  const [fieldView, setFieldView] = useState<FieldView>("chart");
  const [pendingSection, setPendingSection] = useState<string | null>(null);
  const [dashboardSection, setDashboardSection] = useState<DashboardTab | null>(null);
  const [targets, setTargets] = useState<TargetsPayload | null>(null);
  const [targetsLoading, setTargetsLoading] = useState(true);
  const [targetsError, setTargetsError] = useState<string | null>(null);
  const [targetTab, setTargetTab] = useState<string | null>(null);
  const [rosterJumpPos, setRosterJumpPos] = useState<PositionCode | null>(null);
  const [filtersOpen, setFiltersOpen] = useState(false);
  const [editorOpen, setEditorOpen] = useState(false);
  const [confirmReset, setConfirmReset] = useState(false);
  const [resetting, setResetting] = useState(false);
  const [projWaiting, setProjWaiting] = useState(false);
  const [projPicks, setProjPicks] = useState<Record<string, string>>({});
  const [scrolled, setScrolled] = useState(false);
  const [hashSynced, setHashSynced] = useState(false);

  useEffect(() => {
    try {
      localStorage.removeItem("uw-theme");
      const saved = localStorage.getItem(THEME_STORAGE_KEY);
      if (saved === "day") setNight(false);
      else if (saved === "night") setNight(true);
    } catch {
      /* Storage is optional. */
    }
  }, []);

  useEffect(() => {
    const onScroll = () => setScrolled(window.scrollY > 8);
    onScroll();
    window.addEventListener("scroll", onScroll, { passive: true });
    return () => window.removeEventListener("scroll", onScroll);
  }, []);

  function toggleNight() {
    const next = !night;
    setNight(next);
    try {
      localStorage.setItem(THEME_STORAGE_KEY, next ? "night" : "day");
    } catch {
      /* Session only. */
    }
  }

  useEffect(() => {
    function syncHash() {
      const hash = window.location.hash.slice(1);
      setStatsTarget(null);
      if (hash === "chart" || hash === "projected" || hash === "list") {
        setMode("field");
        setFieldView(hash);
        setPendingSection(null);
        window.scrollTo(0, 0);
      } else if (hash === "targets" || hash.startsWith("targets-")) {
        setMode("targets");
        setTargetTab(hash.startsWith("targets-") ? hash.slice("targets-".length).toUpperCase() : null);
        setPendingSection(null);
        window.scrollTo(0, 0);
      } else if (Object.hasOwn(SECTION_HASHES, hash)) {
        setMode("dashboard");
        setDashboardSection(hash as DashboardTab);
        setPendingSection(SECTION_HASHES[hash]);
      } else {
        setMode("dashboard");
        setDashboardSection(null);
        setPendingSection(null);
        if (hash === "dashboard" || hash === "overview" || hash === "") {
          window.scrollTo(0, 0);
        }
      }
      setHashSynced(true);
    }
    syncHash();
    window.addEventListener("hashchange", syncHash);
    return () => window.removeEventListener("hashchange", syncHash);
  }, []);

  useEffect(() => {
    initAnalytics();
  }, []);

  useEffect(() => {
    setEditorSuppressed(Boolean(session));
  }, [session]);

  useEffect(() => {
    if (!hashSynced) return;
    const { path, title } = virtualPageForState(mode, fieldView, dashboardSection, targetTab);
    trackPageView(path, title);
  }, [hashSynced, mode, fieldView, dashboardSection, targetTab]);

  useEffect(() => {
    if (!pendingSection || mode !== "dashboard" || !tracker) return;
    const targetId = pendingSection;
    setPendingSection(null);
    const frame = requestAnimationFrame(() => {
      document.getElementById(targetId)?.scrollIntoView({ behavior: "smooth", block: "start" });
    });
    return () => cancelAnimationFrame(frame);
  }, [pendingSection, mode, tracker]);

  useEffect(() => {
    function onKey(event: KeyboardEvent) {
      if (event.key !== "Escape") return;
      setPickerId(null);
      setStatsTarget(null);
      setConfirmReset(false);
      setEditorOpen(false);
    }
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, []);

  useEffect(() => {
    let cancelled = false;
    fetch("/api/tracker")
      .then(async (response) => {
        if (!response.ok) throw new Error("Could not load saved statuses");
        return (await response.json()) as TrackerPayload;
      })
      .then((payload) => {
        if (cancelled) return;
        setTracker(payload);
      })
      .catch((error: unknown) => {
        if (cancelled) return;
        setLoadError(error instanceof Error ? error.message : "Could not load the tracker");
      });
    fetch("/api/targets")
      .then(async (response) => {
        if (!response.ok) throw new Error("Could not load portal targets");
        return (await response.json()) as TargetsPayload;
      })
      .then((payload) => {
        if (cancelled) return;
        setTargets(payload);
        setTargetsLoading(false);
      })
      .catch((error: unknown) => {
        if (cancelled) return;
        setTargetsError(error instanceof Error ? error.message : "Could not load portal targets");
        setTargetsLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, []);

  useEffect(() => {
    if (session || !tracker) return;
    const controller = new AbortController();
    async function refresh() {
      if (document.hidden) return;
      try {
        const [trackerRes, targetsRes] = await Promise.all([
          fetch("/api/tracker", { signal: controller.signal, cache: "no-store" }),
          fetch("/api/targets", { signal: controller.signal, cache: "no-store" }),
        ]);
        if (trackerRes.ok) {
          const next: TrackerPayload = await trackerRes.json();
          if (!controller.signal.aborted) setTracker((prev) => (!prev || next.revision > prev.revision ? next : prev));
        }
        if (targetsRes.ok) {
          const nextTargets: TargetsPayload = await targetsRes.json();
          if (!controller.signal.aborted) setTargets(nextTargets);
        }
      } catch {
        // Keep the last good snapshot available while disconnected.
      }
    }
    const timer = window.setInterval(refresh, 60000);
    window.addEventListener("focus", refresh);
    return () => {
      controller.abort();
      window.clearInterval(timer);
      window.removeEventListener("focus", refresh);
    };
  }, [session, tracker]);

  const summary = useMemo(() => (statuses ? summarize(statuses) : null), [statuses]);
  const production = useMemo(() => (statuses ? returningProduction(statuses) : null), [statuses]);
  const rooms = useMemo(() => (statuses && tracker ? buildRoomHealth(statuses, tracker.arrivals) : []), [statuses, tracker]);

  const matchIds = useMemo(() => {
    const ids = new Set<string>();
    if (!statuses) return ids;
    const needle = query.trim().toLowerCase();
    for (const appearance of APPEARANCES) {
      if (appearanceMatches(appearance, statuses, statusFilter, needle)) ids.add(appearance.id);
    }
    return ids;
  }, [query, statusFilter, statuses]);

  const visibleAppearances = useMemo(() => {
    if (!statuses) return [];
    return depthRows(
      APPEARANCES.filter((appearance) => {
        if (unitFilter !== "all" && appearance.unit !== unitFilter) return false;
        if (fieldView === "list" && startersOnly && !isStarterRole(appearance.role)) return false;
        return matchIds.has(appearance.id);
      }),
    );
  }, [matchIds, fieldView, startersOnly, statuses, unitFilter]);

  const matchingPlayers = new Set(visibleAppearances.map((item) => item.playerId)).size;

  const save: Save = async (action, data) => {
    if (!session || !tracker || busy.current) throw new Error("Wait for the current edit to finish.");
    busy.current = true;
    setSaveError(null);
    try {
      const response = await fetch("/api/" + action, {
        method: "POST",
        headers: { "Content-Type": "application/json", Authorization: "Bearer " + session.key },
        body: JSON.stringify({ ...data, version: tracker.revision }),
      });
      const result = await response.json();
      if (!response.ok) throw new Error(result.error || "Could not publish this change.");
      setTracker(result);
    } finally {
      busy.current = false;
    }
  };

  function navigateMode(nextMode: Mode, nextFieldView?: FieldView, nextTargetTab?: string) {
    setMode(nextMode);
    if (nextMode === "dashboard") setDashboardSection(null);
    if (nextFieldView) setFieldView(nextFieldView);
    if (nextMode === "targets") setTargetTab(nextTargetTab ?? null);
    const hash =
      nextMode === "dashboard"
        ? "#dashboard"
        : nextMode === "targets"
          ? nextTargetTab
            ? `#targets-${nextTargetTab.toLowerCase()}`
            : "#targets"
          : `#${nextFieldView ?? fieldView}`;
    if (window.location.hash !== hash) {
      window.history.replaceState(null, "", hash);
    }
    window.scrollTo({ top: 0, behavior: "auto" });
  }

  function openStats(playerId: string, context?: { unit: Unit; group: string }) {
    setStatsTarget({ playerId, unit: context?.unit, group: context?.group });
    const player = PLAYER_BY_ID.get(playerId);
    if (player) {
      const primaryAppearance = appearancesFor(playerId)[0];
      const squadPlayer = SQUAD_BY_ID.get(playerId);
      trackPlayerStatsOpen({
        playerId,
        playerName: player.name,
        positionGroup: context?.group ?? primaryAppearance?.group ?? squadPlayer?.position,
        unit: context?.unit ?? primaryAppearance?.unit,
        playerStatus: statuses?.[playerId] ?? player.initialStatus,
        sourceView: mode === "field" ? fieldView : mode === "targets" ? "targets" : (dashboardSection ?? "dashboard"),
      });
    }
  }

  function choosePlayer(id: string) {
    if (!session || session.role === "targets") {
      if (PLAYER_BY_ID.has(id)) openStats(id);
      else {
        setMode("dashboard");
        setPendingSection("section-roster");
      }
      return;
    }
    setStatsTarget(null);
    setPending(null);
    setSaveError(null);
    setSource("");
    setSourceLabel("");
    setCertainty(tracker?.statusMeta?.[id]?.certainty ?? "confirmed");
    setPickerId(id);
  }

  async function updateStatus(playerId: string) {
    setSavingId(playerId);
    try {
      await save("status", {
        playerId,
        status: pending,
        source,
        sourceLabel: sourceLabel.trim() || undefined,
        certainty,
      });
      setPickerId(null);
    } catch (error) {
      setSaveError((error as Error).message);
    } finally {
      setSavingId(null);
    }
  }

  async function resetSnapshot() {
    setResetting(true);
    try {
      await save("reset", {});
      setConfirmReset(false);
      setEditorOpen(false);
    } catch (error) {
      setSaveError((error as Error).message);
    } finally {
      setResetting(false);
    }
  }

  function handleProjPickChange(group: string, candidateId: string) {
    setProjPicks((prev) => {
      const next = { ...prev };
      if (candidateId) {
        for (const slot in next) {
          if (next[slot] === candidateId) delete next[slot];
        }
        next[group] = candidateId;
      } else {
        delete next[group];
      }
      return next;
    });
  }

  function clearFilters() {
    setQuery("");
    setUnitFilter("all");
    setStatusFilter("all");
    setStartersOnly(false);
  }

  const pickerPlayer = pickerId ? SQUAD_BY_ID.get(pickerId) : null;
  const statsPlayer = statsTarget ? PLAYER_BY_ID.get(statsTarget.playerId) : null;
  const reported = new Set(
    Object.keys(tracker?.statusMeta ?? {}).filter((id) => tracker?.statusMeta?.[id]?.certainty === "reported"),
  );
  const bowl = mode === "field" && (fieldView === "chart" || fieldView === "list");
  const filtered = Boolean(query.trim() || statusFilter !== "all" || (fieldView === "list" && startersOnly));
  const includesReports =
    Array.from(reported).length > 0 ||
    Object.values(tracker?.arrivalMeta ?? {}).some((meta) => meta.certainty === "reported");
  const updatedLabel = tracker
    ? tracker.revision === 0
      ? "Baseline Dec 18, 2026 bowl chart snapshot"
      : `Updated ${formatUpdated(updatedAt)}`
    : "Loading tracker...";

  return (
    <div className="page" data-theme={night ? "night" : "day"}>
      <header className={`masthead${scrolled ? " is-scrolled" : ""}`}>
        <div className="masthead-inner">
          <a
            href="#dashboard"
            className="masthead-brand"
            onClick={(e) => {
              e.preventDefault();
              navigateMode("dashboard");
            }}
          >
            Husky Portal Tracker
          </a>

          <div className="segmented masthead-switch" role="tablist" aria-label="Workspace view">
            <button
              type="button"
              role="tab"
              aria-selected={mode === "dashboard"}
              onClick={() => navigateMode("dashboard")}
            >
              Dashboard
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={mode === "targets"}
              onClick={() => navigateMode("targets")}
            >
              Targets
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={mode === "field"}
              onClick={() => navigateMode("field")}
            >
              Depth chart
            </button>
          </div>

          <div className="masthead-actions">
            <button
              type="button"
              className="masthead-btn"
              aria-pressed={night}
              onClick={toggleNight}
              aria-label={night ? "Switch to daylight theme" : "Switch to stadium night theme"}
            >
              {night ? "Day" : "Night"}
            </button>
            <button
              type="button"
              className={`masthead-btn${session ? " is-signed-in" : ""}`}
              onClick={() => setEditorOpen(true)}
            >
              {session ? session.name : "Editor"}
            </button>
          </div>
        </div>
      </header>

      {session && (
        <div className="editor-banner" role="status">
          <div className="editor-banner-inner">
            <span>
              {session.role === "targets"
                ? `Targets sync mode active as ${session.name}. Open Editor tools to sync the Google Sheet.`
                : `Editor mode active as ${session.name}. Select any player status or transfer to edit.`}
            </span>
            <button type="button" onClick={() => setEditorOpen(true)}>
              {session.role === "targets" ? "Open targets sync" : "Open queue & history"}
            </button>
          </div>
        </div>
      )}

      <main className="shell">
        {loadError && <p className="banner error">{loadError}</p>}
        {saveError && <p className="banner error">{saveError}</p>}

        {!statuses || !tracker || !summary || !production ? (
          loadError ? (
            <button type="button" className="chip" onClick={() => window.location.reload()}>
              Retry
            </button>
          ) : (
            <p className="banner">Loading tracker data...</p>
          )
        ) : mode === "dashboard" ? (
          <WarRoomDashboard
            statuses={statuses}
            sources={tracker.sources}
            statusMeta={tracker.statusMeta}
            arrivalMeta={tracker.arrivalMeta}
            portalPlans={tracker.portalPlans}
            arrivals={tracker.arrivals}
            targets={targets}
            summary={summary}
            production={production}
            reported={reported}
            updatedLabel={updatedLabel}
            includesReports={includesReports}
            session={session}
            save={session && session.role !== "targets" ? save : undefined}
            activeSection={dashboardSection}
            initialRosterPosition={rosterJumpPos}
            onSectionSelect={(tab) => setDashboardSection(tab)}
            onStats={(id) => openStats(id)}
            onEdit={choosePlayer}
            onOpenField={() => navigateMode("field", "chart")}
            onOpenTargets={(pos) => navigateMode("targets", undefined, pos)}
            onOpenWaitingList={() => {
              clearFilters();
              setStatusFilter("waiting");
              navigateMode("field", "list");
            }}
            onOpenProjectedUnit={(unit) => {
              setUnitFilter(unit);
              navigateMode("field", "projected");
            }}
          />
        ) : mode === "targets" ? (
          <PortalTargetsBoard
            data={targets}
            loading={targetsLoading}
            error={targetsError}
            arrivals={tracker.arrivals}
            rooms={rooms}
            initialTab={targetTab}
            onSelectTab={(tab) => {
              setTargetTab(tab);
              const hash = `#targets-${tab.toLowerCase()}`;
              if (window.location.hash !== hash) window.history.replaceState(null, "", hash);
            }}
            onOpenRoomRoster={(pos) => {
              setRosterJumpPos(pos);
              setMode("dashboard");
              setDashboardSection("roster");
              setPendingSection("section-roster");
              if (window.location.hash !== "#roster") {
                window.history.replaceState(null, "", "#roster");
              }
            }}
          />
        ) : (
          <div className="field-workspace">
            <div className="field-toolbar">
              <h1>{fieldView === "projected" ? "2027 projected lineup" : fieldView === "list" ? "2026 bowl list" : "2026 Depth Chart"}</h1>
              <div className="field-controls">
                <div className="segmented" role="tablist" aria-label="Depth chart view">
                  <button
                    type="button"
                    role="tab"
                    aria-selected={fieldView === "chart"}
                    onClick={() => navigateMode("field", "chart")}
                  >
                    2026 field
                  </button>
                  <button
                    type="button"
                    role="tab"
                    aria-selected={fieldView === "projected"}
                    onClick={() => navigateMode("field", "projected")}
                  >
                    2027 projected
                  </button>
                  <button
                    type="button"
                    role="tab"
                    aria-selected={fieldView === "list"}
                    onClick={() => navigateMode("field", "list")}
                  >
                    2026 list
                  </button>
                </div>

                <div className="segmented" role="tablist" aria-label="Unit filter">
                  {(["all", ...UNITS] as const).map((unit) => (
                    <button
                      type="button"
                      key={unit}
                      role="tab"
                      aria-selected={unitFilter === unit}
                      onClick={() => setUnitFilter(unit)}
                    >
                      {unit === "all" ? "All" : UNIT_LABEL[unit]}
                    </button>
                  ))}
                </div>

                {bowl && (
                  <button
                    type="button"
                    className={`field-filter-toggle${filtersOpen || filtered ? " is-active" : ""}`}
                    aria-expanded={filtersOpen}
                    onClick={() => setFiltersOpen(!filtersOpen)}
                  >
                    Filter{filtered ? " (on)" : ""}
                  </button>
                )}
              </div>
            </div>

            {bowl && filtersOpen && (
              <section className="toolbar compact" aria-label="Filters">
                <label className="search">
                  <span>Search bowl chart</span>
                  <input
                    value={query}
                    onChange={(event) => setQuery(event.target.value)}
                    placeholder="Name, position, or hometown"
                    type="search"
                  />
                </label>
                <div className="chip-row">
                  <select
                    aria-label="Player status"
                    value={statusFilter}
                    onChange={(e) => setStatusFilter(e.target.value as StatusFilter)}
                  >
                    <option value="all">All statuses</option>
                    <option value="gone">All departures</option>
                    {STATUSES.map((status) => (
                      <option key={status} value={status}>
                        {STATUS_META[status].label}
                      </option>
                    ))}
                  </select>
                  {fieldView === "list" && (
                    <label className="toggle">
                      <input
                        type="checkbox"
                        checked={startersOnly}
                        onChange={(e) => setStartersOnly(e.target.checked)}
                      />
                      Starters only
                    </label>
                  )}
                  <button type="button" className="chip" onClick={clearFilters}>
                    Clear all
                  </button>
                </div>
              </section>
            )}

            {bowl && filtered && (
              <div className="matches" role="status">
                <span>
                  {matchingPlayers} matching {matchingPlayers === 1 ? "player" : "players"}
                  {statusFilter !== "all"
                    ? " · " + (statusFilter === "gone" ? "Departing" : STATUS_META[statusFilter].label)
                    : ""}
                  {query && " · " + query}
                  {fieldView === "list" && startersOnly && " · Starters"}
                </span>
                <button type="button" className="chip" onClick={clearFilters}>
                  Clear
                </button>
              </div>
            )}

            {fieldView === "chart" ? (
              <>
                <DepthChartBoard
                  reported={reported}
                  statuses={statuses}
                  matchIds={matchIds}
                  unitFilter={unitFilter}
                  fullDepth={true}
                  savingId={savingId}
                  onPick={choosePlayer}
                  onStats={openStats}
                />
                <StatusLegend />
              </>
            ) : fieldView === "projected" ? (
              <ProjectedFieldBoard
                statuses={statuses}
                arrivals={tracker.arrivals}
                arrivalMeta={tracker.arrivalMeta}
                statusMeta={tracker.statusMeta}
                unitFilter={unitFilter}
                waiting={projWaiting}
                picks={projPicks}
                onPickChange={handleProjPickChange}
                onStats={(id) => openStats(id)}
                onToggleWaiting={setProjWaiting}
                onResetPicks={() => {
                  setProjPicks({});
                  setProjWaiting(false);
                }}
              />
            ) : (
              <DepthChart
                reported={reported}
                appearances={visibleAppearances}
                statuses={statuses}
                savingId={savingId}
                statusFilter={statusFilter}
                onPick={choosePlayer}
                onStats={openStats}
                onShowAll={clearFilters}
              />
            )}
          </div>
        )}
      </main>

      <footer className="site-footer">
        <div className="site-footer-inner">
          <span>
            Washington Football 2026 to 2027 tracker · Built from Dave Softy Mahler&apos;s Dec 18, 2026 bowl chart and verified public stats.
          </span>
          <button type="button" className="footer-link" onClick={() => setEditorOpen(true)}>
            {session ? `Editor tools (${session.name})` : "Editor sign-in"}
          </button>
        </div>
      </footer>

      {editorOpen && tracker && (
        <div className="drawer-backdrop" onClick={() => setEditorOpen(false)}>
          <aside
            className="editor-drawer"
            role="dialog"
            aria-modal="true"
            aria-labelledby="editor-drawer-title"
            onClick={(event) => event.stopPropagation()}
          >
            <div className="editor-drawer-head">
              <h2 id="editor-drawer-title">{session ? `Editor tools (${session.name})` : "Editor sign-in"}</h2>
              <button
                type="button"
                className="stats-close"
                aria-label="Close editor drawer"
                onClick={() => setEditorOpen(false)}
              >
                ×
              </button>
            </div>
            <div className="editor-drawer-body">
              <EditorControls
                drawer
                statuses={tracker.statuses}
                session={session}
                change={setSession}
                save={save}
                revision={tracker.revision}
                onTrackerUpdate={setTracker}
                onTargetsUpdate={setTargets}
              />
              {statuses && session?.owner && (
                <div className="utility-bar">
                  <button type="button" className="reset" onClick={() => setConfirmReset(true)}>
                    Reset to Softy&apos;s Dec 18 snapshot
                  </button>
                </div>
              )}
            </div>
          </aside>
        </div>
      )}

      {session && session.role !== "targets" && pickerPlayer && statuses ? (
        <div className="sheet-backdrop" onClick={() => setPickerId(null)}>
          <div
            className="sheet"
            role="dialog"
            aria-modal="true"
            aria-labelledby="status-sheet-title"
            onClick={(event) => event.stopPropagation()}
          >
            <h2 id="status-sheet-title">{displayName(pickerPlayer.id, pickerPlayer.name)}</h2>
            <p className="sheet-copy">
              This publishes a change to the shared roster.
              {appearancesFor(pickerPlayer.id).length > 1
                ? ` Listed ${appearancesFor(pickerPlayer.id).length} times.`
                : ""}
            </p>
            <StatusPicker
              variant="sheet"
              value={pending ?? statuses[pickerPlayer.id] ?? "waiting"}
              onPick={setPending}
              disabled={!!savingId}
            />
            <form
              className="editor-source"
              onSubmit={(e) => {
                e.preventDefault();
                void updateStatus(pickerPlayer.id);
              }}
            >
              <label>
                Public source link
                <input
                  type="url"
                  required
                  placeholder="https://"
                  value={source}
                  maxLength={2048}
                  onChange={(e) => setSource(e.target.value)}
                />
              </label>
              <label>
                Source attribution (optional)
                <input
                  type="text"
                  placeholder="Auto-detected from URL"
                  value={sourceLabel}
                  maxLength={120}
                  onChange={(e) => setSourceLabel(e.target.value)}
                />
              </label>
              <label>
                Certainty
                <select value={certainty} onChange={(e) => setCertainty(e.target.value as Certainty)}>
                  <option value="confirmed">Confirmed</option>
                  <option value="reported">Reported</option>
                </select>
              </label>
              {saveError && <p role="alert">{saveError}</p>}
              <button className="chip active" disabled={!pending || !!savingId}>
                Publish status
              </button>
            </form>
            <button type="button" className="sheet-cancel" onClick={() => setPickerId(null)}>
              Cancel
            </button>
          </div>
        </div>
      ) : null}

      {statsTarget && statsPlayer && statuses ? (
        <PlayerStatsDrawer
          playerId={statsTarget.playerId}
          unit={statsTarget.unit}
          group={statsTarget.group}
          statuses={statuses}
          sources={tracker?.sources}
          statusMeta={tracker?.statusMeta}
          savingId={savingId}
          onStatus={
            session && session.role !== "targets"
              ? (id, status) => {
                  choosePlayer(id);
                  setPending(status);
                }
              : undefined
          }
          onClose={() => setStatsTarget(null)}
        />
      ) : null}

      {confirmReset && session?.owner ? (
        <div className="sheet-backdrop" onClick={() => !resetting && setConfirmReset(false)}>
          <div
            className="sheet"
            role="dialog"
            aria-modal="true"
            aria-labelledby="reset-title"
            onClick={(event) => event.stopPropagation()}
          >
            <h2 id="reset-title">Restore Softy&apos;s Dec 18 snapshot?</h2>
            <p className="sheet-copy">
              This resets {PLAYERS.filter((p) => statuses?.[p.id] !== p.initialStatus).length} changed bowl-chart statuses and clears the 50 chart players&apos; source overrides. Other roster players and arrivals stay unchanged.
            </p>
            {saveError && <p role="alert">{saveError}</p>}
            <div className="sheet-actions">
              <button
                type="button"
                className="sheet-cancel"
                onClick={() => setConfirmReset(false)}
                disabled={resetting}
              >
                Keep current statuses
              </button>
              <button type="button" className="reset solid" onClick={resetSnapshot} disabled={resetting}>
                {resetting ? "Resetting..." : "Reset snapshot"}
              </button>
            </div>
          </div>
        </div>
      ) : null}
    </div>
  );
}

function StatusLegend() {
  return (
    <section className="status-legend" aria-label="Status legend">
      {STATUSES.map((status) => (
        <span key={status} className="status-legend-item">
          <span className={`status-legend-badge status-${status}`}>
            <StatusIcon status={status} />
            {STATUS_META[status].label}
          </span>
          <span>{STATUS_META[status].legendDesc}</span>
        </span>
      ))}
    </section>
  );
}

function DepthChart({
  reported,
  appearances,
  statuses,
  savingId,
  statusFilter,
  onPick,
  onStats,
  onShowAll,
}: {
  reported: Set<string>;
  appearances: typeof APPEARANCES;
  statuses: StatusMap;
  savingId: string | null;
  statusFilter: StatusFilter;
  onPick: (playerId: string) => void;
  onStats: (playerId: string, context?: { unit: Unit; group: string }) => void;
  onShowAll: () => void;
}) {
  if (appearances.length === 0) {
    const emptyDeparture =
      statusFilter === "draft" || statusFilter === "portal"
        ? `No players currently marked ${STATUS_META[statusFilter].label}.`
        : "No players match those filters.";
    return (
      <p className="banner">
        {emptyDeparture}{" "}
        <button type="button" className="chip" onClick={onShowAll}>
          Show all
        </button>
      </p>
    );
  }

  return (
    <div className="chart">
      {UNITS.map((unit) => {
        const unitRows = appearances.filter((item) => item.unit === unit);
        if (unitRows.length === 0) return null;
        const groups = [...new Set(unitRows.map((item) => item.group))];
        return (
          <section key={unit} className="unit-block">
            <h2>{UNIT_LABEL[unit]}</h2>
            {groups.map((group) => {
              const rows = unitRows.filter((item) => item.group === group);
              return (
                <article key={`${unit}-${group}`} className="group">
                  <header>
                    <span className="pos">{positionCode(group)}</span>
                    <span>{rows[0]?.groupLabel}</span>
                  </header>
                  <ul>
                    {rows.map((appearance) => {
                      const player = PLAYER_BY_ID.get(appearance.playerId);
                      if (!player) return null;
                      const status = statuses[player.id] ?? "waiting";
                      const others = appearancesFor(player.id).filter((item) => item.id !== appearance.id);
                      return (
                        <li key={appearance.id} className={`player status-${status}`}>
                          <div className="num">{appearance.number || "—"}</div>
                          <button
                            type="button"
                            className="who who-button"
                            onClick={() => onStats(player.id, { unit: appearance.unit, group: appearance.group })}
                            aria-label={`View 2026 stats for ${displayName(player.id, player.name)}`}
                          >
                            <p className="name">
                              {displayName(player.id, player.name)}
                              {reported.has(player.id) && <span className="source-badge reported">Reported</span>}
                              {appearance.orAfter ? <span className="or"> OR</span> : null}
                            </p>
                            <p className="meta">
                              {roleLabel(appearance.role, false)}
                              {bioLine(player.id) ? ` · ${bioLine(player.id)}` : ""}
                            </p>
                            <p className="statline">{shortStatLine(player.id, appearance.group)}</p>
                            <p className="statline">
                              {[snapLabel(player.id), pffDetailLabel(player.id)].filter(Boolean).join(" · ")}
                            </p>
                            <p className="stats-cue">View 2026 stats</p>
                            {others.length > 0 ? (
                              <p className="linked">
                                Also listed at{" "}
                                {others
                                  .map((item) => `${positionCode(item.group)} (${roleLabel(item.role, false).toLowerCase()})`)
                                  .join(", ")}
                              </p>
                            ) : null}
                          </button>
                          <button
                            type="button"
                            className={`badge status-${status}`}
                            onClick={() => onPick(player.id)}
                            aria-label={`Status for ${player.name}, currently ${STATUS_META[status].label}`}
                          >
                            {savingId === player.id ? (
                              "Saving"
                            ) : (
                              <>
                                <StatusIcon status={status} />
                                {STATUS_META[status].label}
                              </>
                            )}
                          </button>
                        </li>
                      );
                    })}
                  </ul>
                </article>
              );
            })}
          </section>
        );
      })}
    </div>
  );
}
