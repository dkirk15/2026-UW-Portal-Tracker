import { publish } from "@/lib/store";

export function POST(request: Request) {
  return publish(request, "restore");
}
