import { timingSafeEqual } from "node:crypto";

export type Editor = { name: string; owner: boolean };

export function authenticate(request: Request): Editor | null {
  const supplied = Buffer.from(request.headers.get("authorization") ?? "");
  if (!supplied.length) return null;
  const accounts: [string, boolean, string | undefined][] = [
    ["Owner", true, process.env.PORTAL_OWNER_KEY],
    ["Editor", false, process.env.PORTAL_EDITOR_KEY],
  ];
  // Each additional editor receives a distinct, revocable credential.
  for (const [variable, secret] of Object.entries(process.env)) {
    const match = /^PORTAL_EDITOR_KEY_([A-Za-z0-9_]+)$/.exec(variable);
    if (match) accounts.push([match[1], false, secret]);
  }
  for (const [name, owner, secret] of accounts) {
    if (!secret?.trim()) continue;
    const expected = Buffer.from("Bearer " + secret.trim());
    if (expected.length === supplied.length && timingSafeEqual(supplied, expected)) return { name, owner };
  }
  return null;
}
