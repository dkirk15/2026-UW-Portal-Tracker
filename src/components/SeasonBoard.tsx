import { useState } from "react";
import { POSITIONS, type Arrival } from "@/lib/portal";
import { snapCount } from "@/lib/snaps";
import { statsFor } from "@/lib/stats";
import { project } from "@/lib/projection";
import { PLAYER_BY_ID } from "@/lib/roster";
import { GUIDE, SNAPSHOT, planSource, room, SIGNING, SIGNEES, SQUAD } from "@/lib/squad";
import { STATUS_META } from "@/lib/statusMeta";
import type { EvidenceMeta } from "@/lib/sources";
import { isDepartureStatus, type StatusMap } from "@/lib/types";
import { SourceReceipt } from "./SourceReceipt";
import styles from "./SeasonBoard.module.css";

type Props = {
  portalPlans?: Record<string, string>;
  statuses: StatusMap;
  arrivals: Arrival[];
  sources: Record<string, string>;
  statusMeta?: Record<string, EvidenceMeta>;
  arrivalMeta?: Record<number, EvidenceMeta>;
  edit?: (id: string) => void;
  onStats: (id: string) => void;
};

function Experience({ position, statuses }: { position: string; statuses: StatusMap }) {
  if (position === "ST") return <p>Special teams snaps are unpublished.</p>;
  let back = 0;
  let gone = 0;
  let waiting = 0;
  for (const p of SQUAD) {
    if (!p.chartName || room(p.position) !== position) continue;
    const amount = position === "OL" ? statsFor(p.id)?.games_started : snapCount(p.id);
    if (amount == null) continue;
    if (statuses[p.id] === "back") back += amount;
    else if (statuses[p.id] === "waiting") waiting += amount;
    else if (isDepartureStatus(statuses[p.id])) gone += amount;
  }
  return <div className={styles.impact}>
    <small>2026 chart {position === "OL" ? "starts" : "snaps"}</small>
    <span><b>{back.toLocaleString("en-US")}</b> back</span>
    <span><b>{waiting.toLocaleString("en-US")}</b> waiting</span>
    <span><b>{gone.toLocaleString("en-US")}</b> gone</span>
  </div>;
}

export function SeasonBoard({ statuses, arrivals, sources, statusMeta, arrivalMeta, edit, onStats, projection, portalPlans }: Props & { projection: boolean }) {
  const [query, setQuery] = useState("");
  const [position, setPosition] = useState("");
  const [scope, setScope] = useState("all");
  const [waiting, setWaiting] = useState(false);
  const [picks, setPicks] = useState<Record<string, string>>({});
  const rooms = project(statuses, arrivals, waiting, picks);
  function isReported(id: string) {
    return (id.startsWith("transfer-") ? arrivalMeta?.[Number(id.slice(9))] : statusMeta?.[id])?.certainty === "reported";
  }
  const directory = [
    ...SQUAD.map((p) => ({
      ...p, category: "2026", subtitle: [p.year + " year", p.hometown, p.chartName !== p.name && p.chartName].filter(Boolean).join(" · "),
      label: STATUS_META[statuses[p.id]].label, status: statuses[p.id], report: sources[p.id],
      plan: planSource(p.id, statuses[p.id], sources[p.id], portalPlans?.[p.id]),
    })),
    ...SIGNEES.map((p) => ({ ...p, category: "freshmen", number: "", chartName: "", subtitle: p.hometown,
      label: "Signed · Freshman", status: "", source: SIGNING, report: "" })),
    ...arrivals.map((p) => ({ ...p, id: "transfer-" + p.id, category: "transfers", number: "", chartName: "",
      subtitle: "From " + p.school, label: p.stage + (isReported("transfer-" + p.id) ? " · Reported" : ""), status: "", report: "" })),
  ];
  const matches = directory.filter((p) =>
    (!position || room(p.position) === position) &&
    (scope === "all" || scope === p.category || scope === p.status ||
      (scope === "confirmed" && (p.status === "back" || p.category !== "2026"))) &&
    [p.name, p.position, p.number, p.subtitle, p.label].join(" ").toLowerCase().includes(query.trim().toLowerCase()));
  const returning = SQUAD.filter((p) => statuses[p.id] === "back").length;

  return <section className={styles.board}>
    <header>
      <p>{projection ? "Unofficial projection" : "Washington football"}</p>
      <h2>{projection ? "2027 depth chart" : "Full roster"}</h2>
      <span>{projection ? returning + " returning" : SQUAD.length + " tracked in 2026"} · {SIGNEES.length} signed freshmen · {arrivals.length} {arrivals.length === 1 ? "transfer" : "transfers"} in</span>
    </header>
    <div className={styles.filters}>
      {projection ? <>
        <label><input type="checkbox" checked={waiting} onChange={(e) => { setWaiting(e.target.checked); }} /> Include Waiting players</label>
        <button className="chip" onClick={() => { setPicks({}); setWaiting(false); }}>Reset projection</button>
      </> : <>
        <input type="search" aria-label="Search full roster" placeholder="Name, school or hometown" value={query} onChange={(e) => setQuery(e.target.value)} />
        <select aria-label="Roster group" value={scope} onChange={(e) => setScope(e.target.value)}>
          <option value="all">All players</option>
          <option value="confirmed">2027 · Back, signed or committed</option>
          <option value="2026">2026 roster</option>
          <option value="freshmen">Signed freshmen</option>
          <option value="transfers">Transfers in</option>
          {Object.entries(STATUS_META).map(([key, meta]) => <option key={key} value={key}>{meta.label}</option>)}
        </select>
      </>}
      <select aria-label="Position group" value={position} onChange={(e) => setPosition(e.target.value)}>
        <option value="">All positions</option>
        {POSITIONS.map((p) => <option key={p}>{p}</option>)}
      </select>
    </div>
    {projection ? <>
      <p>Returning players move up in bowl chart order. Newcomers appear as candidates. Try your own lineup privately until you leave this view. Experience totals cover the bowl chart and exclude unmarked players.</p>
      <div className={styles.grid}>
        {rooms.filter((r) => !position || r.position === position).map((r) => (
          <article key={r.position}>
            <h3>{r.position} <small>{r.candidates.length} {r.candidates.length === 1 ? "candidate" : "candidates"}</small></h3>
            <Experience position={r.position} statuses={statuses} />
            {r.spots.map(({ group, choices, selected }) => (
              <label className={styles.slot} key={group}>
                <b>{group === "FG" ? "K" : group}</b>
                <select value={selected?.id ?? ""} onChange={(e) => {
                  const next = { ...picks };
                  for (const slot in next) if (next[slot] === e.target.value) delete next[slot];
                  if (e.target.value) next[group] = e.target.value;
                  else delete next[group];
                  setPicks(next);
                }}>
                  <option value="">{selected ? "Automatic" : "Choose a player"}</option>
                  {choices.map((p) => <option key={p.id} value={p.id}>{p.name} · {p.label}{isReported(p.id) && " · Reported"}</option>)}
                </select>
                <small>{selected ? (picks[group] === selected.id ? "Your pick" : "Projected") + " · " + selected.label : "Open competition"}</small>
              </label>
            ))}
            <h4>Other candidates</h4>
            {!r.reserves.length && <p>No additional players listed.</p>}
            {r.reserves.map((p) => <div className={styles.candidate} key={p.id}>
              <strong>{p.name}</strong><small>{p.label}{isReported(p.id) && " · Reported"}{r.position === "ST" && " · " + p.position}</small>
            </div>)}
          </article>
        ))}
      </div>
    </> : <>
      <p role="status">{matches.length} of {directory.length} players · 2026 roles and numbers follow <a href="https://gohuskies.com/sports/football/roster/2026">UW Athletics</a> and the <a href={GUIDE}>bowl guide</a>. <a href={SIGNING}>2027 signing class</a></p>
      {!matches.length && <button className="chip" onClick={() => { setScope("all"); setPosition(""); setQuery(""); }}>Clear all filters</button>}
      {matches.map((p) => (
        <div key={p.id} className={styles.row}>
          <b>{p.position}<small>{p.number && "#" + p.number}</small></b>
          <div>
            {p.chartName ? <button className={styles.link} onClick={() => onStats(p.id)}>{p.name}</button> : <strong>{p.name}</strong>}
            <small>{p.subtitle}</small>
            <small><a href={p.source} target="_blank" rel="noreferrer">{p.category === "2026" ? "UW roster" : "Announcement"}</a>
              {(p.report || (p.category === "2026" && statusMeta?.[p.id]?.citations?.length)) && (
                <> · <SourceReceipt meta={p.category === "2026" ? statusMeta?.[p.id] : null} fallbackUrl={p.report} compact /></>
              )}
              {p.chartName && !p.report && p.status !== "unmarked" && (
                PLAYER_BY_ID.get(p.id)?.initialStatus === p.status ? <> · <a href={SNAPSHOT}>Dec 18 snapshot</a></> : " · Legacy edit, source unavailable"
              )}
              {"plan" in p && p.plan && <> · <a href={p.plan} target="_blank" rel="noreferrer">Reported portal plans</a></>}
            </small>
          </div>
          {edit && p.status ? <button className={`badge status-${p.status}`} aria-label={`Edit status for ${p.name}`} onClick={() => edit(p.id)}>{p.label}</button>
            : <span className={`status-${p.status}`}>{p.label}</span>}
        </div>
      ))}
    </>}
  </section>;
}
