"use client";

import { useEffect, useMemo, useState } from "react";
import type { Arrival } from "@/lib/portal";
import type { PositionCode, RoomHealth } from "@/lib/roomHealth";
import {
  formatHeightInches,
  isUwConnection,
  matchTargetToArrival,
  type PortalTarget,
  type TargetPositionBoard,
  type TargetsPayload,
  type TargetStatColumn,
} from "@/lib/targets";
import styles from "./PortalTargetsBoard.module.css";

const NEED_LABEL = {
  high: "High need",
  watch: "Monitor",
  stable: "Stable",
} as const;

type SortState = { key: string; dir: "asc" | "desc" };
type QuickFilter = "all" | "entering" | "uw";

function formatSyncedAt(iso: string | null): string | null {
  if (!iso) return null;
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return null;
  return `${new Intl.DateTimeFormat("en-US", {
    timeZone: "America/Los_Angeles",
    month: "short",
    day: "numeric",
    year: "numeric",
    hour: "numeric",
    minute: "2-digit",
  }).format(date)} PT`;
}

function formatStatCell(value: string | number | null | undefined, col: TargetStatColumn): string {
  if (value === null || value === undefined || value === "") return "—";
  if (typeof value === "number") return value.toLocaleString("en-US");
  return col.kind === "height" ? value : value;
}

function buildCompactPffBio(target: PortalTarget, statColumns: TargetStatColumn[]): string | null {
  const pff = target.pff;
  if (!pff) return null;
  const hasHeight = statColumns.some((c) => c.kind === "height");
  const hasWeight = statColumns.some((c) => c.kind === "weight");
  const hasSnaps = statColumns.some((c) => c.kind === "snaps");
  const parts: string[] = [];
  if (!hasHeight && pff.heightInches != null) {
    const formatted = formatHeightInches(pff.heightInches);
    if (formatted) parts.push(formatted);
  }
  if (!hasWeight && pff.weightLbs != null) {
    parts.push(`${pff.weightLbs}`);
  }
  if (!hasSnaps && pff.snaps != null) {
    parts.push(`${pff.snaps.toLocaleString("en-US")} snaps`);
  }
  return parts.length ? parts.join(" · ") : null;
}

function compareValues(a: PortalTarget, b: PortalTarget, sort: SortState): number {
  if (sort.key === "name") {
    const cmp = a.name.localeCompare(b.name);
    return sort.dir === "asc" ? cmp : -cmp;
  }

  if (sort.key === "pff") {
    const hasGradeA = a.pffGrade != null;
    const hasGradeB = b.pffGrade != null;
    if (hasGradeA || hasGradeB) {
      if (!hasGradeA) return 1;
      if (!hasGradeB) return -1;
      const diff = (a.pffGrade as number) - (b.pffGrade as number);
      if (diff !== 0) return sort.dir === "asc" ? diff : -diff;
    }
    const rankA = a.pff?.rank ?? null;
    const rankB = b.pff?.rank ?? null;
    if (rankA == null && rankB == null) return a.order - b.order;
    if (rankA == null) return 1;
    if (rankB == null) return -1;
    const diff = rankA - rankB;
    return sort.dir === "asc" ? diff : -diff;
  }

  const valA = a.stats[sort.key];
  const valB = b.stats[sort.key];
  const nullA = valA === null || valA === undefined || valA === "";
  const nullB = valB === null || valB === undefined || valB === "";
  if (nullA && nullB) return a.order - b.order;
  if (nullA) return 1;
  if (nullB) return -1;
  if (typeof valA === "number" && typeof valB === "number") {
    const diff = valA - valB;
    return sort.dir === "asc" ? diff : -diff;
  }
  const cmp = String(valA).localeCompare(String(valB));
  return sort.dir === "asc" ? cmp : -cmp;
}

export function PortalTargetsBoard({
  data,
  loading,
  error,
  arrivals,
  rooms,
  initialTab,
  onSelectTab,
  onOpenRoomRoster,
}: {
  data: TargetsPayload | null;
  loading: boolean;
  error: string | null;
  arrivals: Arrival[];
  rooms: RoomHealth[];
  initialTab?: string | null;
  onSelectTab?: (tab: string) => void;
  onOpenRoomRoster?: (position: PositionCode) => void;
}) {
  const boards = data?.boards ?? [];
  const [activeTab, setActiveTab] = useState<string>(initialTab ?? boards[0]?.tab ?? "");
  const [query, setQuery] = useState("");
  const [quickFilter, setQuickFilter] = useState<QuickFilter>("all");
  const [tierFilter, setTierFilter] = useState("all");
  const [sort, setSort] = useState<SortState | null>(null);

  const roomByPos = useMemo(() => new Map(rooms.map((r) => [r.position, r])), [rooms]);

  useEffect(() => {
    if (initialTab) {
      const matched = boards.find((b) => b.tab.toUpperCase() === initialTab.toUpperCase());
      if (matched) {
        if (matched.tab !== activeTab) {
          setActiveTab(matched.tab);
          setTierFilter("all");
          setSort(null);
        }
        return;
      }
    }
    if (boards.length && !boards.some((b) => b.tab === activeTab)) {
      setActiveTab(boards[0].tab);
      setTierFilter("all");
      setSort(null);
    }
  }, [initialTab, boards, activeTab]);

  const activeBoard: TargetPositionBoard | null = useMemo(
    () => boards.find((b) => b.tab === activeTab) ?? boards[0] ?? null,
    [boards, activeTab],
  );

  const totals = useMemo(() => {
    let total = 0;
    let entering = 0;
    let uwConnected = 0;
    let committed = 0;
    for (const board of boards) {
      for (const player of board.players) {
        total += 1;
        if (player.entering) entering += 1;
        if (isUwConnection(player.notes)) uwConnected += 1;
        if (matchTargetToArrival(player, arrivals)) committed += 1;
      }
    }
    return { total, entering, uwConnected, committed };
  }, [boards, arrivals]);

  const filteredByTier = useMemo(() => {
    if (!activeBoard) return [];
    const needle = query.trim().toLowerCase();
    const matches = activeBoard.players.filter((player) => {
      if (quickFilter === "entering" && !player.entering) return false;
      if (quickFilter === "uw" && !isUwConnection(player.notes)) return false;
      if (tierFilter !== "all" && player.tier !== tierFilter) return false;
      if (!needle) return true;
      return [player.name, player.team, player.notes, player.tier, player.portalStatus]
        .join(" ")
        .toLowerCase()
        .includes(needle);
    });

    const tierOrder = activeBoard.tiers.length
      ? activeBoard.tiers
      : [...new Set(matches.map((p) => p.tier))];

    return tierOrder
      .map((tier) => {
        const rows = matches.filter((p) => p.tier === tier);
        if (!rows.length) return null;
        const sorted = sort ? [...rows].sort((a, b) => compareValues(a, b, sort)) : rows;
        return {
          tier,
          rows: sorted,
          enteringCount: rows.filter((p) => p.entering).length,
        };
      })
      .filter((entry): entry is { tier: string; rows: PortalTarget[]; enteringCount: number } => Boolean(entry));
  }, [activeBoard, query, quickFilter, tierFilter, sort]);

  const hasGradeColumn = useMemo(
    () => Boolean(activeBoard?.players.some((p) => p.pffGrade != null)),
    [activeBoard],
  );

  function selectTab(tab: string) {
    setActiveTab(tab);
    setTierFilter("all");
    setSort(null);
    onSelectTab?.(tab);
  }

  function toggleSort(key: string, defaultDir: "asc" | "desc") {
    setSort((prev) => {
      if (!prev || prev.key !== key) return { key, dir: defaultDir };
      if (prev.dir === defaultDir) return { key, dir: defaultDir === "asc" ? "desc" : "asc" };
      return null;
    });
  }

  function sortIndicator(key: string): string {
    if (!sort || sort.key !== key) return "";
    return sort.dir === "asc" ? " ↑" : " ↓";
  }

  const activeRoom = activeBoard?.roomPosition ? roomByPos.get(activeBoard.roomPosition) ?? null : null;
  const isFiltered = Boolean(query.trim() || quickFilter !== "all" || tierFilter !== "all");
  const syncedLabel = formatSyncedAt(data?.syncedAt ?? null);

  if (loading && !data) {
    return <p className="banner">Loading portal targets...</p>;
  }
  if (error && !data) {
    return <p className="banner error">{error}</p>;
  }
  if (!data || !boards.length) {
    return (
      <div className={styles.targets}>
        <section className={styles.commandBand}>
          <div className={styles.commandHead}>
            <h1>Portal targets</h1>
          </div>
          <p className={styles.emptyState}>
            No target boards are available yet. Connect a shared Google Sheet in Editor tools to sync position boards.
          </p>
        </section>
      </div>
    );
  }

  return (
    <div className={styles.targets}>
      <section className={styles.commandBand} aria-label="Portal targets summary">
        <div className={styles.commandHead}>
          <div>
            <h1>Portal targets</h1>
            <p className={styles.subtitle}>
              {[
                data.attribution,
                syncedLabel ? (data.source === "seed" ? `Seed snapshot · ${syncedLabel}` : `Synced ${syncedLabel}`) : null,
                data.pffPendingTeams && data.pffPendingTeams > 0
                  ? `${data.pffPendingTeams} ${data.pffPendingTeams === 1 ? "team" : "teams"} queued for PFF enrichment on next sync`
                  : null,
              ]
                .filter(Boolean)
                .join(" · ")}
            </p>
          </div>
          {data.source === "seed" && <span className={styles.seedPill}>Seed preview</span>}
        </div>

        <div className={styles.telemetryStrip} role="group" aria-label="Target totals">
          <div className={styles.metricTile}>
            <span className={styles.metricLabel}>Total targets</span>
            <strong className={styles.metricValue}>{totals.total}</strong>
            <span className={styles.metricSub}>
              {boards.length} {boards.length === 1 ? "position board" : "position boards"}
            </span>
          </div>
          <div className={styles.metricTile}>
            <span className={styles.metricLabel}>Entering portal</span>
            <strong className={`${styles.metricValue} ${styles.tonePortal}`}>{totals.entering}</strong>
            <span className={styles.metricSub}>Marked entering on sheet</span>
          </div>
          <div className={styles.metricTile}>
            <span className={styles.metricLabel}>UW connections</span>
            <strong className={`${styles.metricValue} ${styles.toneGold}`}>{totals.uwConnected}</strong>
            <span className={styles.metricSub}>Offers, follows, or intel</span>
          </div>
          <div className={styles.metricTile}>
            <span className={styles.metricLabel}>Committed to UW</span>
            <strong className={`${styles.metricValue} ${styles.tonePositive}`}>{totals.committed}</strong>
            <span className={styles.metricSub}>Matched to Incoming Transfers</span>
          </div>
        </div>
      </section>

      <div className={styles.positionBar} role="tablist" aria-label="Target position boards">
        {boards.map((board) => {
          const room = board.roomPosition ? roomByPos.get(board.roomPosition) : null;
          const active = board.tab === activeBoard?.tab;
          return (
            <button
              key={board.tab}
              type="button"
              role="tab"
              aria-selected={active}
              className={`${styles.posTab}${active ? ` ${styles.posTabActive}` : ""}`}
              onClick={() => selectTab(board.tab)}
            >
              {room && (
                <span
                  className={`${styles.needDot} ${styles[`dot-${room.needLevel}`]}`}
                  aria-hidden="true"
                  title={`UW ${room.position} room: ${NEED_LABEL[room.needLevel]}`}
                />
              )}
              <span>{board.label}</span>
              <span className={styles.posCount}>{board.players.length}</span>
            </button>
          );
        })}
      </div>

      {activeRoom && (
        <div className={styles.roomContext}>
          <div className={styles.roomContextInfo}>
            <strong>UW {activeRoom.position} room</strong>
            <span className={`${styles.needBadge} ${styles[`need-${activeRoom.needLevel}`]}`}>
              {NEED_LABEL[activeRoom.needLevel]}
            </span>
            <span>
              {activeRoom.back} back · {activeRoom.waiting} waiting · {activeRoom.gone} gone · +{activeRoom.incoming} in
            </span>
          </div>
          {onOpenRoomRoster && (
            <button
              type="button"
              className={styles.roomLink}
              onClick={() => onOpenRoomRoster(activeRoom.position)}
            >
              View UW {activeRoom.position} room →
            </button>
          )}
        </div>
      )}

      {activeBoard && (
        <>
          <div className={styles.toolbar}>
            <input
              type="search"
              aria-label={`Search ${activeBoard.label} targets`}
              placeholder="Search player, school, or notes"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
            />
            <div className={styles.chipGroup} role="group" aria-label="Target quick filters">
              {(
                [
                  ["all", "All"],
                  ["entering", "Entering only"],
                  ["uw", "UW connections"],
                ] as const
              ).map(([id, label]) => (
                <button
                  key={id}
                  type="button"
                  aria-pressed={quickFilter === id}
                  className={`${styles.filterChip}${quickFilter === id ? ` ${styles.filterChipActive}` : ""}`}
                  onClick={() => setQuickFilter(id)}
                >
                  {label}
                </button>
              ))}
            </div>
            {activeBoard.tiers.length > 1 && (
              <select
                aria-label="Tier filter"
                value={tierFilter}
                onChange={(e) => setTierFilter(e.target.value)}
              >
                <option value="all">All tiers</option>
                {activeBoard.tiers.map((tier) => (
                  <option key={tier} value={tier}>
                    {tier}
                  </option>
                ))}
              </select>
            )}
            {isFiltered && (
              <button
                type="button"
                className="chip"
                onClick={() => {
                  setQuery("");
                  setQuickFilter("all");
                  setTierFilter("all");
                }}
              >
                Clear
              </button>
            )}
          </div>

          {!filteredByTier.length ? (
            <p className={styles.emptyState}>No {activeBoard.label} targets match the current filters.</p>
          ) : (
            <div className={styles.tierList}>
              {filteredByTier.map(({ tier, rows, enteringCount }) => (
                <section key={tier} className={styles.tierCard} aria-label={`${activeBoard.label} ${tier}`}>
                  <div className={styles.tierHead}>
                    <h2>{tier}</h2>
                    <span className={styles.tierMeta}>
                      {rows.length} {rows.length === 1 ? "player" : "players"}
                      {enteringCount > 0 ? ` · ${enteringCount} entering` : ""}
                    </span>
                  </div>
                  <div className={styles.tableWrap}>
                    <table className={styles.table}>
                      <thead>
                        <tr>
                          <th scope="col" className={styles.stickyCol}>
                            <button
                              type="button"
                              className={`${styles.sortBtn}${sort?.key === "name" ? ` ${styles.sortBtnActive}` : ""}`}
                              onClick={() => toggleSort("name", "asc")}
                            >
                              Player{sortIndicator("name")}
                            </button>
                          </th>
                          <th scope="col">
                            <button
                              type="button"
                              className={`${styles.sortBtn}${sort?.key === "pff" ? ` ${styles.sortBtnActive}` : ""}`}
                              onClick={() => toggleSort("pff", hasGradeColumn ? "desc" : "asc")}
                            >
                              PFF{sortIndicator("pff")}
                            </button>
                          </th>
                          {activeBoard.statColumns.map((col) => (
                            <th key={col.key} scope="col" className={col.numeric ? styles.numCol : undefined}>
                              <button
                                type="button"
                                className={`${styles.sortBtn}${sort?.key === col.key ? ` ${styles.sortBtnActive}` : ""}`}
                                onClick={() => toggleSort(col.key, col.numeric ? "desc" : "asc")}
                              >
                                {col.label}
                                {sortIndicator(col.key)}
                              </button>
                            </th>
                          ))}
                        </tr>
                      </thead>
                      <tbody>
                        {rows.map((player) => {
                          const arrival = matchTargetToArrival(player, arrivals);
                          const pffBio = buildCompactPffBio(player, activeBoard.statColumns);
                          const uwNote = isUwConnection(player.notes);
                          const hasRank = player.pff?.rank != null;
                          return (
                            <tr key={player.id} className={arrival ? styles.rowArrival : undefined}>
                              <td className={styles.stickyCol}>
                                <div className={styles.playerCell}>
                                  <div className={styles.playerTop}>
                                    <span className={styles.playerName}>{player.name}</span>
                                    <span className={styles.teamName}>{player.team}</span>
                                  </div>
                                  {pffBio && <span className={styles.pffBio}>{pffBio}</span>}
                                  {(arrival || player.entering || player.portalStatus || player.notes) && (
                                    <div className={styles.tagRow}>
                                      {arrival && (
                                        <a
                                          href={arrival.source}
                                          target="_blank"
                                          rel="noreferrer"
                                          className={styles.arrivalBadge}
                                        >
                                          {arrival.stage === "Committed"
                                            ? "Committed to UW"
                                            : `${arrival.stage} · UW`}{" "}
                                          ↗
                                        </a>
                                      )}
                                      {player.entering && !arrival && (
                                        <span className={styles.enteringBadge}>Entering</span>
                                      )}
                                      {!arrival && !player.entering && player.portalStatus && (
                                        <span className={styles.noteTag}>{player.portalStatus}</span>
                                      )}
                                      {player.notes && (
                                        <span className={`${styles.noteTag}${uwNote ? ` ${styles.noteTagUw}` : ""}`}>
                                          {player.notes}
                                        </span>
                                      )}
                                    </div>
                                  )}
                                </div>
                              </td>
                              <td className={styles.pffCell}>
                                {player.pffGrade != null || player.pff ? (
                                  <div className={styles.pffStack}>
                                    {player.pffGrade != null && (
                                      <span className={styles.pffGrade}>{player.pffGrade.toFixed(1)}</span>
                                    )}
                                    {player.pff && hasRank ? (
                                      <a
                                        href={player.pff.url}
                                        target="_blank"
                                        rel="noreferrer"
                                        className={styles.pffRankLink}
                                        title={`View ${player.pff.matchedName} on PFF`}
                                      >
                                        #{player.pff.rank}
                                        {player.pff.total != null ? `/${player.pff.total}` : ""} ↗
                                      </a>
                                    ) : player.pff ? (
                                      <a
                                        href={player.pff.url}
                                        target="_blank"
                                        rel="noreferrer"
                                        className={styles.pffUnranked}
                                      >
                                        Unranked ↗
                                      </a>
                                    ) : null}
                                  </div>
                                ) : (
                                  <span className={styles.emptyCell}>—</span>
                                )}
                              </td>
                              {activeBoard.statColumns.map((col) => {
                                const val = player.stats[col.key];
                                const empty = val === null || val === undefined || val === "";
                                return (
                                  <td
                                    key={col.key}
                                    className={`${col.numeric ? styles.numCell : ""}${empty ? ` ${styles.emptyCell}` : ""}`}
                                  >
                                    {formatStatCell(val, col)}
                                  </td>
                                );
                              })}
                            </tr>
                          );
                        })}
                      </tbody>
                    </table>
                  </div>
                </section>
              ))}
            </div>
          )}
        </>
      )}
    </div>
  );
}
