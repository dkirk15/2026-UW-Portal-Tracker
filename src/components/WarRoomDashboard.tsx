"use client";

import { useEffect, useMemo, useState } from "react";
import { POSITIONS, portalBoard, type Arrival } from "@/lib/portal";
import { buildRoomHealth, type PositionCode } from "@/lib/roomHealth";
import { PLAYER_BY_ID } from "@/lib/roster";
import { returningSnaps } from "@/lib/snaps";
import type { EvidenceMeta } from "@/lib/sources";
import { GUIDE, planSource, room, SIGNING, SIGNEES, SNAPSHOT, SQUAD } from "@/lib/squad";
import { formatStat, type ProductionPanel as ProductionData } from "@/lib/stats";
import { STATUS_META } from "@/lib/statusMeta";
import type { TargetsPayload } from "@/lib/targets";
import type { Status, StatusMap, Summary, Unit } from "@/lib/types";
import type { Save, Session } from "./EditorControls";
import { PortalBoard } from "./PortalBoard";
import { ProductionPanel, type ProductionTab } from "./ProductionPanel";
import { SourceReceipt } from "./SourceReceipt";
import styles from "./WarRoomDashboard.module.css";

export type DashboardTab = "portal" | "rooms" | "production" | "roster";

const UNIT_LABEL: Record<Unit, string> = {
  offense: "Offense",
  defense: "Defense",
  specialists: "Special teams",
};

const UNIT_TO_PROD_TAB: Record<Unit, ProductionTab> = {
  offense: "offense",
  defense: "defense",
  specialists: "specialTeams",
};

const NEED_LABEL = {
  high: "High need",
  watch: "Monitor",
  stable: "Stable",
} as const;

export function WarRoomDashboard({
  statuses,
  sources,
  statusMeta,
  arrivalMeta,
  portalPlans,
  arrivals,
  targets,
  summary,
  production,
  reported,
  updatedLabel,
  includesReports,
  session,
  save,
  activeSection,
  initialRosterPosition,
  onSectionSelect,
  onStats,
  onEdit,
  onOpenField,
  onOpenTargets,
  onOpenWaitingList,
  onOpenProjectedUnit,
}: {
  statuses: StatusMap;
  sources: Record<string, string>;
  statusMeta?: Record<string, EvidenceMeta>;
  arrivalMeta?: Record<number, EvidenceMeta>;
  portalPlans?: Record<string, string>;
  arrivals: Arrival[];
  targets?: TargetsPayload | null;
  summary: Summary;
  production: ProductionData;
  reported: ReadonlySet<string>;
  updatedLabel: string;
  includesReports: boolean;
  session: Session | null;
  save?: Save;
  activeSection?: DashboardTab | null;
  initialRosterPosition?: PositionCode | null;
  onSectionSelect?: (tab: DashboardTab) => void;
  onStats: (id: string) => void;
  onEdit: (id: string) => void;
  onOpenField: () => void;
  onOpenTargets?: (position?: string) => void;
  onOpenWaitingList: () => void;
  onOpenProjectedUnit: (unit: Unit) => void;
}) {
  const [query, setQuery] = useState("");
  const [scope, setScope] = useState("all");
  const [rosterPosition, setRosterPosition] = useState<string>("");
  const [showAllRoster, setShowAllRoster] = useState(false);
  const [mobileTab, setMobileTab] = useState<DashboardTab>(activeSection ?? "portal");
  const [prodTab, setProdTab] = useState<ProductionTab>("offense");
  const [isMobile, setIsMobile] = useState(false);

  useEffect(() => {
    const media = window.matchMedia("(max-width: 899px)");
    const sync = () => setIsMobile(media.matches);
    sync();
    media.addEventListener("change", sync);
    return () => media.removeEventListener("change", sync);
  }, []);

  useEffect(() => {
    if (activeSection) setMobileTab(activeSection);
  }, [activeSection]);

  useEffect(() => {
    if (initialRosterPosition) {
      setRosterPosition(initialRosterPosition);
      setScope("all");
      setShowAllRoster(true);
      setMobileTab("roster");
    }
  }, [initialRosterPosition]);

  const portal = useMemo(() => portalBoard(statuses, arrivals), [statuses, arrivals]);
  const rooms = useMemo(() => buildRoomHealth(statuses, arrivals), [statuses, arrivals]);
  const snaps = useMemo(() => returningSnaps(statuses), [statuses]);
  const targetStatsByRoom = useMemo(() => {
    const map = new Map<PositionCode, { count: number; entering: number; firstTab: string }>();
    for (const board of targets?.boards ?? []) {
      if (!board.roomPosition) continue;
      const existing = map.get(board.roomPosition);
      const entering = board.players.filter((p) => p.entering).length;
      if (existing) {
        existing.count += board.players.length;
        existing.entering += entering;
      } else {
        map.set(board.roomPosition, { count: board.players.length, entering, firstTab: board.tab });
      }
    }
    return map;
  }, [targets]);

  const totalListedSnaps = snaps.offenseListed + snaps.defenseListed;
  const backListedSnaps = snaps.offense + snaps.defense;
  const returningSnapPct = totalListedSnaps > 0 ? Math.round((backListedSnaps / totalListedSnaps) * 100) : 0;

  function isReported(id: string) {
    return (id.startsWith("transfer-") ? arrivalMeta?.[Number(id.slice(9))] : statusMeta?.[id])?.certainty === "reported";
  }

  const directory = useMemo(
    () => [
      ...SQUAD.map((p) => {
        const status = statuses[p.id] ?? "waiting";
        return {
          ...p,
          category: "2026",
          subtitle: [p.year + " year", p.hometown, p.chartName !== p.name && p.chartName].filter(Boolean).join(" · "),
          label: STATUS_META[status].label,
          status,
          report: sources[p.id],
          plan: planSource(p.id, status, sources[p.id], portalPlans?.[p.id]),
        };
      }),
      ...SIGNEES.map((p) => ({
        ...p,
        category: "freshmen",
        number: "",
        chartName: "",
        subtitle: p.hometown,
        label: "Signed · Freshman",
        status: "" as Status | "",
        source: SIGNING,
        report: "",
      })),
      ...arrivals.map((p) => ({
        ...p,
        id: "transfer-" + p.id,
        category: "transfers",
        number: "",
        chartName: "",
        subtitle: "From " + p.school,
        label: p.stage + (isReported("transfer-" + p.id) ? " · Reported" : ""),
        status: "" as Status | "",
        report: "",
      })),
    ],
    [arrivals, arrivalMeta, portalPlans, sources, statusMeta, statuses],
  );

  const isFiltered = Boolean(query.trim() || scope !== "all" || rosterPosition);
  const matches = useMemo(() => {
    const needle = query.trim().toLowerCase();
    return directory.filter(
      (p) =>
        (!rosterPosition || room(p.position) === rosterPosition) &&
        (scope === "all" ||
          scope === p.category ||
          scope === p.status ||
          (scope === "confirmed" && (p.status === "back" || p.category !== "2026"))) &&
        [p.name, p.position, p.number, p.subtitle, p.label].join(" ").toLowerCase().includes(needle),
    );
  }, [directory, query, rosterPosition, scope]);

  const showDesktopPrompt = !isMobile && !isFiltered && !showAllRoster;
  const visibleRoster = showDesktopPrompt ? [] : isFiltered || showAllRoster ? matches : matches.slice(0, 24);

  function goToTab(tab: DashboardTab) {
    setMobileTab(tab);
    onSectionSelect?.(tab);
    if (!isMobile) {
      document.getElementById(`section-${tab}`)?.scrollIntoView({ behavior: "smooth", block: "start" });
    }
  }

  function focusRoom(position: PositionCode) {
    setRosterPosition(position);
    setScope("all");
    setShowAllRoster(true);
    setMobileTab("roster");
    onSectionSelect?.("roster");
    if (!isMobile) {
      document.getElementById("section-roster")?.scrollIntoView({ behavior: "smooth", block: "start" });
    }
  }

  return (
    <div className={styles.dashboard}>
      <section className={styles.commandBand} aria-label="Roster status summary">
        <div className={styles.commandHead}>
          <div>
            <h1>Washington 2027 portal tracker</h1>
            <p className={styles.updated}>{updatedLabel}</p>
          </div>
          <button type="button" className={styles.primaryCta} onClick={onOpenField}>
            Open interactive depth chart
          </button>
        </div>

        <div className={styles.telemetryStrip} role="group" aria-label="Key program metrics">
          <button type="button" className={styles.metricTile} onClick={onOpenField}>
            <span className={styles.metricLabel}>Starters back</span>
            <strong className={styles.metricValue}>{summary.returningStarters}</strong>
            <span className={styles.metricSub}>
              {summary.counts.back} of {summary.uniquePlayers} bowl players
            </span>
          </button>

          <button type="button" className={styles.metricTile} onClick={onOpenWaitingList}>
            <span className={styles.metricLabel}>Waiting</span>
            <strong className={`${styles.metricValue} ${styles.toneWaiting}`}>{summary.counts.waiting}</strong>
            <span className={styles.metricSub}>
              {summary.goneTotal} departed ({summary.counts.portal} portal)
            </span>
          </button>

          <button type="button" className={styles.metricTile} onClick={() => goToTab("portal")}>
            <span className={styles.metricLabel}>Portal net</span>
            <strong className={`${styles.metricValue} ${portal.net >= 0 ? styles.tonePositive : styles.tonePortal}`}>
              {portal.net > 0 ? `+${portal.net}` : portal.net}
            </strong>
            <span className={styles.metricSub}>
              {arrivals.length} in, {portal.outgoing.length} out
            </span>
          </button>

          <button type="button" className={styles.metricTile} onClick={() => goToTab("production")}>
            <span className={styles.metricLabel}>Returning snaps</span>
            <strong className={styles.metricValue}>{returningSnapPct}%</strong>
            <span className={styles.metricSub}>
              {formatStat(backListedSnaps)} of {formatStat(totalListedSnaps)} PFF
            </span>
          </button>
        </div>

        {includesReports && (
          <p className={styles.reportLine}>
            Totals include reported moves. Check each source link before treating a report as confirmed.
          </p>
        )}

        <nav className={styles.desktopJump} aria-label="Jump to dashboard section">
          <span className={styles.jumpLabel}>Jump to:</span>
          <a href="#portal" onClick={(e) => { e.preventDefault(); goToTab("portal"); }}>
            Transfer portal
          </a>
          <a href="#rooms" onClick={(e) => { e.preventDefault(); goToTab("rooms"); }}>
            Room health
          </a>
          <a href="#production" onClick={(e) => { e.preventDefault(); goToTab("production"); }}>
            Returning production
          </a>
          <a href="#roster" onClick={(e) => { e.preventDefault(); goToTab("roster"); }}>
            Full roster ({directory.length})
          </a>
        </nav>

        <div className={`segmented ${styles.mobileTabs}`} role="tablist" aria-label="Dashboard sections">
          {(
            [
              ["portal", "Portal"],
              ["rooms", "Rooms"],
              ["production", "Production"],
              ["roster", "Roster"],
            ] as const
          ).map(([id, label]) => (
            <button
              key={id}
              type="button"
              role="tab"
              aria-selected={mobileTab === id}
              onClick={() => {
                setMobileTab(id);
                onSectionSelect?.(id);
              }}
            >
              {label}
            </button>
          ))}
        </div>
      </section>

      <section
        id="section-portal"
        className={`${styles.section}${mobileTab !== "portal" ? ` ${styles.sectionHiddenMobile}` : ""}`}
        aria-labelledby="portal-heading"
      >
        <div className={styles.sectionHead}>
          <div>
            <h2 id="portal-heading">Transfer portal activity</h2>
            <p className={styles.sectionDesc}>
              Incoming commitments and UW players reported or confirmed in the portal. Graduation and NFL draft departures are excluded from net balance.
            </p>
          </div>
          {onOpenTargets && (
            <button type="button" className={styles.headerLink} onClick={() => onOpenTargets()}>
              Browse portal targets →
            </button>
          )}
        </div>
        <PortalBoard
          key={session?.role === "targets" ? "public" : session?.name ?? "public"}
          embedded
          portalPlans={portalPlans}
          sources={sources}
          statusMeta={statusMeta}
          arrivalMeta={arrivalMeta}
          statuses={statuses}
          arrivals={arrivals}
          save={session && session.role !== "targets" ? save : undefined}
          onStats={(id) => (PLAYER_BY_ID.has(id) ? onStats(id) : onEdit(id))}
        />
      </section>

      <section
        id="section-rooms"
        className={`${styles.section}${mobileTab !== "rooms" ? ` ${styles.sectionHiddenMobile}` : ""}`}
        aria-labelledby="rooms-heading"
      >
        <div className={styles.sectionHead}>
          <div>
            <h2 id="rooms-heading">Position room health</h2>
            <p className={styles.sectionDesc}>
              Each 2026 player counts once. Select any room to filter the directory below.
            </p>
          </div>
          <button type="button" className={styles.headerLink} onClick={() => onOpenProjectedUnit("offense")}>
            Open 2027 projected field →
          </button>
        </div>
        <div className={styles.roomGrid}>
          {rooms.map((r) => {
            const total = Math.max(1, r.back + r.waiting + r.gone);
            const backPct = (r.back / total) * 100;
            const waitingPct = (r.waiting / total) * 100;
            const gonePct = (r.gone / total) * 100;

            const targetInfo = targetStatsByRoom.get(r.position);

            return (
              <div key={r.position} className={`${styles.roomCardWrap} ${styles[`need-${r.needLevel}`]}`}>
                <button
                  type="button"
                  className={styles.roomCardBtn}
                  onClick={() => focusRoom(r.position)}
                >
                  <div className={styles.roomTop}>
                    <h3>{r.position}</h3>
                    <span className={`${styles.roomStatus} ${styles[`status-${r.needLevel}`]}`}>
                      {NEED_LABEL[r.needLevel]}
                    </span>
                  </div>

                  <div className={styles.roomBar} aria-hidden="true">
                    <span className={styles.barBack} style={{ width: `${backPct}%` }} />
                    <span className={styles.barWaiting} style={{ width: `${waitingPct}%` }} />
                    <span className={styles.barGone} style={{ width: `${gonePct}%` }} />
                  </div>

                  <p className={styles.roomCounts}>
                    <span>{r.back} back</span>
                    <span>{r.waiting} wait</span>
                    <span className={r.gone > 0 ? styles.tonePortalText : undefined}>{r.gone} gone</span>
                    <span className={r.incoming > 0 ? styles.tonePositiveText : undefined}>
                      {r.incoming > 0 ? `+${r.incoming} in` : "0 in"}
                    </span>
                  </p>

                  <p className={styles.roomExp}>
                    {r.experienceUnit
                      ? `${formatStat(r.experienceBack)}/${formatStat(r.experienceGone)} ${r.experienceUnit}`
                      : "ST snaps n/a"}
                    {r.avgReturningPff != null ? ` · PFF ${r.avgReturningPff.toFixed(1)}` : ""}
                  </p>
                </button>
                {targetInfo && onOpenTargets && (
                  <button
                    type="button"
                    className={styles.roomTargetsLink}
                    onClick={() => onOpenTargets(targetInfo.firstTab)}
                  >
                    {targetInfo.count} targets ({targetInfo.entering} entering) →
                  </button>
                )}
              </div>
            );
          })}
        </div>
      </section>

      <section
        id="section-production"
        className={`${styles.section}${mobileTab !== "production" ? ` ${styles.sectionHiddenMobile}` : ""}`}
        aria-labelledby="production-heading"
      >
        <div className={styles.sectionHead}>
          <div>
            <h2 id="production-heading">Returning production</h2>
            <p className={styles.sectionDesc}>
              Each card shows returning 2026 production. Bars show totals by player status. Each player counts once per stat. Other covers production outside the bowl chart.
            </p>
          </div>
        </div>
        <div className={styles.unitStrip}>
          {summary.units.map((unitSummary) => {
            const targetTab = UNIT_TO_PROD_TAB[unitSummary.unit];
            const active = prodTab === targetTab;
            return (
              <button
                key={unitSummary.unit}
                type="button"
                aria-pressed={active}
                className={`${styles.unitRow}${active ? ` ${styles.unitRowActive}` : ""}`}
                onClick={() => setProdTab(targetTab)}
              >
                <strong>{UNIT_LABEL[unitSummary.unit]}</strong>
                <span>
                  {unitSummary.startersBack} {unitSummary.startersBack === 1 ? "starter" : "starters"} back · {unitSummary.counts.back} back · {unitSummary.counts.waiting} waiting · {unitSummary.counts.graduating + unitSummary.counts.draft + unitSummary.counts.portal} gone
                </span>
              </button>
            );
          })}
        </div>
        <ProductionPanel
          panel={production}
          reported={reported}
          onStats={onStats}
          activeTab={prodTab}
          onTabChange={setProdTab}
          hideTabs
        />
      </section>

      <section
        id="section-roster"
        className={`${styles.section}${mobileTab !== "roster" ? ` ${styles.sectionHiddenMobile}` : ""}`}
        aria-labelledby="roster-heading"
      >
        <div className={styles.sectionHead}>
          <div>
            <h2 id="roster-heading">Full roster directory</h2>
            <p className={styles.sectionDesc}>
              {SQUAD.length} tracked from 2026, {SIGNEES.length} signed freshmen, and {arrivals.length} incoming {arrivals.length === 1 ? "transfer" : "transfers"}. Data follows{" "}
              <a href="https://gohuskies.com/sports/football/roster/2026" target="_blank" rel="noreferrer">
                UW Athletics
              </a>
              , the{" "}
              <a href={GUIDE} target="_blank" rel="noreferrer">
                bowl guide
              </a>
              , and the{" "}
              <a href={SIGNING} target="_blank" rel="noreferrer">
                2027 signing class
              </a>
              .
            </p>
          </div>
        </div>

        <div className={styles.rosterToolbar}>
          <input
            type="search"
            aria-label="Search full roster"
            placeholder="Search name, school, or hometown"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
          />
          <select aria-label="Roster group" value={scope} onChange={(e) => setScope(e.target.value)}>
            <option value="all">All players</option>
            <option value="confirmed">2027: Back, signed, or committed</option>
            <option value="2026">2026 roster</option>
            <option value="freshmen">Signed freshmen</option>
            <option value="transfers">Transfers in</option>
            {Object.entries(STATUS_META).map(([key, meta]) => (
              <option key={key} value={key}>
                {meta.label}
              </option>
            ))}
          </select>
          <select aria-label="Position group" value={rosterPosition} onChange={(e) => setRosterPosition(e.target.value)}>
            <option value="">All positions</option>
            {POSITIONS.map((p) => (
              <option key={p} value={p}>
                {p}
              </option>
            ))}
          </select>
          {isFiltered && (
            <button
              type="button"
              className="chip"
              onClick={() => {
                setQuery("");
                setScope("all");
                setRosterPosition("");
              }}
            >
              Clear filters
            </button>
          )}
        </div>

        {showDesktopPrompt ? (
          <div className={styles.rosterPrompt}>
            <span>Search above, click any position room, or browse the full {directory.length}-player directory.</span>
            <button type="button" className="chip active" onClick={() => setShowAllRoster(true)}>
              Browse all {directory.length} players
            </button>
          </div>
        ) : (
          <>
            <p className={styles.rosterMeta} role="status">
              Showing {visibleRoster.length} of {matches.length} matching players ({directory.length} total)
            </p>

            <div className={styles.rosterTable}>
              {!matches.length && (
                <p className={styles.rosterEmpty}>No players match the current filters.</p>
              )}
              {visibleRoster.map((p) => (
                <div key={p.id} className={styles.rosterItem}>
                  <div className={styles.rosterPos}>
                    <b>{p.position}</b>
                    {p.number && <span>#{p.number}</span>}
                  </div>
                  <div className={styles.rosterIdentity}>
                    {p.chartName ? (
                      <button type="button" className={styles.rosterNameBtn} onClick={() => onStats(p.id)}>
                        {p.name}
                      </button>
                    ) : (
                      <strong className={styles.rosterName}>{p.name}</strong>
                    )}
                    <span className={styles.rosterSub}>{p.subtitle}</span>
                    <span className={styles.rosterLinks}>
                      <a href={p.source} target="_blank" rel="noreferrer">
                        {p.category === "2026" ? "UW roster" : "Announcement"} ↗
                      </a>
                      {(p.report || (p.category === "2026" && statusMeta?.[p.id]?.citations?.length)) && (
                        <>
                          {" · "}
                          <SourceReceipt meta={p.category === "2026" ? statusMeta?.[p.id] : null} fallbackUrl={p.report} compact />
                        </>
                      )}
                      {p.chartName && !p.report && (
                        PLAYER_BY_ID.get(p.id)?.initialStatus === p.status ? (
                          <>
                            {" · "}
                            <a href={SNAPSHOT} target="_blank" rel="noreferrer">
                              Dec 18 snapshot ↗
                            </a>
                          </>
                        ) : (
                          " · Legacy edit"
                        )
                      )}
                      {"plan" in p && p.plan && (
                        <>
                          {" · "}
                          <a href={p.plan} target="_blank" rel="noreferrer">
                            Reported portal plans ↗
                          </a>
                        </>
                      )}
                    </span>
                  </div>
                  <div className={styles.rosterAction}>
                    {session && session.role !== "targets" && p.status ? (
                      <button
                        type="button"
                        className={`badge status-${p.status}`}
                        aria-label={`Edit status for ${p.name}`}
                        onClick={() => onEdit(p.id)}
                      >
                        {p.label}
                      </button>
                    ) : (
                      <span className={`${styles.rosterState} ${p.status ? `status-${p.status}` : styles.stateOther}`}>
                        {p.label}
                      </span>
                    )}
                  </div>
                </div>
              ))}
            </div>

            {!isFiltered && matches.length > 24 && (
              <div className={styles.rosterMore}>
                <button type="button" className="chip" onClick={() => setShowAllRoster(!showAllRoster)}>
                  {showAllRoster ? "Collapse directory" : `Show all ${matches.length} players`}
                </button>
              </div>
            )}
          </>
        )}
      </section>
    </div>
  );
}
