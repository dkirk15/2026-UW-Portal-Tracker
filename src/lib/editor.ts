import { timingSafeEqual } from "node:crypto";

export type EditorRole = "owner" | "editor" | "targets";
export type Editor = { name: string; owner: boolean; role: EditorRole };

export function canEditRoster(editor: Editor | null): editor is Editor {
  return Boolean(editor && (editor.role === "owner" || editor.role === "editor"));
}

export function canSyncTargets(editor: Editor | null): editor is Editor {
  return Boolean(editor);
}

export function authenticate(request: Request, env: Record<string, unknown> = process.env): Editor | null {
  const supplied = Buffer.from(request.headers.get("authorization") ?? "");
  if (!supplied.length) return null;
  const accounts: [string, boolean, EditorRole, unknown][] = [
    ["Owner", true, "owner", env.PORTAL_OWNER_KEY],
    ["Editor", false, "editor", env.PORTAL_EDITOR_KEY],
    ["Targets", false, "targets", env.PORTAL_TARGETS_KEY],
  ];
  // Each additional editor or targets collaborator receives a distinct, revocable credential.
  for (const [variable, secret] of Object.entries(env)) {
    const editorMatch = /^PORTAL_EDITOR_KEY_([A-Za-z0-9_]+)$/.exec(variable);
    if (editorMatch) {
      accounts.push([editorMatch[1], false, "editor", secret]);
      continue;
    }
    const targetsMatch = /^PORTAL_TARGETS_KEY_([A-Za-z0-9_]+)$/.exec(variable);
    if (targetsMatch) accounts.push([targetsMatch[1], false, "targets", secret]);
  }
  for (const [name, owner, role, secret] of accounts) {
    if (typeof secret !== "string" || !secret.trim()) continue;
    const expected = Buffer.from("Bearer " + secret.trim());
    if (expected.length === supplied.length && timingSafeEqual(supplied, expected)) {
      return { name, owner, role };
    }
  }
  return null;
}
