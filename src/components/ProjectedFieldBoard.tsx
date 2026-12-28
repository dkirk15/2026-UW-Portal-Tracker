"use client";

import { useEffect, useMemo, useState } from "react";
import type { Arrival } from "@/lib/portal";
import { project, type Candidate } from "@/lib/projection";
import { summarizeProjectedUnit, type PositionCode } from "@/lib/roomHealth";
import { PLAYER_BY_ID } from "@/lib/roster";
import { formatPffGrade, pffGradeFor, snapCount } from "@/lib/snaps";
import type { EvidenceMeta } from "@/lib/sources";
import { SIGNEES, SQUAD_BY_ID } from "@/lib/squad";
import type { StatusMap, Unit } from "@/lib/types";
import styles from "./ProjectedFieldBoard.module.css";

type FieldSpot = {
  key: string;
  group: string;
  label: string;
  fullName: string;
  place: string;
  positionRoom: PositionCode;
};

const OFFENSE_SPOTS: FieldSpot[] = [
  { key: "wr-x", group: "WR1", label: "WR", fullName: "Wide Receiver (X)", place: "wr-x", positionRoom: "WR" },
  { key: "wr-slot", group: "WR2", label: "WR", fullName: "Slot Receiver", place: "wr-slot", positionRoom: "WR" },
  { key: "wr-z", group: "WR3", label: "WR", fullName: "Wide Receiver (Z)", place: "wr-z", positionRoom: "WR" },
  { key: "te", group: "TE", label: "TE", fullName: "Tight End", place: "te", positionRoom: "TE" },
  { key: "lt", group: "LT", label: "LT", fullName: "Left Tackle", place: "lt", positionRoom: "OL" },
  { key: "lg", group: "LG", label: "LG", fullName: "Left Guard", place: "lg", positionRoom: "OL" },
  { key: "c", group: "C", label: "C", fullName: "Center", place: "c", positionRoom: "OL" },
  { key: "rg", group: "RG", label: "RG", fullName: "Right Guard", place: "rg", positionRoom: "OL" },
  { key: "rt", group: "RT", label: "RT", fullName: "Right Tackle", place: "rt", positionRoom: "OL" },
  { key: "qb", group: "QB", label: "QB", fullName: "Quarterback", place: "qb", positionRoom: "QB" },
  { key: "rb", group: "RB", label: "RB", fullName: "Running Back", place: "rb", positionRoom: "RB" },
];

const DEFENSE_SPOTS: FieldSpot[] = [
  { key: "fs", group: "S1", label: "FS", fullName: "Free Safety", place: "fs", positionRoom: "S" },
  { key: "cb-l", group: "CB1", label: "CB", fullName: "Cornerback (Left)", place: "cb-l", positionRoom: "CB" },
  { key: "nickel", group: "NICKEL", label: "NB", fullName: "Nickelback", place: "nickel", positionRoom: "CB" },
  { key: "mike", group: "LB1", label: "LB", fullName: "Linebacker (Mike)", place: "mike", positionRoom: "LB" },
  { key: "will", group: "LB2", label: "LB", fullName: "Linebacker (Will)", place: "will", positionRoom: "LB" },
  { key: "ss", group: "S2", label: "SS", fullName: "Strong Safety", place: "ss", positionRoom: "S" },
  { key: "cb-r", group: "CB2", label: "CB", fullName: "Cornerback (Right)", place: "cb-r", positionRoom: "CB" },
  { key: "edge-l", group: "EDGE1", label: "EDGE", fullName: "Edge Rusher", place: "edge-l", positionRoom: "EDGE" },
  { key: "dt-l", group: "DT1", label: "DT", fullName: "Defensive Tackle", place: "dt-l", positionRoom: "DL" },
  { key: "dt-r", group: "DT2", label: "DT", fullName: "Defensive Tackle", place: "dt-r", positionRoom: "DL" },
  { key: "edge-r", group: "EDGE2", label: "EDGE", fullName: "Edge Rusher", place: "edge-r", positionRoom: "EDGE" },
];

const SPECIALIST_SPOTS: FieldSpot[] = [
  { key: "k", group: "FG", label: "K", fullName: "Placekicker", place: "st", positionRoom: "ST" },
  { key: "p", group: "P", label: "P", fullName: "Punter", place: "st", positionRoom: "ST" },
  { key: "ls", group: "LS", label: "LS", fullName: "Long Snapper", place: "st", positionRoom: "ST" },
];

const UNIT_POSITIONS = {
  offense: ["QB", "RB", "WR", "TE", "OL"] as const,
  defense: ["EDGE", "DL", "LB", "CB", "S"] as const,
  specialists: ["ST"] as const,
};

const SIGNEE_BY_ID = new Map(SIGNEES.map((player) => [player.id, player]));

type OriginKind = "back" | "waiting" | "transfer" | "freshman";

function candidateOrigin(candidate: Candidate, statuses: StatusMap): OriginKind {
  if (candidate.id.startsWith("transfer-")) return "transfer";
  if (SIGNEE_BY_ID.has(candidate.id)) return "freshman";
  return (statuses[candidate.id] ?? "waiting") === "back" ? "back" : "waiting";
}

function shortLastName(id: string, name: string): string {
  if (id === "dcb") return "COLMAN-BRUSA";
  const parts = name.replace(/\./g, "").trim().split(/\s+/);
  const suffix = parts.at(-1)?.toLowerCase() === "jr" ? " JR." : "";
  const core = suffix ? parts.at(-2) : parts.at(-1);
  return `${(core ?? name).toUpperCase()}${suffix}`;
}

export function ProjectedFieldBoard({
  statuses,
  arrivals,
  arrivalMeta,
  statusMeta,
  unitFilter,
  waiting,
  picks,
  onPickChange,
  onStats,
  onToggleWaiting,
  onResetPicks,
}: {
  statuses: StatusMap;
  arrivals: Arrival[];
  arrivalMeta?: Record<number, EvidenceMeta>;
  statusMeta?: Record<string, EvidenceMeta>;
  unitFilter: Unit | "all";
  waiting: boolean;
  picks: Record<string, string>;
  onPickChange: (group: string, candidateId: string) => void;
  onStats: (playerId: string) => void;
  onToggleWaiting: (next: boolean) => void;
  onResetPicks: () => void;
}) {
  const [activeSpot, setActiveSpot] = useState<FieldSpot | null>(null);
  const rooms = useMemo(() => project(statuses, arrivals, waiting, picks), [statuses, arrivals, waiting, picks]);
  const arrivalById = useMemo(() => new Map(arrivals.map((a) => [`transfer-${a.id}`, a])), [arrivals]);
  const spotDataByGroup = useMemo(() => {
    const map = new Map<string, (typeof rooms)[number]["spots"][number]>();
    for (const roomEntry of rooms) {
      for (const spot of roomEntry.spots) map.set(spot.group, spot);
    }
    return map;
  }, [rooms]);

  useEffect(() => {
    if (!activeSpot) return;
    function onKey(event: KeyboardEvent) {
      if (event.key === "Escape") setActiveSpot(null);
    }
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [activeSpot]);

  function isReported(id: string): boolean {
    if (id.startsWith("transfer-")) {
      return arrivalMeta?.[Number(id.slice(9))]?.certainty === "reported";
    }
    return statusMeta?.[id]?.certainty === "reported";
  }

  const customCount = Object.keys(picks).length;
  const activeData = activeSpot ? spotDataByGroup.get(activeSpot.group) : null;
  const showOffense = unitFilter === "all" || unitFilter === "offense";
  const showDefense = unitFilter === "all" || unitFilter === "defense";
  const showSpecialists = unitFilter === "all" || unitFilter === "specialists";

  const offenseSummary = useMemo(
    () => summarizeProjectedUnit(rooms, UNIT_POSITIONS.offense, statuses),
    [rooms, statuses],
  );
  const defenseSummary = useMemo(
    () => summarizeProjectedUnit(rooms, UNIT_POSITIONS.defense, statuses),
    [rooms, statuses],
  );
  const specialistSummary = useMemo(
    () => summarizeProjectedUnit(rooms, UNIT_POSITIONS.specialists, statuses),
    [rooms, statuses],
  );

  function renderSpot(spot: FieldSpot) {
    const data = spotDataByGroup.get(spot.group);
    const selected = data?.selected;
    const isCustom = Boolean(selected && picks[spot.group] === selected.id);
    if (!selected) {
      return (
        <div key={spot.key} className={`spot-node place-${spot.place}`}>
          <button
            type="button"
            className={styles.openCard}
            onClick={() => setActiveSpot(spot)}
            aria-label={`Choose starter for ${spot.fullName}`}
          >
            <span className={styles.openPos}>{spot.label}</span>
            <span className={styles.openTitle}>Open spot</span>
            <span className={styles.openAction}>Choose starter</span>
          </button>
        </div>
      );
    }

    const origin = candidateOrigin(selected, statuses);
    const squadInfo = SQUAD_BY_ID.get(selected.id);
    const arrival = arrivalById.get(selected.id);
    const signee = SIGNEE_BY_ID.get(selected.id);
    const reported = isReported(selected.id);
    const snaps = snapCount(selected.id);
    const grade = pffGradeFor(selected.id);

    const shieldText =
      origin === "transfer" ? "TR" : origin === "freshman" ? "FR" : squadInfo?.number || "0";
    const statusLabel =
      origin === "transfer"
        ? `${arrival?.stage ?? "Transfer"}${reported ? " · Rep." : ""}`
        : origin === "freshman"
          ? "Freshman"
          : origin === "back"
            ? "Back"
            : "Waiting";

    return (
      <div key={spot.key} className={`spot-node place-${spot.place}`}>
        <button
          type="button"
          className={`${styles.card} ${styles[`origin-${origin}`]}`}
          onClick={() => setActiveSpot(spot)}
          aria-label={`Projected ${spot.fullName}: ${selected.name}. Click to swap candidate.`}
        >
          <span className={styles.cardHead}>
            <b className={styles.cardPos}>{spot.label}</b>
            <span className={`${styles.shield} ${styles[`shield-${origin}`]}`} aria-hidden="true">
              {shieldText}
            </span>
          </span>
          <span className={styles.cardName}>
            {shortLastName(selected.id, selected.name)}
            {reported && origin === "back" && <small>Reported</small>}
          </span>
          <span className={styles.cardMeta}>
            {origin === "transfer" && arrival ? (
              <span className={styles.metaLine}>From {arrival.school}</span>
            ) : origin === "freshman" && signee ? (
              <span className={styles.metaLine}>{signee.hometown || "2027 signee"}</span>
            ) : snaps != null || grade ? (
              <span className={styles.metaSplit}>
                {snaps != null && <b>{snaps.toLocaleString("en-US")} snp</b>}
                {grade && <b>{formatPffGrade(grade.overall)} pff</b>}
              </span>
            ) : (
              <span className={styles.metaLine}>{squadInfo?.year ? `${squadInfo.year} year` : "UW roster"}</span>
            )}
          </span>
          <span className={`${styles.cardFooter} ${styles[`footer-${origin}`]}`}>
            {isCustom ? `Custom · ${statusLabel}` : statusLabel}
          </span>
        </button>
      </div>
    );
  }

  function renderBench(unitPositions: readonly PositionCode[], label: string) {
    const unitRooms = rooms.filter((r) => unitPositions.includes(r.position));
    const reserves = unitRooms.flatMap((r) => r.reserves.map((candidate) => ({ room: r.position, candidate })));
    if (!reserves.length) return null;
    return (
      <details className={styles.bench}>
        <summary>
          {label} bench and depth ({reserves.length})
        </summary>
        <div className={styles.benchGrid}>
          {reserves.map(({ room: roomCode, candidate }) => {
            const origin = candidateOrigin(candidate, statuses);
            const hasStats = PLAYER_BY_ID.has(candidate.id);
            const reported = isReported(candidate.id);
            return (
              <div key={candidate.id} className={styles.benchItem}>
                <div>
                  <span className={styles.benchPos}>{roomCode}</span>
                  {hasStats ? (
                    <button type="button" className={styles.benchNameBtn} onClick={() => onStats(candidate.id)}>
                      {candidate.name}
                    </button>
                  ) : (
                    <strong className={styles.benchName}>{candidate.name}</strong>
                  )}
                </div>
                <span className={`${styles.benchTag} ${styles[`tag-${origin}`]}`}>
                  {candidate.label}
                  {reported ? " · Reported" : ""}
                </span>
              </div>
            );
          })}
        </div>
      </details>
    );
  }

  function renderUnitHeader(title: string, stats: ReturnType<typeof summarizeProjectedUnit>) {
    const items = [
      `${stats.returners} returning`,
      stats.waitingCount > 0 ? `${stats.waitingCount} waiting` : "",
      `${stats.transfers} transfer${stats.transfers === 1 ? "" : "s"}`,
      `${stats.freshmen} freshm${stats.freshmen === 1 ? "an" : "en"}`,
      stats.openSpots > 0 ? `${stats.openSpots} open` : "",
      stats.returningSnaps > 0 ? `${stats.returningSnaps.toLocaleString("en-US")} snaps back` : "",
    ].filter(Boolean);
    return (
      <header className={`formation-head ${styles.unitHead}`}>
        <h2>{title}</h2>
        <p className={styles.unitTelemetry}>{items.join(" · ")}</p>
      </header>
    );
  }

  return (
    <div className={styles.wrapper}>
      <div className={styles.controlsNote}>
        <p>
          Returning players promote by 2026 bowl chart order. Click any position on the field to test transfers, freshmen, or backups privately.
        </p>
        <div className={styles.controlActions}>
          <label className={styles.switchLabel}>
            <input type="checkbox" checked={waiting} onChange={(e) => onToggleWaiting(e.target.checked)} />
            <span>Include Waiting players</span>
          </label>
          {(customCount > 0 || waiting) && (
            <button type="button" className="chip" onClick={onResetPicks}>
              Reset picks{customCount > 0 ? ` (${customCount})` : ""}
            </button>
          )}
        </div>
      </div>

      <div className="formation-board">
        {showOffense && (
          <section className={`formation-field offense-field ${styles.field}`}>
            {renderUnitHeader("Projected Offense", offenseSummary)}
            <div className="formation-canvas">{OFFENSE_SPOTS.map(renderSpot)}</div>
            {renderBench(UNIT_POSITIONS.offense, "Offense")}
          </section>
        )}

        {showDefense && (
          <section className={`formation-field defense-field ${styles.field}`}>
            {renderUnitHeader("Projected Defense", defenseSummary)}
            <div className="formation-canvas">{DEFENSE_SPOTS.map(renderSpot)}</div>
            {renderBench(UNIT_POSITIONS.defense, "Defense")}
          </section>
        )}

        {showSpecialists && (
          <section className={`formation-field specialists-field ${styles.field}`}>
            {renderUnitHeader("Projected Specialists", specialistSummary)}
            <div className={styles.specialistGrid}>{SPECIALIST_SPOTS.map(renderSpot)}</div>
            {renderBench(UNIT_POSITIONS.specialists, "Specialists")}
          </section>
        )}
      </div>

      {activeSpot && activeData && (
        <div className="sheet-backdrop" onClick={() => setActiveSpot(null)}>
          <div
            className={`sheet ${styles.swapSheet}`}
            role="dialog"
            aria-modal="true"
            aria-labelledby="swap-spot-title"
            onClick={(event) => event.stopPropagation()}
          >
            <div className={styles.swapHead}>
              <h2 id="swap-spot-title">
                Projected {activeSpot.fullName} ({activeSpot.label})
              </h2>
              <button type="button" className={styles.closeBtn} onClick={() => setActiveSpot(null)} aria-label="Close">
                ×
              </button>
            </div>
            <p className={styles.swapHint}>
              Choices save privately in this browser session only and never alter the shared roster.
            </p>

            {activeData.selected && PLAYER_BY_ID.has(activeData.selected.id) && (
              <button
                type="button"
                className={styles.statsLink}
                onClick={() => {
                  const id = activeData.selected!.id;
                  setActiveSpot(null);
                  onStats(id);
                }}
              >
                View 2026 stats for {activeData.selected.name} →
              </button>
            )}

            <div className={styles.choiceList}>
              <button
                type="button"
                className={`${styles.choiceRow}${!picks[activeSpot.group] ? ` ${styles.choiceActive}` : ""}`}
                onClick={() => {
                  onPickChange(activeSpot.group, "");
                  setActiveSpot(null);
                }}
              >
                <div>
                  <strong>Automatic (depth chart order)</strong>
                  <span>Clears any custom selection for {activeSpot.label}</span>
                </div>
                {!picks[activeSpot.group] && <span className={styles.check}>Auto mode</span>}
              </button>

              {activeData.choices.map((candidate) => {
                const origin = candidateOrigin(candidate, statuses);
                const selectedNow = activeData.selected?.id === candidate.id;
                const snaps = snapCount(candidate.id);
                const grade = pffGradeFor(candidate.id);
                const reported = isReported(candidate.id);
                return (
                  <button
                    key={candidate.id}
                    type="button"
                    className={`${styles.choiceRow}${selectedNow ? ` ${styles.choiceActive}` : ""}`}
                    onClick={() => {
                      onPickChange(activeSpot.group, candidate.id);
                      setActiveSpot(null);
                    }}
                  >
                    <div>
                      <strong>
                        {candidate.name}
                        {reported ? " (Reported)" : ""}
                      </strong>
                      <span>
                        {[
                          candidate.label,
                          snaps != null ? `${snaps.toLocaleString("en-US")} snaps` : "",
                          grade ? `PFF ${formatPffGrade(grade.overall)}` : "",
                        ]
                          .filter(Boolean)
                          .join(" · ")}
                      </span>
                    </div>
                    <span className={`${styles.choiceOrigin} ${styles[`tag-${origin}`]}`}>
                      {selectedNow ? "Starter" : origin === "transfer" ? "Transfer" : origin === "freshman" ? "Freshman" : origin === "back" ? "Back" : "Waiting"}
                    </span>
                  </button>
                );
              })}

              {activeData.choices.length === 0 && (
                <p className={styles.swapHint}>
                  No eligible candidates yet. Try toggling Include Waiting players above.
                </p>
              )}
            </div>

            <button type="button" className="sheet-cancel" onClick={() => setActiveSpot(null)}>
              Cancel
            </button>
          </div>
        </div>
      )}
    </div>
  );
}
