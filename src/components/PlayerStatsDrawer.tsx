"use client";

import { STATUS_META } from "@/lib/statusMeta";
import { StatusPicker } from "@/components/StatusPicker";
import { SourceReceipt } from "@/components/SourceReceipt";
import { PLAYER_BY_ID } from "@/lib/roster";
import { formatStat, statsFor } from "@/lib/stats";
import { snapsFor } from "@/lib/snaps";
import type { EvidenceMeta } from "@/lib/sources";
import { type Status } from "@/lib/types";

const JERSEY_TYPOS: Record<string, string> = {
  "justin-hylkema": "The bowl depth chart printed #7 after a column wrap; the official 2026 roster lists #70.",
  "jeron-jones": "The bowl depth chart printed #2 at cornerback after a column wrap; the official 2026 roster lists #24.",
  "elias-johnson": "The bowl depth chart printed #2 after a column wrap; the official 2026 roster lists #26.",
};

export function PlayerStatsDrawer({
  playerId,
  playerName,
  status,
  saving,
  source,
  evidence,
  onStatus,
  onClose,
}: {
  playerId: string;
  playerName: string;
  status: Status;
  saving: boolean;
  source?: string;
  evidence?: EvidenceMeta | null;
  onStatus?: (status: Status) => void;
  onClose: () => void;
}) {
  const stats = statsFor(playerId);
  const snaps = snapsFor(playerId);
  const passing = stats?.offense?.passing;
  const rushing = stats?.offense?.rushing;
  const receiving = stats?.offense?.receiving;
  const defense = stats?.defense;
  const special = stats?.special_teams;
  const position = stats?.position ?? "";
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
          <div>
            <p className="sheet-kicker">2026 season stats</p>
            <h2 id="stats-title">{playerName}</h2>
          </div>
          <button type="button" className="stats-close" onClick={onClose} aria-label="Close stats">
            ×
          </button>
        </div>
        <div className="stats-body">
          {stats ? (
            <>
              {onStatus ? <StatusPicker variant="drawer" value={status} disabled={saving} onPick={onStatus} /> :
                <strong>{STATUS_META[status].label}</strong>}
              {(source || evidence?.citations?.length) && <SourceReceipt meta={evidence} fallbackUrl={source} />}
              <p className="stats-gp">
                {stats.games_played} GP · {stats.games_started} GS
              </p>
              {PLAYER_BY_ID.get(playerId)?.note ? <p className="player-note">{PLAYER_BY_ID.get(playerId)?.note}</p> : null}
              {JERSEY_TYPOS[playerId] ? <p className="sheet-copy">{JERSEY_TYPOS[playerId]}</p> : null}
              {!hasProduction ? (
                <p className="sheet-copy">No box-score production stats recorded. Games played and started come from the official box scores.</p>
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
              <SnapBlock playerId={playerId} snaps={snaps} />
              {stats.notes.filter((note) => !note.startsWith("Depth chart shows #")).length > 0 ? (
                <ul className="stats-notes">
                  {stats.notes
                    .filter((note) => !note.startsWith("Depth chart shows #"))
                    .map((note) => (
                      <li key={note}>{note.replace(" (see plus_dcb)", "")}</li>
                    ))}
                </ul>
              ) : null}
            </>
          ) : (
            <p className="sheet-copy">No verified 2026 stats are attached to this player.</p>
          )}
        </div>
      </div>
    </div>
  );
}

function SnapBlock({
  snaps,
}: {
  playerId: string;
  snaps: ReturnType<typeof snapsFor>;
}) {
  if (!snaps || !snaps.verified) {
    return (
      <StatBlock
        title="PFF snaps"
        rows={[["Snap count", "N/A (not published by PFF)"]]}
      />
    );
  }
  const rows: [string, string][] = [];
  if (snaps.offense_snaps != null) rows.push(["Offensive snaps", formatStat(snaps.offense_snaps)]);
  if (snaps.defense_snaps != null) rows.push(["Defensive snaps", formatStat(snaps.defense_snaps)]);
  const offense = snaps.offense_snap_breakdown;
  if (offense) {
    rows.push(["Pass / Run", `${offense.pass} / ${offense.run}`]);
    rows.push(["Routes", String(offense.receiving_route)]);
    rows.push(["Pass block / Run block", `${offense.pass_block} / ${offense.run_block}`]);
  }
  const defense = snaps.defense_snap_breakdown;
  if (defense) {
    rows.push(["Run defense", String(defense.run_defense)]);
    rows.push(["Pass rush", String(defense.pass_rush)]);
    rows.push(["Coverage", String(defense.coverage)]);
  }
  return <StatBlock title="PFF snaps" rows={rows} />;
}

function PassingBlock({ passing }: { passing: NonNullable<NonNullable<ReturnType<typeof statsFor>>["offense"]>["passing"] }) {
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

function RushingBlock({ rushing }: { rushing: NonNullable<NonNullable<ReturnType<typeof statsFor>>["offense"]>["rushing"] }) {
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

function ReceivingBlock({ receiving }: { receiving: NonNullable<NonNullable<ReturnType<typeof statsFor>>["offense"]>["receiving"] }) {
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
