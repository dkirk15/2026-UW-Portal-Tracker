import { NextResponse } from "next/server";
import { setPlayerStatus } from "@/lib/store";
import { isStatus } from "@/lib/types";

export const dynamic = "force-dynamic";

export async function POST(request: Request) {
  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return NextResponse.json({ error: "Expected JSON" }, { status: 400 });
  }

  if (!body || typeof body !== "object") {
    return NextResponse.json({ error: "Expected a status update" }, { status: 400 });
  }

  const playerId = "playerId" in body ? body.playerId : undefined;
  const status = "status" in body ? body.status : undefined;
  if (typeof playerId !== "string" || playerId.length > 80 || !isStatus(status)) {
    return NextResponse.json({ error: "Invalid player or status" }, { status: 400 });
  }

  try {
    const result = await setPlayerStatus(playerId, status);
    if (!result.ok) {
      return NextResponse.json({ error: result.error }, { status: 404 });
    }
    return NextResponse.json(result);
  } catch (error) {
    console.error("status update failed", error);
    return NextResponse.json({ error: "Could not save that status" }, { status: 500 });
  }
}
