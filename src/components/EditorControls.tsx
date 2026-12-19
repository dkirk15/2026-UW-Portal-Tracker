import { useState } from "react";

export type Session = { name: string; owner: boolean; key: string };
type Entry = { revision: number; description: string; changed_at: string; editor: string };
export type Save = (action: "status" | "reset" | "restore" | "arrivals", data: object) => Promise<void>;

export function EditorControls({ session, change, save, revision }: {
  session: Session | null;
  change: (session: Session | null) => void;
  save: Save;
  revision: number;
}) {
  const [history, setHistory] = useState<Entry[]>([]);
  const [error, setError] = useState("");
  const [checking, setChecking] = useState(false);
  async function verify(key: string) {
    if (checking) return;
    setChecking(true);
    setError("");
    try {
      const response = await fetch("/api/editor", { headers: { Authorization: "Bearer " + key }, cache: "no-store" });
      if (!response.ok) throw new Error(response.status === 403 ? "Invalid editor key." : "Could not load history.");
      const data = await response.json();
      change({ name: data.name, owner: data.owner, key });
      setHistory(data.history);

    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Sign-in failed.");
    } finally { setChecking(false); }
  }
  return <details className="editor-tools">
    <summary>{session ? "Signed in · " + session.name : "Editor sign-in"}</summary>
    {!session ? <form className="chip-row" onSubmit={(event) => {
      event.preventDefault();
      const form = event.currentTarget;
      void verify(String(new FormData(form).get("key")).trim());
      form.reset();
    }}>
      <input type="password" name="key" aria-label="Editor key" autoComplete="off" placeholder="Editor key" required />
      <button className="chip active" disabled={checking}>Sign in</button>
    </form> : <>
      <div className="chip-row">
        <button className="chip" disabled={checking} onClick={() => void verify(session.key)}>Refresh history</button>
        <button className="chip" disabled={checking} onClick={() => { change(null); setHistory([]); setError(""); }}>Sign out</button>
      </div>
      <div className="change-log">
        {revision !== (history[0]?.revision ?? 0) && <p>History changed. Refresh history to see the latest edits.</p>}
        {!history.length && !revision && <p>No edits recorded yet.</p>}
        {history.map((item) => <div key={item.revision}>
          <strong>#{item.revision} · {item.description}</strong>
          <p>{item.editor} · {new Date(item.changed_at).toLocaleString()}</p>
          {session.owner && <button className="chip" disabled={checking} onClick={async () => {
            if (!window.confirm("Restore ALL roster statuses and transfers to immediately before change #" + item.revision + "? This reverses that change and all later edits. History is retained.")) return;
            try {
              await save("restore", { before: item.revision });
              await verify(session.key);
            } catch (cause) { setError((cause as Error).message); }
          }}>Restore before #{item.revision}</button>}
        </div>)}
      </div>
    </>}
    {error && <p role="alert">{error}</p>}
  </details>;
}
