import { sql } from "@/lib/db";
import { publish, readArrivals } from "@/lib/store";

export function POST(request: Request) {
  return publish(request, "arrivals");
}

export async function GET() {
  return Response.json({ arrivals: await readArrivals(sql) }, { headers: { "Cache-Control": "no-store" } });
}
