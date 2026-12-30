import { getTargetsPayload } from "@/lib/targetsStore";

export const dynamic = "force-dynamic";

export async function GET() {
  try {
    const payload = await getTargetsPayload(process.env);
    return Response.json(payload, { headers: { "Cache-Control": "no-store" } });
  } catch (error) {
    console.error("targets read failed", error);
    return Response.json({ error: "Could not load portal targets." }, { status: 500 });
  }
}
