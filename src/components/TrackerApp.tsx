"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import { DepthChartBoard } from "@/components/DepthChartBoard";
import { PlayerStatsDrawer } from "@/components/PlayerStatsDrawer";
import { PortalBoard } from "@/components/PortalBoard";
import { ProductionPanel } from "@/components/ProductionPanel";
import { StatusIcon } from "@/components/StatusIcon";
import { StatusPicker } from "@/components/StatusPicker";
import { APPEARANCES, appearancesFor, PLAYERS, PLAYER_BY_ID, SNAPSHOT_LABEL } from "@/lib/roster";
import { snapLabel } from "@/lib/snaps";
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

import { SeasonBoard } from "./SeasonBoard";
import { EditorControls, type Session, type Save } from "./EditorControls";
import { SQUAD_BY_ID } from "@/lib/squad";
import type { Arrival } from "@/lib/portal";
import type { Certainty, EvidenceMeta } from "@/lib/sources";

type TrackerPayload = {
  revision: number;
  arrivals: Arrival[];
  sources: Record<string, string>;
  statusMeta?: Record<string, EvidenceMeta>;
  arrivalMeta?: Record<number, EvidenceMeta>;
  updatedAt: string;
  statuses: StatusMap;
  summary: ReturnType<typeof summarize>;
};

const VIEWS = { chart: "Bowl Chart", projected: "2027 Depth", roster: "Full Roster", portal: "Transfers", production: "Production", list: "Chart List" };
type View = keyof typeof VIEWS;

const UNIT_LABEL: Record<Unit, string> = {
  offense: "Offense",
  defense: "Defense",
  specialists: "Specialists",
};

function formatUpdated(iso: string | null): string {
  if (!iso) return "Loading…";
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
  const parts = [
    player.classYear,
    player.height,
    player.weight ? String(player.weight) : "",
    player.hometown,
    player.note ?? "",
  ].filter(Boolean);
  return parts.join(" · ");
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
  const status = statuses[player.id] ?? "unmarked";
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
  const [goneOpen, setGoneOpen] = useState(false);
  const [unitFilter, setUnitFilter] = useState<Unit | "all">("all");
  const [startersOnly, setStartersOnly] = useState(false);
  const [query, setQuery] = useState("");
  const [pickerId, setPickerId] = useState<string | null>(null);
  const [statsTarget, setStatsTarget] = useState<{ playerId: string; unit?: Unit; group?: string } | null>(null);
  const [view, setView] = useState<View>("chart");
  const [fullDepth, setFullDepth] = useState(false);
  const [filtersOpen, setFiltersOpen] = useState(false);
  const [confirmReset, setConfirmReset] = useState(false);
  const [resetting, setResetting] = useState(false);

  useEffect(() => {
    function syncView() {
      const hash = window.location.hash.slice(1);
      setView(Object.hasOwn(VIEWS, hash) ? hash as View : "chart");
    }
    syncView();
    window.addEventListener("hashchange", syncView);
    return () => window.removeEventListener("hashchange", syncView);
  }, []);

  useEffect(() => {
    function onKey(event: KeyboardEvent) {
      if (event.key !== "Escape") return;
      setPickerId(null);
      setStatsTarget(null);
      setConfirmReset(false);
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
        const response = await fetch("/api/tracker", { signal: controller.signal, cache: "no-store" });
        if (!response.ok) return;
        const next: TrackerPayload = await response.json();
        if (!controller.signal.aborted) setTracker((prev) => !prev || next.revision > prev.revision ? next : prev);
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
    const needle = query.trim().toLowerCase();
    return APPEARANCES.filter((appearance) => {
      if (unitFilter !== "all" && appearance.unit !== unitFilter) return false;
      if (startersOnly && !isStarterRole(appearance.role)) return false;
      return appearanceMatches(appearance, statuses, statusFilter, needle);
    });
  }, [query, startersOnly, statusFilter, statuses, unitFilter]);

  const activeFilterCount =
    (query.trim() ? 1 : 0) + (unitFilter !== "all" ? 1 : 0) + (view === "list" && startersOnly ? 1 : 0);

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
    } finally { busy.current = false; }
  };

  function openStats(playerId: string, context?: { unit: Unit; group: string }) {
    setStatsTarget({ playerId, unit: context?.unit, group: context?.group });
  }

  function choosePlayer(id: string) {
    if (!session) {
      if (PLAYER_BY_ID.has(id)) openStats(id);
      else window.location.hash = "roster";
      return;
    }
    setStatsTarget(null);
    setPending(null);
    setSaveError(null);
    setSource("");
    setSourceLabel("");
    setCertainty("confirmed");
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
    } catch (error) { setSaveError((error as Error).message); }
    finally { setSavingId(null); }
  }

  async function resetSnapshot() {
    setResetting(true);
    try {
      await save("reset", {});
      setConfirmReset(false);
    } catch (error) { setSaveError((error as Error).message); }
    finally { setResetting(false); }
  }

  const pickerPlayer = pickerId ? SQUAD_BY_ID.get(pickerId) : null;
  const statsPlayer = statsTarget ? PLAYER_BY_ID.get(statsTarget.playerId) : null;
  const showFilters = view === "list" || (view === "chart" && filtersOpen);

  return (
    <div className="page">
      <header className="hero-compact">
        <div className="hero-inner">
          <h1>UW Husky Football Portal Tracker</h1>
          <p className="hero-meta">2026 Independence Bowl → 2027 Roster · Dec 22 vs. ASU</p>
        </div>
      </header>

      <main className="shell">
        {loadError ? <p className="banner error">{loadError}</p> : null}
        {saveError ? <p className="banner error">{saveError}</p> : null}

        {(view === "chart" || view === "list") && <section className="kpi-strip" aria-live="polite" aria-label="Roster status summary">
          <div className="kpi-starters">
            <strong>{summary ? summary.returningStarters : "—"}</strong>
            <span>Starters Back</span>
          </div>
          <button
            type="button"
            className="kpi-gone-tally"
            onClick={() => {
              setGoneOpen(true);
              setStatusFilter("gone");
            }}
          >
            {summary
              ? `${summary.counts.graduating} Grad · ${summary.counts.draft} Draft · ${summary.counts.portal} Portal out`
              : "— Grad · — Draft · — Portal out"}
          </button>
          <div className="kpi-pills" role="group" aria-label="Filter by status">
            <KpiPill
              status="back"
              count={summary?.counts.back}
              active={statusFilter === "back"}
              onClick={() => {
                setGoneOpen(false);
                setStatusFilter((current) => (current === "back" ? "all" : "back"));
              }}
            />
            <KpiPill
              status="waiting"
              count={summary?.counts.waiting}
              active={statusFilter === "waiting"}
              onClick={() => {
                setGoneOpen(false);
                setStatusFilter((current) => (current === "waiting" ? "all" : "waiting"));
              }}
            />
            <button
              type="button"
              className={`kpi-pill kpi-gone-toggle${statusFilter === "gone" || goneOpen ? " active" : ""}`}
              aria-expanded={goneOpen}
              onClick={() => {
                if (goneOpen || statusFilter === "gone") {
                  setGoneOpen(false);
                  setStatusFilter("all");
                  return;
                }
                setGoneOpen(true);
                setStatusFilter("gone");
              }}
            >
              <span>Gone</span>
              <strong>{summary ? summary.goneTotal : "—"}</strong>
              <span aria-hidden="true">{goneOpen ? "▴" : "▾"}</span>
            </button>
            <div className="kpi-gone-group" role="group" aria-label="Departure reasons">
              <button
                type="button"
                className={`kpi-pill kpi-gone-anchor${statusFilter === "gone" ? " active" : ""}`}
                onClick={() => setStatusFilter((current) => (current === "gone" ? "all" : "gone"))}
              >
                <span>Gone</span>
                <strong>{summary ? summary.goneTotal : "—"}</strong>
              </button>
              {(["graduating", "draft", "portal"] as const).map((status) => {
                const count = summary?.counts[status] ?? 0;
                const active = statusFilter === status;
                return (
                  <button
                    key={status}
                    type="button"
                    className={`kpi-pill status-${status}${active ? " active" : ""}${count === 0 && !active ? " quiet" : ""}`}
                    onClick={() => setStatusFilter((current) => (current === status ? "all" : status))}
                  >
                    <StatusIcon status={status} />
                    <span>{STATUS_META[status].compactLabel}</span>
                    <strong>{summary ? count : "—"}</strong>
                  </button>
                );
              })}
            </div>
            <KpiPill
              status="unmarked"
              count={summary?.counts.unmarked}
              active={statusFilter === "unmarked"}
              onClick={() => {
                setGoneOpen(false);
                setStatusFilter((current) => (current === "unmarked" ? "all" : "unmarked"));
              }}
            />
            {statusFilter !== "all" ? (
              <button
                type="button"
                className="kpi-clear kpi-clear-desktop"
                onClick={() => {
                  setGoneOpen(false);
                  setStatusFilter("all");
                }}
              >
                Clear
              </button>
            ) : null}
          </div>
          {goneOpen ? (
            <div className="kpi-gone-breakdown" role="group" aria-label="Departure breakdown">
              {(["graduating", "draft", "portal"] as const).map((status) => {
                const count = summary?.counts[status] ?? 0;
                const active = statusFilter === status;
                return (
                  <button
                    key={status}
                    type="button"
                    className={`kpi-pill status-${status}${active ? " active" : ""}${count === 0 && !active ? " quiet" : ""}`}
                    onClick={() => setStatusFilter((current) => (current === status ? "gone" : status))}
                  >
                    <StatusIcon status={status} />
                    <span>{STATUS_META[status].compactLabel}</span>
                    <strong>{summary ? count : "—"}</strong>
                  </button>
                );
              })}
              <button
                type="button"
                className="kpi-clear"
                onClick={() => {
                  setGoneOpen(false);
                  setStatusFilter("all");
                }}
              >
                Clear
              </button>
            </div>
          ) : null}
        </section>}

        <div className="nav-bar">
          <nav className="segmented tracker-nav" aria-label="Tracker view">
            {Object.entries(VIEWS).map(([key, label]) => (
              <a key={key} href={`#${key}`} aria-current={view === key ? "page" : undefined}
                className={view === key ? "active" : ""}>{label}</a>
            ))}
          </nav>

          {view === "chart" ? (
            <div className="nav-actions">
              <div className="segmented compact" role="group" aria-label="Depth">
                <button type="button" className={!fullDepth ? "active" : ""} onClick={() => setFullDepth(false)}>
                  1st String
                </button>
                <button type="button" className={fullDepth ? "active" : ""} onClick={() => setFullDepth(true)}>
                  Full Depth
                </button>
              </div>
              <button
                type="button"
                className={`chip filter-toggle${filtersOpen || activeFilterCount > 0 ? " active" : ""}`}
                aria-expanded={filtersOpen}
                onClick={() => setFiltersOpen((open) => !open)}
              >
                Filters{activeFilterCount > 0 ? ` (${activeFilterCount})` : ""}
              </button>
            </div>
          ) : null}
        </div>

        {tracker && (
          <EditorControls
            session={session}
            change={setSession}
            save={save}
            revision={tracker.revision}
            onTrackerUpdate={setTracker}
          />
        )}
        {showFilters ? (
          <section className="toolbar compact" aria-label="Filters">
            <label className="search">
              <span>Search</span>
              <input
                value={query}
                onChange={(event) => setQuery(event.target.value)}
                placeholder="Name, position, or hometown"
                type="search"
              />
            </label>

            <div className="chip-row" role="group" aria-label="Unit filter">
              <button
                type="button"
                className={unitFilter === "all" ? "chip active" : "chip"}
                onClick={() => setUnitFilter("all")}
              >
                All units
              </button>
              {UNITS.map((unit) => (
                <button
                  key={unit}
                  type="button"
                  className={unitFilter === unit ? "chip active" : "chip"}
                  onClick={() => setUnitFilter(unit)}
                >
                  {UNIT_LABEL[unit]}
                </button>
              ))}
            </div>

            {view === "list" ? (
              <label className="toggle">
                <input
                  type="checkbox"
                  checked={startersOnly}
                  onChange={(event) => setStartersOnly(event.target.checked)}
                />
                <span>Starters only</span>
              </label>
            ) : null}
          </section>
        ) : null}

        {!statuses || !tracker ? (
          loadError ? <button className="chip" onClick={() => window.location.reload()}>Retry</button>
            : <p className="banner">Loading the depth chart…</p>
        ) : view === "portal" ? (
          <PortalBoard key={session?.name ?? "public"} sources={tracker.sources} statusMeta={tracker.statusMeta} arrivalMeta={tracker.arrivalMeta} statuses={statuses} arrivals={tracker.arrivals} save={session ? save : undefined}
            onStats={(id) => PLAYER_BY_ID.has(id) ? openStats(id) : choosePlayer(id)} />
        ) : view === "roster" || view === "projected" ? (
          <SeasonBoard key={view} statuses={statuses} arrivals={tracker.arrivals} sources={tracker.sources} statusMeta={tracker.statusMeta}
            projection={view === "projected"} edit={session ? choosePlayer : undefined} onStats={openStats} />
        ) : view === "chart" ? (
          <>
            <DepthChartBoard
              statuses={statuses}
              matchIds={matchIds}
              unitFilter={unitFilter}
              fullDepth={fullDepth}
              savingId={savingId}
              onPick={choosePlayer}
              onStats={openStats}
            />
            <StatusLegend />
          </>
        ) : view === "production" ? (
          <section className="production-view">
            <div className="unit-grid">
              {(summary?.units ?? UNITS.map(() => null)).map((unitSummary, index) => {
                const unit = unitSummary?.unit ?? UNITS[index];
                return (
                  <article key={unit} className="unit-card">
                    <h2>{UNIT_LABEL[unit]}</h2>
                    <p>
                      <strong>{unitSummary ? unitSummary.startersBack : "—"}</strong>{" "}
                      {unitSummary?.startersBack === 1 ? "starter" : "starters"} back
                    </p>
                    <p className="unit-counts">
                      {unitSummary ? <UnitCounts counts={unitSummary.counts} /> : "Loading unit totals"}
                    </p>
                  </article>
                );
              })}
            </div>
            <p className="starter-note">
              Starts at 16 from {SNAPSHOT_LABEL}. Co-starters count once; Derek Colman-Brusa (+ DCB) is listed as a backup DT.
            </p>
            <p className="summary-note">
              Players can count in multiple units. Overall totals count each player once, including specialists.
              Incoming transfers are listed separately in the <a href="#portal">transfer portal</a>.
            </p>
            {production ? <ProductionPanel panel={production} /> : null}
          </section>
        ) : (
          <DepthChart
            appearances={visibleAppearances}
            statuses={statuses}
            savingId={savingId}
            statusFilter={statusFilter}
            onPick={choosePlayer}
            onStats={openStats}
            onShowAll={() => {
              setStatusFilter("all");
              setGoneOpen(false);
              setQuery("");
              setUnitFilter("all");
              setStartersOnly(false);
            }}
          />
        )}

        {statuses && <div className="utility-bar">
          <p className="updated">Tracker updated {formatUpdated(updatedAt)}</p>
          {session?.owner && <button type="button" className="reset" onClick={() => setConfirmReset(true)}>
            Reset to Softy&apos;s Dec 18 Snapshot
          </button>}
        </div>}

        <footer className="credit">
          <p>
            2026 Husky Depth Chart for the Independence Bowl, tracking the 2027 roster. Shared edits require editor access. Repeated names stay linked, so one change updates every spot that player is listed.
          </p>
          <p>
            Source: Dave &quot;Softy&quot; Mahler (
            <a href="https://x.com/Softykjr" target="_blank" rel="noreferrer">
              @Softykjr
            </a>
            ), Dec 18, 2026.{" "}
            <a
              href="https://x.com/Softykjr/status/2134131990463185226"
              target="_blank"
              rel="noreferrer"
            >
              Original tweet
            </a>
            : yellow is back, pink is waiting, X is gone, 17 starters back. Original &apos;X&apos; (gone) markings are split into Graduating, NFL Draft, and Portal using verified eligibility and departure reports. Updated after the Champ
            Taulealea signing; Elinneus Davis is marked back from waiting. The handwritten + DCB note is
            Derek Colman-Brusa, listed as a backup DT (16 returning starters on the base chart).
          </p>
          <p>
            2026 player and team stats are from the official{" "}
            <a href="https://gohuskies.com/sports/football/stats/2026" target="_blank" rel="noreferrer">
              GoHuskies 2026 season stats
            </a>
            , through 12 regular-season games (8-4), entering the Independence Bowl. Snap counts are from{" "}
            <a href="https://www.pff.com/grades/ncaa/teams/washington-huskies" target="_blank" rel="noreferrer">
              PFF (pff.com/grades/ncaa/teams/washington-huskies)
            </a>
            . Returning production counts each player once.
          </p>
          <p>
            Jersey numbers, class, size, and hometown follow the Independence Bowl depth chart as marked.{" "}
            {PLAYERS.length} unique players, {APPEARANCES.length} chart spots.
          </p>
        </footer>
      </main>

      {session && pickerPlayer && statuses ? (
        <div className="sheet-backdrop" onClick={() => setPickerId(null)}>
          <div
            className="sheet"
            role="dialog"
            aria-modal="true"
            aria-labelledby="status-sheet-title"
            onClick={(event) => event.stopPropagation()}
          >
            <p className="sheet-kicker">Update status</p>
            <h2 id="status-sheet-title">{displayName(pickerPlayer.id, pickerPlayer.name)}</h2>
            <p className="sheet-copy">
              This publishes a change to the shared roster.
              {appearancesFor(pickerPlayer.id).length > 1
                ? ` Listed ${appearancesFor(pickerPlayer.id).length} times.`
                : ""}
            </p>
            <StatusPicker
              variant="sheet"
              value={pending ?? statuses[pickerPlayer.id] ?? "unmarked"}
              onPick={setPending}
              disabled={!!savingId}
            />
            <form className="editor-source" onSubmit={(e) => { e.preventDefault(); void updateStatus(pickerPlayer.id); }}>
              <label>Public source link<input type="url" required placeholder="https://" value={source} maxLength={2048}
                onChange={(e) => setSource(e.target.value)} /></label>
              <label>Source attribution (optional)<input type="text" placeholder="Auto-detected from URL" value={sourceLabel} maxLength={120}
                onChange={(e) => setSourceLabel(e.target.value)} /></label>
              <label>Certainty<select value={certainty} onChange={(e) => setCertainty(e.target.value as Certainty)}>
                <option value="confirmed">Confirmed</option>
                <option value="reported">Reported</option>
              </select></label>
              {saveError && <p role="alert">{saveError}</p>}
              <button className="chip active" disabled={!pending || !!savingId}>Publish status</button>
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
          onStatus={session ? (id, status) => { choosePlayer(id); setPending(status); } : undefined}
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
            <p className="sheet-kicker">Confirm reset</p>
            <h2 id="reset-title">Restore Softy&apos;s Dec 18 snapshot?</h2>
            <p className="sheet-copy">
              This resets {PLAYERS.filter((p) => statuses?.[p.id] !== p.initialStatus).length} changed bowl-chart statuses and clears the 50 chart players’ source overrides. Other roster players and arrivals stay unchanged.
            </p>
            {saveError && <p role="alert">{saveError}</p>}
            <div className="sheet-actions">
              <button type="button" className="sheet-cancel" onClick={() => setConfirmReset(false)} disabled={resetting}>
                Keep current statuses
              </button>
              <button type="button" className="reset solid" onClick={resetSnapshot} disabled={resetting}>
                {resetting ? "Resetting…" : "Reset snapshot"}
              </button>
            </div>
          </div>
        </div>
      ) : null}
    </div>
  );
}

function KpiPill({
  status,
  count,
  active,
  onClick,
}: {
  status: Status;
  count: number | undefined;
  active: boolean;
  onClick: () => void;
}) {
  return (
    <button type="button" className={`kpi-pill status-${status}${active ? " active" : ""}`} onClick={onClick}>
      <span>{STATUS_META[status].label}</span>
      <strong>{count ?? "—"}</strong>
    </button>
  );
}

function UnitCounts({ counts }: { counts: Record<Status, number> }) {
  const departures = (["graduating", "draft", "portal"] as const).filter((status) => counts[status] > 0);
  return (
    <>
      <span>{counts.back} back</span>
      <span>{counts.waiting} waiting</span>
      {departures.length === 0 ? <span>0 gone</span> : null}
      {departures.map((status) => (
        <span key={status} className={`unit-departure unit-departure-${status}`}>
          <i aria-hidden="true" />
          {counts[status]} {STATUS_META[status].compactLabel.toLowerCase()}
        </span>
      ))}
      <span>{counts.unmarked} unmarked</span>
    </>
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
      <p className="status-legend-dots">● Back/Wait ■ Grad ◆ Draft ▲ Portal ○ Unmarked</p>
    </section>
  );
}

function DepthChart({
  appearances,
  statuses,
  savingId,
  statusFilter,
  onPick,
  onStats,
  onShowAll,
}: {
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
                      const status = statuses[player.id] ?? "unmarked";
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
                              {appearance.orAfter ? <span className="or"> OR</span> : null}
                            </p>
                            <p className="meta">
                              {roleLabel(appearance.role, false)}
                              {bioLine(player.id) ? ` · ${bioLine(player.id)}` : ""}
                            </p>
                            <p className="statline">{shortStatLine(player.id, appearance.group)}</p>
                            <p className="statline">{snapLabel(player.id)}</p>
                            <p className="stats-cue">View 2026 stats</p>
                            {others.length > 0 ? (
                              <p className="linked">
                                Also listed at{" "}
                                {others
                                  .map((item) => `${positionCode(item.group)}${item.number ? ` #${item.number}` : ""}`)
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
