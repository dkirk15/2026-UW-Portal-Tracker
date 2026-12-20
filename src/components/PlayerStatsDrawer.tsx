"use client";

import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import { STATUS_META } from "@/lib/statusMeta";
import { StatusPicker } from "@/components/StatusPicker";
import { SourceReceipt } from "@/components/SourceReceipt";
import { depthSlidesFor, PLAYER_BY_ID } from "@/lib/roster";
import { formatStat, isOffensiveStats, statsFor, visibleDefenseStats } from "@/lib/stats";
import { formatPffGrade, pffGradeFor, pffRankFull, snapsFor } from "@/lib/snaps";
import { roleLabel } from "@/lib/summary";
import type { EvidenceMeta } from "@/lib/sources";
import type { Appearance, Status, StatusMap, Unit } from "@/lib/types";

const JERSEY_TYPOS: Record<string, string> = {
  "justin-hylkema": "The bowl depth chart printed #7 after a column wrap; the official 2026 roster lists #70.",
  "jeron-jones": "The bowl depth chart printed #2 at cornerback after a column wrap; the official 2026 roster lists #24.",
  "elias-johnson": "The bowl depth chart printed #2 after a column wrap; the official 2026 roster lists #26.",
};

function displayPlayerName(playerId: string, fallback: string): string {
  return playerId === "dcb" ? "Derek Colman-Brusa (+ DCB)" : fallback;
}

function shortSurname(playerId: string, name: string): string {
  if (playerId === "dcb") return "Colman-Brusa";
  const parts = name.replace(/\./g, "").trim().split(/\s+/);
  const suffix = parts.at(-1)?.toLowerCase() === "jr" ? " Jr." : "";
  const core = suffix ? parts.at(-2) : parts.at(-1);
  return `${core ?? name}${suffix}`;
}

function compactRoleTag(appearance: Appearance): string {
  if (appearance.role === "co-starter") return "OR";
  if (appearance.role === "starter") return "Starter";
  if (appearance.role === "note") return "Note";
  return "Backup";
}

export function PlayerStatsDrawer({
  playerId,
  unit,
  group,
  statuses,
  sources,
  statusMeta,
  savingId,
  onStatus,
  onClose,
}: {
  playerId: string;
  unit?: Unit;
  group?: string;
  statuses: StatusMap;
  sources?: Record<string, string>;
  statusMeta?: Record<string, EvidenceMeta>;
  savingId: string | null;
  onStatus?: (playerId: string, status: Status) => void;
  onClose: () => void;
}) {
  const { slides, initialIndex, groupLabel } = useMemo(
    () => depthSlidesFor(playerId, unit && group ? { unit, group } : undefined),
    [playerId, unit, group],
  );

  const fallbackPlayer = PLAYER_BY_ID.get(playerId);
  const hasSlides = slides.length > 0;
  const totalSlides = hasSlides ? slides.length : fallbackPlayer ? 1 : 0;

  const [activeIndex, setActiveIndex] = useState(initialIndex);
  const carouselRef = useRef<HTMLDivElement | null>(null);
  const tabRefs = useRef<Array<HTMLButtonElement | null>>([]);
  const rafRef = useRef<number | null>(null);

  useEffect(() => {
    setActiveIndex(initialIndex);
  }, [initialIndex, playerId, unit, group]);

  useLayoutEffect(() => {
    const el = carouselRef.current;
    if (!el || slides.length <= 1) return;
    el.scrollLeft = initialIndex * el.clientWidth;
  }, [initialIndex, playerId, unit, group, slides.length]);

  useEffect(() => {
    const el = carouselRef.current;
    if (!el || slides.length <= 1) return;
    const align = () => {
      el.scrollLeft = activeIndex * el.clientWidth;
    };
    window.addEventListener("resize", align);
    let observer: ResizeObserver | null = null;
    if (typeof ResizeObserver !== "undefined") {
      observer = new ResizeObserver(align);
      observer.observe(el);
    }
    return () => {
      window.removeEventListener("resize", align);
      observer?.disconnect();
    };
  }, [activeIndex, slides.length]);

  useEffect(() => {
    if (slides.length <= 1) return;
    tabRefs.current[activeIndex]?.scrollIntoView({
      behavior: "smooth",
      inline: "nearest",
      block: "nearest",
    });
  }, [activeIndex, slides.length]);

  const goTo = useCallback(
    (index: number) => {
      if (slides.length <= 1) return;
      const next = Math.max(0, Math.min(slides.length - 1, index));
      setActiveIndex(next);
      const el = carouselRef.current;
      if (el) {
        el.scrollTo({ left: next * el.clientWidth, behavior: "smooth" });
      }
    },
    [slides.length],
  );

  useEffect(() => {
    if (slides.length <= 1) return;
    const onKey = (event: KeyboardEvent) => {
      const target = event.target as HTMLElement | null;
      if (target && ["INPUT", "SELECT", "TEXTAREA"].includes(target.tagName)) return;
      if (event.key === "ArrowLeft") {
        event.preventDefault();
        goTo(activeIndex - 1);
      } else if (event.key === "ArrowRight") {
        event.preventDefault();
        goTo(activeIndex + 1);
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [activeIndex, goTo, slides.length]);

  useEffect(() => {
    return () => {
      if (rafRef.current !== null) cancelAnimationFrame(rafRef.current);
    };
  }, []);

  const handleScroll = () => {
    if (rafRef.current !== null) return;
    rafRef.current = requestAnimationFrame(() => {
      rafRef.current = null;
      const el = carouselRef.current;
      if (!el || el.clientWidth <= 0) return;
      const next = Math.max(0, Math.min(slides.length - 1, Math.round(el.scrollLeft / el.clientWidth)));
      setActiveIndex((current) => (current === next ? current : next));
    });
  };

  if (totalSlides === 0) return null;

  const activeSlide = hasSlides ? slides[Math.min(activeIndex, slides.length - 1)] : null;
  const activePlayerId = activeSlide?.playerId ?? playerId;
  const activePlayer = PLAYER_BY_ID.get(activePlayerId);
  const activeDisplayName = displayPlayerName(activePlayerId, activePlayer?.name ?? activePlayerId);
  const roleParts: string[] = [];
  if (activeSlide?.number) roleParts.push(`#${activeSlide.number}`);
  if (activeSlide) roleParts.push(roleLabel(activeSlide.role, activeSlide.orAfter));
  if (slides.length > 1) {
    roleParts.push(`${activeIndex + 1} of ${slides.length}`);
    roleParts.push("Swipe ↔");
  }

  return (
    <div className="sheet-backdrop" onClick={onClose}>
      <div
        className="sheet stats-sheet"
        role="dialog"
        aria-modal="true"
        aria-labelledby="stats-title"
        onClick={(event) => event.stopPropagation()}
      >
        <div className="stats-sticky">
          <div className="stats-sticky-top">
            <div>
              <p className="sheet-kicker">
                {groupLabel ? `${groupLabel} · 2026 season stats` : "2026 season stats"}
              </p>
              <h2 id="stats-title">{activeDisplayName}</h2>
              {roleParts.length > 0 ? <p className="stats-role-meta">{roleParts.join(" · ")}</p> : null}
            </div>
            <button type="button" className="stats-close" onClick={onClose} aria-label="Close stats">
              ×
            </button>
          </div>
          {slides.length > 1 ? (
            <div className="stats-depth-bar">
              <button
                type="button"
                className="stats-depth-nav"
                disabled={activeIndex === 0}
                onClick={() => goTo(activeIndex - 1)}
                aria-label="Previous player"
              >
                ‹
              </button>
              <div className="stats-depth-tabs" role="tablist" aria-label={`${groupLabel} depth chart`}>
                {slides.map((slide, index) => {
                  const slidePlayer = PLAYER_BY_ID.get(slide.playerId);
                  const slideStatus = statuses[slide.playerId] ?? "waiting";
                  const selected = index === activeIndex;
                  return (
                    <button
                      key={slide.id}
                      ref={(node) => {
                        tabRefs.current[index] = node;
                      }}
                      type="button"
                      role="tab"
                      aria-selected={selected}
                      className={`stats-depth-tab${selected ? " active" : ""}`}
                      onClick={() => goTo(index)}
                    >
                      <span className={`stats-depth-dot status-${slideStatus}`} aria-hidden="true" />
                      <span>
                        {slide.number ? `#${slide.number} ` : ""}
                        {shortSurname(slide.playerId, slidePlayer?.name ?? slide.playerId)}
                      </span>
                      <i className="stats-depth-role">{compactRoleTag(slide)}</i>
                    </button>
                  );
                })}
              </div>
              <button
                type="button"
                className="stats-depth-nav"
                disabled={activeIndex === slides.length - 1}
                onClick={() => goTo(activeIndex + 1)}
                aria-label="Next player"
              >
                ›
              </button>
            </div>
          ) : null}
        </div>

        {slides.length > 1 ? (
          <div className="stats-carousel" ref={carouselRef} onScroll={handleScroll}>
            {slides.map((slide) => (
              <div key={slide.id} className="stats-slide">
                <PlayerSlideBody
                  playerId={slide.playerId}
                  status={statuses[slide.playerId] ?? "waiting"}
                  saving={savingId === slide.playerId}
                  source={sources?.[slide.playerId]}
                  evidence={statusMeta?.[slide.playerId]}
                  onStatus={onStatus}
                />
              </div>
            ))}
          </div>
        ) : (
          <div className="stats-body">
            <PlayerSlideBody
              playerId={activePlayerId}
              status={statuses[activePlayerId] ?? "waiting"}
              saving={savingId === activePlayerId}
              source={sources?.[activePlayerId]}
              evidence={statusMeta?.[activePlayerId]}
              onStatus={onStatus}
            />
          </div>
        )}
      </div>
    </div>
  );
}

function PlayerSlideBody({
  playerId,
  status,
  saving,
  source,
  evidence,
  onStatus,
}: {
  playerId: string;
  status: Status;
  saving: boolean;
  source?: string;
  evidence?: EvidenceMeta | null;
  onStatus?: (playerId: string, status: Status) => void;
}) {
  const stats = statsFor(playerId);
  const snaps = snapsFor(playerId);
  const passing = stats?.offense?.passing;
  const rushing = stats?.offense?.rushing;
  const receiving = stats?.offense?.receiving;
  const offensive = isOffensiveStats(stats);
  const defense = visibleDefenseStats(stats);
  const special = stats?.special_teams;
  const position = stats?.position ?? "";
  const visibleNotes = (stats?.notes ?? []).filter(
    (note) =>
      !note.startsWith("Depth chart shows #") &&
      !(offensive && note.startsWith("Not listed in the official defensive leaders table")),
  );
  const hasProduction = Boolean(
    passing ||
      (rushing && (rushing.attempts > 0 || rushing.yards !== 0)) ||
      receiving ||
      (defense && defense.tackles_total > 0) ||
      special?.kicking ||
      special?.punting ||
      special?.kick_returns ||
      special?.punt_returns ||
      special?.kickoffs,
  );

  const receivingFirst = position === "WR" || position === "TE";
  const rushingFirst = position === "RB";

  if (!stats) {
    return <p className="sheet-copy">No verified 2026 stats are attached to this player.</p>;
  }

  return (
    <>
      {onStatus ? (
        <StatusPicker
          variant="drawer"
          value={status}
          disabled={saving}
          onPick={(nextStatus) => onStatus(playerId, nextStatus)}
        />
      ) : (
        <strong>{STATUS_META[status].label}</strong>
      )}
      {(source || evidence?.citations?.length) && <SourceReceipt meta={evidence} fallbackUrl={source} />}
      <p className="stats-gp">
        {stats.games_played} GP · {stats.games_started} GS
      </p>
      {PLAYER_BY_ID.get(playerId)?.note ? <p className="player-note">{PLAYER_BY_ID.get(playerId)?.note}</p> : null}
      {JERSEY_TYPOS[playerId] ? <p className="sheet-copy">{JERSEY_TYPOS[playerId]}</p> : null}
      {!hasProduction ? (
        <p className="sheet-copy">
          No box-score production stats recorded. Games played and started come from the official box scores.
        </p>
      ) : null}
      {receivingFirst && receiving ? <ReceivingBlock receiving={receiving} /> : null}
      {rushingFirst && rushing && (rushing.attempts > 0 || rushing.yards !== 0) ? <RushingBlock rushing={rushing} /> : null}
      {passing ? <PassingBlock passing={passing} /> : null}
      {!rushingFirst && rushing && (rushing.attempts > 0 || rushing.yards !== 0) ? <RushingBlock rushing={rushing} /> : null}
      {!receivingFirst && receiving ? <ReceivingBlock receiving={receiving} /> : null}
      {defense && defense.tackles_total > 0 ? (
        <StatBlock
          title="Defense"
          rows={[
            ["Tackles", `${formatStat(defense.tackles_total)} (${defense.tackles_solo} solo, ${defense.tackles_assisted} ast)`],
            ["TFL / Sacks", `${formatStat(defense.tfl)} / ${formatStat(defense.sacks)}`],
            ["INT / PBU", `${defense.interceptions} / ${defense.pass_breakups}`],
            ["FF / FR", `${defense.forced_fumbles} / ${defense.fumble_recoveries}`],
          ]}
        />
      ) : null}
      {special?.kicking ? (
        <StatBlock
          title="Kicking"
          rows={[
            ["FG", `${special.kicking.fg_made} / ${special.kicking.fg_att} (${special.kicking.fg_pct})`],
            ["Long", String(special.kicking.long)],
            ["XP", `${special.kicking.xp_made} / ${special.kicking.xp_att}`],
          ]}
        />
      ) : null}
      {special?.kickoffs ? (
        <StatBlock
          title="Kickoffs"
          rows={[
            ["Kickoffs", String(special.kickoffs.kickoffs)],
            ["Yards / Avg", `${formatStat(special.kickoffs.yards)} · ${special.kickoffs.avg}`],
            ["Touchbacks", String(special.kickoffs.touchbacks)],
          ]}
        />
      ) : null}
      {special?.punting ? (
        <StatBlock
          title="Punting"
          rows={[
            ["Punts", String(special.punting.punts)],
            ["Yards / Avg", `${formatStat(special.punting.yards)} · ${special.punting.avg}`],
            ["Long / In 20", `${special.punting.long} · ${special.punting.inside_20}`],
          ]}
        />
      ) : null}
      {special?.kick_returns ? (
        <StatBlock
          title="Kick returns"
          rows={[
            ["Returns", String(special.kick_returns.returns)],
            ["Yards / Avg", `${formatStat(special.kick_returns.yards)} · ${special.kick_returns.avg}`],
            ["Long / TD", `${special.kick_returns.long} · ${special.kick_returns.tds}`],
          ]}
        />
      ) : null}
      {special?.punt_returns && special.punt_returns.yards > 0 ? (
        <StatBlock
          title="Punt returns"
          rows={[
            ["Returns", String(special.punt_returns.returns)],
            ["Yards / Avg", `${formatStat(special.punt_returns.yards)} · ${special.punt_returns.avg}`],
            ["Long / TD", `${special.punt_returns.long} · ${special.punt_returns.tds}`],
          ]}
        />
      ) : null}
      <SnapBlock playerId={playerId} snaps={snaps} offensive={offensive} />
      {visibleNotes.length > 0 ? (
        <ul className="stats-notes">
          {visibleNotes.map((note) => (
            <li key={note}>{note.replace(" (see plus_dcb)", "")}</li>
          ))}
        </ul>
      ) : null}
    </>
  );
}

function SnapBlock({
  playerId,
  snaps,
  offensive,
}: {
  playerId: string;
  snaps: ReturnType<typeof snapsFor>;
  offensive: boolean;
}) {
  const grade = pffGradeFor(playerId);
  const gradeLabels = {
    OFF: "Offense grade",
    DEF: "Defense grade",
    "FG/XP": "FG / XP grade",
    PUNT: "Punt grade",
  } as const;
  const rows: [string, string][] = [];
  if (grade) {
    rows.push([gradeLabels[grade.type], formatPffGrade(grade.overall)]);
    rows.push(["Position rank", pffRankFull(grade)]);
  } else {
    rows.push(["PFF grade", "N/A (not published by PFF)"]);
  }
  if (!snaps || !snaps.verified) {
    rows.push(["Snap count", "N/A (not published by PFF)"]);
  } else {
    if (snaps.offense_snaps != null) rows.push(["Offensive snaps", formatStat(snaps.offense_snaps)]);
    if (!offensive && snaps.defense_snaps != null) rows.push(["Defensive snaps", formatStat(snaps.defense_snaps)]);
    const offense = snaps.offense_snap_breakdown;
    if (offense) {
      rows.push(["Pass / Run", `${offense.pass} / ${offense.run}`]);
      rows.push(["Routes", String(offense.receiving_route)]);
      rows.push(["Pass block / Run block", `${offense.pass_block} / ${offense.run_block}`]);
    }
    const defense = offensive ? null : snaps.defense_snap_breakdown;
    if (defense) {
      rows.push(["Run defense", String(defense.run_defense)]);
      rows.push(["Pass rush", String(defense.pass_rush)]);
      rows.push(["Coverage", String(defense.coverage)]);
    }
  }
  return <StatBlock title="PFF grade & snaps" rows={rows} />;
}

function PassingBlock({
  passing,
}: {
  passing: NonNullable<NonNullable<ReturnType<typeof statsFor>>["offense"]>["passing"];
}) {
  if (!passing) return null;
  return (
    <StatBlock
      title="Passing"
      rows={[
        ["Comp / Att", `${passing.completions} / ${passing.attempts}`],
        ["Yards", formatStat(passing.yards)],
        ["TD / INT", `${passing.tds} / ${passing.interceptions}`],
        ["Pct / Rating", `${passing.completion_pct} · ${passing.rating}`],
        ["Long", String(passing.long)],
      ]}
    />
  );
}

function RushingBlock({
  rushing,
}: {
  rushing: NonNullable<NonNullable<ReturnType<typeof statsFor>>["offense"]>["rushing"];
}) {
  if (!rushing) return null;
  return (
    <StatBlock
      title="Rushing"
      rows={[
        ["Attempts", String(rushing.attempts)],
        ["Yards", formatStat(rushing.yards)],
        ["Avg / TD", `${rushing.avg} · ${rushing.tds}`],
        ["Long", String(rushing.long)],
      ]}
    />
  );
}

function ReceivingBlock({
  receiving,
}: {
  receiving: NonNullable<NonNullable<ReturnType<typeof statsFor>>["offense"]>["receiving"];
}) {
  if (!receiving) return null;
  return (
    <StatBlock
      title="Receiving"
      rows={[
        ["Receptions", String(receiving.receptions)],
        ["Yards", formatStat(receiving.yards)],
        ["Avg / TD", `${receiving.avg} · ${receiving.tds}`],
        ["Long", String(receiving.long)],
      ]}
    />
  );
}

function StatBlock({ title, rows }: { title: string; rows: [string, string][] }) {
  return (
    <section className="stat-block">
      <h3>{title}</h3>
      <dl>
        {rows.map(([label, value]) => (
          <div key={label}>
            <dt>{label}</dt>
            <dd>{value}</dd>
          </div>
        ))}
      </dl>
    </section>
  );
}
