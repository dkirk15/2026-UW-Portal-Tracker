import { NextResponse } from "next/server";
import { resetTracker } from "@/lib/store";

export const dynamic = "force-dynamic";

export async function POST() {
  try {
    const tracker = await resetTracker();
    return NextResponse.json(tracker);
  } catch (error) {
    console.error("reset failed", error);
    return NextResponse.json({ error: "Could not reset the tracker" }, { status: 500 });
  }
}
