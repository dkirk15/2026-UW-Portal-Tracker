"use client";

import { createContext, useContext, useEffect, useState } from "react";
import { StatusIcon } from "@/components/StatusIcon";
import { APPEARANCES, depthRows, PLAYER_BY_ID } from "@/lib/roster";
import { formatPffGrade, pffCompactLabel, pffGradeFor, snapCount } from "@/lib/snaps";
import { STATUS_META } from "@/lib/statusMeta";
import { roleLabel } from "@/lib/summary";
import type { Appearance, StatusMap, Unit } from "@/lib/types";

type Spot = {
  key: string;
  group: string;
  unit: Appearance["unit"];
  label: string;
  place: string;
};

const OFFENSE_SPOTS: Spot[] = [
  { key: "wr-x", group: "WR1", unit: "offense", label: "WR", place: "wr-x" },
  { key: "wr-slot", group: "WR2", unit: "offense", label: "WR", place: "wr-slot" },
  { key: "wr-z", group: "WR3", unit: "offense", label: "WR", place: "wr-z" },
  { key: "te", group: "TE", unit: "offense", label: "TE", place: "te" },
  { key: "lt", group: "LT", unit: "offense", label: "LT", place: "lt" },
  { key: "lg", group: "LG", unit: "offense", label: "LG", place: "lg" },
  { key: "c", group: "C", unit: "offense", label: "C", place: "c" },
  { key: "rg", group: "RG", unit: "offense", label: "RG", place: "rg" },
  { key: "rt", group: "RT", unit: "offense", label: "RT", place: "rt" },
  { key: "qb", group: "QB", unit: "offense", label: "QB", place: "qb" },
  { key: "rb", group: "RB", unit: "offense", label: "RB", place: "rb" },
];

const DEFENSE_SPOTS: Spot[] = [
  { key: "fs", group: "S1", unit: "defense", label: "FS", place: "fs" },
  { key: "cb-l", group: "CB1", unit: "defense", label: "CB", place: "cb-l" },
  { key: "nickel", group: "NICKEL", unit: "defense", label: "NB", place: "nickel" },
  { key: "mike", group: "LB1", unit: "defense", label: "LB", place: "mike" },
  { key: "will", group: "LB2", unit: "defense", label: "LB", place: "will" },
  { key: "ss", group: "S2", unit: "defense", label: "SS", place: "ss" },
  { key: "cb-r", group: "CB2", unit: "defense", label: "CB", place: "cb-r" },
  { key: "edge-l", group: "EDGE1", unit: "defense", label: "EDGE", place: "edge-l" },
  { key: "dt-l", group: "DT1", unit: "defense", label: "DT", place: "dt-l" },
  { key: "dt-r", group: "DT2", unit: "defense", label: "DT", place: "dt-r" },
  { key: "edge-r", group: "EDGE2", unit: "defense", label: "EDGE", place: "edge-r" },
];

const SPECIALIST_SPOTS: Spot[] = [
  { key: "fg", group: "FG", unit: "specialists", label: "FG/PAT", place: "st" },
  { key: "ko", group: "KO", unit: "specialists", label: "KO", place: "st" },
  { key: "p", group: "P", unit: "specialists", label: "P", place: "st" },
  { key: "h", group: "H", unit: "specialists", label: "H", place: "st" },
  { key: "ls", group: "LS", unit: "specialists", label: "LS", place: "st" },
  { key: "pr", group: "PR", unit: "specialists", label: "PR", place: "st" },
  { key: "kor", group: "KOR", unit: "specialists", label: "KOR", place: "st" },
];

function lastName(playerId: string, name: string): string {
  if (playerId === "dcb") return "COLMAN-BRUSA";
  const parts = name.replace(/\./g, "").trim().split(/\s+/);
  const suffix = parts.at(-1)?.toLowerCase() === "jr" ? " JR." : "";
  const core = suffix ? parts.at(-2) : parts.at(-1);
  return `${(core ?? name).toUpperCase()}${suffix}`;
}

function snapText(playerId: string): string | null {
  const count = snapCount(playerId);
  return count == null ? null : count.toLocaleString("en-US");
}

function depthFor(spot: Spot): Appearance[] {
  return APPEARANCES.filter((item) => item.unit === spot.unit && item.group === spot.group);
}

function pillLabel(starter: Appearance, extras: Appearance[]): string {
  const hasOr = extras.some((item) => item.role === "co-starter") || starter.orAfter || starter.role === "co-starter";
  if (hasOr && extras.length > 1) return `OR · ${extras.length}`;
  if (hasOr) return "OR";
  return `+${extras.length}`;
}

function usePhoneFormation(): boolean {
  const [phone, setPhone] = useState(false);
  useEffect(() => {
    const media = window.matchMedia("(max-width: 899px)");
    const sync = () => setPhone(media.matches);
    sync();
    media.addEventListener("change", sync);
    return () => media.removeEventListener("change", sync);
  }, []);
  return phone;
}

const ReportedPlayers = createContext<Set<string>>(new Set());

export function DepthChartBoard({
  reported,
  statuses,
  matchIds,
  unitFilter,
  fullDepth,
  savingId,
  onPick,
  onStats,
}: {
  reported: Set<string>;
  statuses: StatusMap;
  matchIds: Set<string>;
  unitFilter: Unit | "all";
  fullDepth: boolean;
  savingId: string | null;
  onPick: (playerId: string) => void;
  onStats: (playerId: string, context?: { unit: Unit; group: string }) => void;
}) {
  const [openSpot, setOpenSpot] = useState<string | null>(null);
  const phone = usePhoneFormation();
  useEffect(() => {
    if (!openSpot) return;
    const close = (e: Event) => {
      if (e instanceof KeyboardEvent ? e.key === "Escape" : !(e.target as Element).closest(".is-open")) setOpenSpot(null);
    };
    document.addEventListener("pointerdown", close);
    document.addEventListener("keydown", close);
    return () => {
      document.removeEventListener("pointerdown", close);
      document.removeEventListener("keydown", close);
    };
  }, [openSpot]);
  useEffect(() => setOpenSpot(null), [fullDepth, unitFilter]);
  const showOffense = unitFilter === "all" || unitFilter === "offense";
  const showDefense = unitFilter === "all" || unitFilter === "defense";
  const showSpecialists = unitFilter === "all" || unitFilter === "specialists";

  return (
    <ReportedPlayers.Provider value={reported}>
      <div className={`formation-board${fullDepth ? " is-full" : ""}`}>
        {showOffense ? (
          <FormationField
            title="Starting Offense"
            side="offense"
            spots={OFFENSE_SPOTS}
            statuses={statuses}
            matchIds={matchIds}
            fullDepth={fullDepth}
            openSpot={openSpot}
            savingId={savingId}
            phone={phone}
            onToggleSpot={(key) => setOpenSpot((current) => (current === key ? null : key))}
            onPick={onPick}
            onStats={onStats}
          />
        ) : null}

        {showDefense ? (
          <FormationField
            title="Starting Defense"
            side="defense"
            spots={DEFENSE_SPOTS}
            statuses={statuses}
            matchIds={matchIds}
            fullDepth={fullDepth}
            openSpot={openSpot}
            savingId={savingId}
            phone={phone}
            onToggleSpot={(key) => setOpenSpot((current) => (current === key ? null : key))}
            onPick={onPick}
            onStats={onStats}
          />
        ) : null}

        {showSpecialists ? (
          <section className="formation-field specialists-field">
            <header className="formation-head">
              <h2>Specialists</h2>
            </header>
            <div className="specialist-grid">
              {SPECIALIST_SPOTS.map((spot) => (
                <SpotNode
                  key={spot.key}
                  spot={spot}
                  depth={depthFor(spot)}
                  statuses={statuses}
                  matchIds={matchIds}
                  fullDepth={fullDepth}
                  open={openSpot === spot.key}
                  savingId={savingId}
                  phone={phone}
                  onToggle={() => setOpenSpot((current) => (current === spot.key ? null : spot.key))}
                  onPick={onPick}
                  onStats={onStats}
                />
              ))}
            </div>
            {fullDepth ? (
              <DepthList
                title="Specialists depth"
                spots={SPECIALIST_SPOTS}
                statuses={statuses}
                matchIds={matchIds}
                savingId={savingId}
                onPick={onPick}
                onStats={onStats}
              />
            ) : null}
          </section>
        ) : null}
      </div>
    </ReportedPlayers.Provider>
  );
}

function FormationField({
  title,
  side,
  spots,
  statuses,
  matchIds,
  fullDepth,
  openSpot,
  savingId,
  phone,
  onToggleSpot,
  onPick,
  onStats,
}: {
  title: string;
  side: "offense" | "defense";
  spots: Spot[];
  statuses: StatusMap;
  matchIds: Set<string>;
  fullDepth: boolean;
  openSpot: string | null;
  savingId: string | null;
  phone: boolean;
  onToggleSpot: (key: string) => void;
  onPick: (playerId: string) => void;
  onStats: (playerId: string, context?: { unit: Unit; group: string }) => void;
}) {
  return (
    <section className={`formation-field ${side}-field`}>
      <header className="formation-head">
        <h2>{title}</h2>
      </header>
      <div className="formation-canvas">
        {spots.map((spot) => (
          <SpotNode
            key={spot.key}
            spot={spot}
            depth={depthFor(spot)}
            statuses={statuses}
            matchIds={matchIds}
            fullDepth={fullDepth}
            open={openSpot === spot.key}
            savingId={savingId}
            phone={phone}
            onToggle={() => onToggleSpot(spot.key)}
            onPick={onPick}
            onStats={onStats}
          />
        ))}
      </div>
      {fullDepth ? (
        <DepthList
          title={`${side === "offense" ? "Offense" : "Defense"} depth`}
          spots={spots}
          statuses={statuses}
          matchIds={matchIds}
          savingId={savingId}
          onPick={onPick}
          onStats={onStats}
        />
      ) : null}
    </section>
  );
}

function SpotNode({
  spot,
  depth,
  statuses,
  matchIds,
  fullDepth,
  open,
  savingId,
  phone,
  onToggle,
  onPick,
  onStats,
}: {
  spot: Spot;
  depth: Appearance[];
  statuses: StatusMap;
  matchIds: Set<string>;
  fullDepth: boolean;
  open: boolean;
  savingId: string | null;
  phone: boolean;
  onToggle: () => void;
  onPick: (playerId: string) => void;
  onStats: (playerId: string, context?: { unit: Unit; group: string }) => void;
}) {
  const starter = depth[0];
  if (!starter) return null;
  const extras = depth.slice(1);
  const dimmed = !matchIds.has(starter.id);

  return (
    <div className={`spot-node place-${spot.place}${open ? " is-open" : ""}`}>
      <PlayerCard
        appearance={starter}
        label={spot.label}
        statuses={statuses}
        dimmed={dimmed}
        savingId={savingId}
        phone={phone}
        onPick={onPick}
        onStats={onStats}
      />
      {extras.length > 0 && !fullDepth ? (
        <button type="button" className="depth-pill" onClick={onToggle} aria-expanded={open} aria-label={`Show depth at ${spot.label} behind #${starter.number}`}>
          {pillLabel(starter, extras)}
        </button>
      ) : null}
      {extras.length > 0 && !fullDepth && open ? (
        <div className="depth-popover">
          {extras.map((appearance) => (
            <DepthChip
              key={appearance.id}
              appearance={appearance}
              statuses={statuses}
              dimmed={!matchIds.has(appearance.id)}
              savingId={savingId}
              onPick={onPick}
              onStats={onStats}
            />
          ))}
        </div>
      ) : null}
    </div>
  );
}

function DepthList({
  title,
  spots,
  statuses,
  matchIds,
  savingId,
  onPick,
  onStats,
}: {
  title: string;
  spots: Spot[];
  statuses: StatusMap;
  matchIds: Set<string>;
  savingId: string | null;
  onPick: (playerId: string) => void;
  onStats: (playerId: string, context?: { unit: Unit; group: string }) => void;
}) {
  const depth = spots.flatMap(spot => depthFor(spot).slice(1));
  const rows = depthRows(depth, matchIds);
  const labelFor = (item: Appearance) => spots.find(spot => spot.group === item.group)!.label;
  if (rows.length === 0) return null;
  return (
    <div className="unit-depth-list">
      <h3>{title}</h3>
      {rows.map(appearance => (
        <DepthChip
          key={appearance.playerId}
          appearance={appearance}
          label={labelFor(appearance)}
          otherRoles={depth
            .filter(item => item.playerId === appearance.playerId && item.id !== appearance.id)
            .map(item => `${labelFor(item)} ${roleLabel(item.role, item.orAfter).toLowerCase()}`)}
          statuses={statuses}
          dimmed={!matchIds.has(appearance.id)}
          savingId={savingId}
          onPick={onPick}
          onStats={onStats}
        />
      ))}
    </div>
  );
}

function DepthChip({
  appearance,
  label,
  otherRoles,
  statuses,
  dimmed,
  savingId,
  onPick,
  onStats,
}: {
  appearance: Appearance;
  label?: string;
  otherRoles?: string[];
  statuses: StatusMap;
  dimmed: boolean;
  savingId: string | null;
  onPick: (playerId: string) => void;
  onStats: (playerId: string, context?: { unit: Unit; group: string }) => void;
}) {
  const reported = useContext(ReportedPlayers).has(appearance.playerId);
  const player = PLAYER_BY_ID.get(appearance.playerId);
  if (!player) return null;
  const status = statuses[player.id] ?? "waiting";
  const name = player.id === "dcb" ? "Derek Colman-Brusa" : player.name;
  const snaps = snapText(player.id);
  const pff = pffCompactLabel(player.id);
  return (
    <div className={`depth-chip status-${status}${dimmed ? " is-dimmed" : ""}`}>
      <button type="button" className="depth-chip-who" onClick={() => onStats(player.id, { unit: appearance.unit, group: appearance.group })}>
        <strong>
          {label ? `${label} ` : ""}#{appearance.number} {lastName(player.id, player.name)}
        </strong>
        <span>
          {reported && "Reported · "}{roleLabel(appearance.role, appearance.orAfter)}
          {snaps ? ` · ${snaps} snaps` : ""}
          {pff ? ` · ${pff}` : ""}
        </span>
        {!!otherRoles?.length && <span>{otherRoles.join(" · ")}</span>}
      </button>
      <button
        type="button"
        className={`depth-chip-status status-${status}`}
        onClick={() => onPick(player.id)}
        aria-label={`Status for ${name}, currently ${STATUS_META[status].label}`}
      >
        {savingId === player.id ? (
          "…"
        ) : (
          <>
            <StatusIcon status={status} />
            {STATUS_META[status].label}
          </>
        )}
      </button>
    </div>
  );
}

function PlayerCard({
  appearance,
  label,
  statuses,
  dimmed,
  savingId,
  phone,
  onPick,
  onStats,
}: {
  appearance: Appearance;
  label: string;
  statuses: StatusMap;
  dimmed: boolean;
  savingId: string | null;
  phone: boolean;
  onPick: (playerId: string) => void;
  onStats: (playerId: string, context?: { unit: Unit; group: string }) => void;
}) {
  const reported = useContext(ReportedPlayers).has(appearance.playerId);
  const player = PLAYER_BY_ID.get(appearance.playerId);
  if (!player) return null;
  const status = statuses[player.id] ?? "waiting";
  const name = player.id === "dcb" ? "Derek Colman-Brusa" : player.name;
  const snaps = snapText(player.id);
  const grade = pffGradeFor(player.id);
  const hasBoth = Boolean(snaps && grade);
  const hasAny = Boolean(snaps || grade);

  return (
    <article className={`player-card status-${status}${dimmed ? " is-dimmed" : ""}`}>
      <button
        type="button"
        className="player-card-main"
        onClick={() => onStats(player.id, { unit: appearance.unit, group: appearance.group })}
        aria-label={`View 2026 stats for ${name}${reported ? ", reported " + STATUS_META[status].label : ""}`}
      >
        <span className="player-card-head">
          <span className="player-card-pos">
            <b>{label}</b>
          </span>
          <span className={`jersey-shield status-${status}`} aria-hidden="true">
            {appearance.number}
          </span>
        </span>
        <span className="player-card-name">
          {lastName(player.id, player.name)}
          {reported && <small>Reported</small>}
        </span>
        <span className={`player-card-metrics${hasBoth ? " is-split" : ""}${!hasAny ? " is-empty" : ""}`}>
          {snaps ? (
            <span className="player-card-metric player-card-snaps">
              <b>{snaps}</b>
              <i>
                <span className="metric-full">SNAPS</span>
                <span className="metric-compact">SNP</span>
              </i>
            </span>
          ) : null}
          {grade ? (
            <span className="player-card-metric player-card-grade">
              <b>{formatPffGrade(grade.overall)}</b>
              <i>
                {grade.rank != null && grade.total != null ? (
                  <>
                    {!snaps ? <span className="metric-phase">{grade.type} </span> : null}
                    <span>#{grade.rank}</span>
                    <span className="metric-total">/{grade.total}</span>
                  </>
                ) : (
                  <span>{!snaps ? grade.type : "PFF"}</span>
                )}
              </i>
            </span>
          ) : null}
          {!hasAny ? (
            <span className="player-card-metric player-card-na">
              <b>—</b>
              <i>PFF</i>
            </span>
          ) : null}
        </span>
      </button>
      <button
        type="button"
        className={`player-card-status status-${status}`}
        onClick={() => (phone ? onStats(player.id, { unit: appearance.unit, group: appearance.group }) : onPick(player.id))}
        aria-label={
          phone
            ? `Open ${name}, currently ${STATUS_META[status].label}`
            : `Status for ${name}, currently ${STATUS_META[status].label}`
        }
      >
        {savingId === player.id ? (
          "Saving"
        ) : (
          <>
            <span className="label-desktop">
              <StatusIcon status={status} />
              {status === "draft" ? (
                <>
                  <span className="status-nfl-prefix">NFL </span>Draft
                </>
              ) : (
                STATUS_META[status].cardLabel
              )}
            </span>
            <span className="label-phone">{STATUS_META[status].microLabel}</span>
          </>
        )}
      </button>
    </article>
  );
}
