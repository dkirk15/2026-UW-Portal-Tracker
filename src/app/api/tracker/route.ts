import { NextResponse } from "next/server";
import { getTracker } from "@/lib/store";

export const dynamic = "force-dynamic";

export async function GET() {
  try {
    const tracker = await getTracker();
    return NextResponse.json(tracker, { headers: { "Cache-Control": "no-store" } });
  } catch (error) {
    console.error("tracker read failed", error);
    return NextResponse.json({ error: "Could not load the tracker" }, { status: 500 });
  }
}
