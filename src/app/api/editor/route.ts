import { authenticate } from "@/lib/editor";
import { sql } from "@/lib/db";

export async function GET(request: Request) {
  const editor = authenticate(request);
  if (!editor) return Response.json({ error: "Invalid editor key." }, { status: 403 });
  if (editor.role === "targets") {
    return Response.json({ ...editor, history: [] }, { headers: { "Cache-Control": "no-store" } });
  }
  const history = await sql("select revision, editor, description, changed_at from tracker_changes order by revision desc");
  return Response.json({ ...editor, history }, { headers: { "Cache-Control": "no-store" } });
}
