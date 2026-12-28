import { useState, type FormEvent } from "react";
import { portalBoard, POSITIONS, SEASON, STAGES, type Arrival } from "@/lib/portal";
import { pffCompactLabel, snapCount, snapLabel } from "@/lib/snaps";
import type { EvidenceMeta } from "@/lib/sources";
import type { StatusMap } from "@/lib/types";
import { SourceReceipt } from "./SourceReceipt";
import styles from "./PortalBoard.module.css";

import type { Save } from "./EditorControls";
import { planSource, SQUAD, SQUAD_BY_ID } from "@/lib/squad";

export function PortalBoard({ statuses, sources, statusMeta, arrivalMeta, arrivals, onStats, save, portalPlans, embedded = false }: {
  portalPlans?: Record<string, string>;
  statuses: StatusMap;
  sources: Record<string, string>;
  statusMeta?: Record<string, EvidenceMeta>;
  arrivalMeta?: Record<number, EvidenceMeta>;
  arrivals: Arrival[];
  onStats: (id: string) => void;
  save?: Save;
  embedded?: boolean;
}) {
  const plans = SQUAD.flatMap(({ id, name }) => {
    const url = planSource(id, statuses[id], sources[id], portalPlans?.[id]);
    return url ? [{ id, name, url }] : [];
  });
  const [editing, setEditing] = useState<Arrival | "new" | null>(null);
  const [query, setQuery] = useState("");
  const [showAllOut, setShowAllOut] = useState(false);
  const [showAllIn, setShowAllIn] = useState(false);

  function reload() {
    setEditing(null);
    setQuery("");
  }

  const { rooms, outgoing, net } = portalBoard(statuses, arrivals);
  const sortedOutgoing = [...outgoing].sort((a, b) => {
    const snapsA = snapCount(a.id) ?? -1;
    const snapsB = snapCount(b.id) ?? -1;
    if (snapsB !== snapsA) return snapsB - snapsA;
    return a.name.localeCompare(b.name);
  });
  const matches = arrivals.filter((player) =>
    [player.name, player.school, player.position, player.stage].join(" ").toLowerCase().includes(query.trim().toLowerCase()),
  );
  const visibleIncoming = embedded && !showAllIn && !query.trim() && !editing ? matches.slice(0, 6) : matches;
  const visibleOutgoing = embedded && !showAllOut ? sortedOutgoing.slice(0, 6) : sortedOutgoing;

  return (
    <section className={styles.board} aria-label="Washington transfer portal">
      {!embedded && (
        <>
          <header className={styles.header}>
            <div>
              <p>Washington · {SEASON} roster</p>
              <h2>Transfer portal</h2>
            </div>
            <dl>
              <div><dt>In</dt><dd>{arrivals.length}</dd></div>
              <div><dt>Out</dt><dd>{outgoing.length}</dd></div>
              <div><dt>Net listed</dt><dd>{net > 0 ? "+" : ""}{net}</dd></div>
            </dl>
          </header>
          <p className={styles.note}>
            Net counts incoming transfers minus players marked Portal out on the full roster.
            This includes reported intent to enter. Graduation and NFL draft departures are excluded.
          </p>
        </>
      )}

      <div className={styles.columns}>
        <section className={styles.panel}>
          <div className={styles.title}>
            <h3>Incoming to UW</h3>
            {save && !editing && (
              <button type="button" className="chip active" onClick={() => setEditing("new")}>+ Add transfer</button>
            )}
          </div>
          {editing && save && <ArrivalEditor certainty={editing === "new" ? "confirmed" : arrivalMeta?.[editing.id]?.certainty} player={editing === "new" ? undefined : editing} save={save}
            onSaved={reload} onCancel={() => setEditing(null)} />}
          {!arrivals.length && !editing && (
            <p className={styles.empty}>No incoming transfers listed yet. Each addition will show the player’s position,
              previous school and a link to the announcement.</p>
          )}
          {arrivals.length > 0 && !editing && (
            <>
              <input type="search" value={query} aria-label="Search incoming transfers"
                placeholder="Name, school, position or status" onChange={(event) => setQuery(event.target.value)} />
              {!matches.length && <p role="status">No matching transfers. <button className="chip" onClick={() => setQuery("")}>Clear search</button></p>}
              {visibleIncoming.map((player) => (
                <article key={player.id} className={styles.row}>
                  <span className={styles.position}>{player.position}</span>
                  <div>
                    <h4>{player.name}</h4>
                    <p>From {player.school}</p>
                    <SourceReceipt meta={arrivalMeta?.[player.id]} fallbackUrl={player.source} compact />
                  </div>
                  <div className={styles.stage}>
                    <strong>{player.stage}</strong>
                    <time dateTime={player.announced}>{new Date(player.announced).toLocaleDateString("en-US", {
                      month: "short", day: "numeric", year: "numeric", timeZone: "UTC",
                    })}</time>
                    {save && <button className={styles.edit} aria-label={`Edit ${player.name}`}
                      onClick={() => setEditing(player)}>Edit</button>}
                  </div>
                </article>
              ))}
              {embedded && !query.trim() && matches.length > 6 && (
                <div className={styles.moreRow}>
                  <button type="button" className={styles.moreBtn} onClick={() => setShowAllIn(!showAllIn)}>
                    {showAllIn ? "Show fewer" : `Show all ${matches.length} incoming`}
                  </button>
                </div>
              )}
            </>
          )}
        </section>

        <section className={styles.panel}>
          <div className={styles.title}><h3>Entering the portal from UW</h3></div>
          {!outgoing.length && <p className={styles.empty}>No UW players are currently marked Portal out.</p>}
          {visibleOutgoing.map((player) => (
            <div key={player.id} className={`${styles.row} ${styles.departure}`}>
              <span className={styles.position}>{player.position}</span>
              <div>
                <div className={styles.playerLine}>
                  {SQUAD_BY_ID.get(player.id)?.chartName || save ?
                    <button type="button" className={styles.edit} onClick={() => onStats(player.id)}><b>{player.name}</b></button> :
                    <b>{player.name}</b>}
                  <small>{[snapLabel(player.id), pffCompactLabel(player.id), "2026"].filter(Boolean).join(" · ")}</small>
                </div>
                {(sources[player.id] || statusMeta?.[player.id]?.citations?.length) && (
                  <SourceReceipt meta={statusMeta?.[player.id]} fallbackUrl={sources[player.id]} compact />
                )}
              </div>
            </div>
          ))}
          {embedded && sortedOutgoing.length > 6 && (
            <div className={styles.moreRow}>
              <button type="button" className={styles.moreBtn} onClick={() => setShowAllOut(!showAllOut)}>
                {showAllOut ? "Show fewer" : `Show all ${sortedOutgoing.length} departures`}
              </button>
            </div>
          )}
          {plans.length > 0 && <div className={styles.plans}>
            <h4>Earlier reports awaiting a roster update</h4>
            {plans.map(p => <a key={p.id} href={p.url} target="_blank" rel="noreferrer">{p.name} ↗</a>)}
          </div>}
        </section>
      </div>
      {!embedded && (
        <section className={styles.panel}>
          <div className={styles.title}><h3>Roster by position</h3></div>
          <p className={styles.note}>Each player counts once. Gone includes all departure reasons. Transfers in are separate from returning production.</p>
          <table>
            <thead><tr><th scope="col">Pos</th><th scope="col">Back</th><th scope="col">Waiting</th>
              <th scope="col">Gone</th><th scope="col">In</th></tr></thead>
            <tbody>
              {rooms.map((room) => (
                <tr key={room.position}>
                  <th scope="row">{room.position}</th>
                  <td>{room.back}</td><td>{room.waiting}</td>
                  <td className={room.gone ? styles.loss : undefined}>{room.gone}</td>
                  <td className={room.incoming ? styles.gain : undefined}>{room.incoming}</td>
                </tr>
              ))}
            </tbody>
          </table>
          <p className={styles.note}>Groups follow UW roster positions. ST includes kickers, punters and long snappers. Signed freshmen are in the full roster.</p>
        </section>
      )}
    </section>
  );
}

function ArrivalEditor({ player, save, onSaved, onCancel, certainty }: {
  certainty?: EvidenceMeta["certainty"];
  player?: Arrival;
  save: Save;
  onSaved: () => void;
  onCancel: () => void;
}) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (busy) return;
    const data = new FormData(event.currentTarget, (event.nativeEvent as SubmitEvent).submitter);
    if (data.get("action") === "remove" && !window.confirm(`Remove ${player?.name} from incoming transfers?`)) return;
    setBusy(true);
    setError("");
    try {
      await save("arrivals", { ...Object.fromEntries(data), id: player?.id, revision: player?.revision });
      onSaved();
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Could not save this transfer.");
      setBusy(false);
    }
  }

  return (
    <form onSubmit={submit}>
      <label>Player name<input autoFocus required maxLength={100} name="name" defaultValue={player?.name} /></label>
      <label>Previous school<input required maxLength={100} name="school" defaultValue={player?.school} /></label>
      <label>Position<select required name="position" defaultValue={player?.position ?? ""}>
        <option value="" disabled>Select position</option>
        {POSITIONS.map((p) => <option key={p}>{p}</option>)}
      </select></label>
      <label>Status<select name="stage" defaultValue={player?.stage}>
        {STAGES.map((stage) => <option key={stage}>{stage}</option>)}
      </select></label>
      <label>Certainty<select name="certainty" defaultValue={certainty ?? "confirmed"}>
        <option value="confirmed">Confirmed</option>
        <option value="reported">Reported</option>
      </select></label>
      <label>Announcement date<input required type="date" name="announced" defaultValue={player?.announced} /></label>
      <label>Source link<input required type="url" name="source" maxLength={2048} placeholder="https://" defaultValue={player?.source} /></label>

      {error && <p className="banner error" role="alert">{error}</p>}
      <div className="chip-row">
        <button className="chip active" disabled={busy} type="submit" name="action" value={player ? "edit" : "add"}>
          {busy ? "Saving…" : "Save transfer"}
        </button>
        <button className="chip" disabled={busy} type="button" onClick={onCancel}>Cancel</button>
        {player && <button className="reset" disabled={busy} type="submit" name="action" value="remove">Remove</button>}
      </div>
    </form>
  );
}
