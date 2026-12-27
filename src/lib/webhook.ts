export type WebhookConfig = {
  url?: string;
  secret?: string;
  headerName?: string;
  fetchImpl?: typeof fetch;
  retryDelayMs?: number;
};

export type WebhookEvent = "auto_published" | "high_priority_change" | "review_queued" | "bot_published" | "bot_undone";

export type PortalWebhookPayload = {
  event: WebhookEvent;
  priority: "normal" | "high";
  revision?: number | null;
  candidateId?: number | null;
  label: string;
  playerId?: string | null;
  moveType?: string | null;
  certainty?: string | null;
  reason: string;
  outlets?: string[];
  urls?: string[];
  actions?: string[];
};

export type WebhookResult = {
  ok: boolean;
  status?: number;
};

export async function sendPortalWebhook(
  config: WebhookConfig,
  payload: PortalWebhookPayload,
): Promise<WebhookResult> {
  const url = config.url?.trim();
  if (!url || !url.startsWith("https://")) return { ok: false };

  const headers: Record<string, string> = { "Content-Type": "application/json" };
  const secret = config.secret?.trim();
  if (secret) {
    const customHeader = config.headerName?.trim();
    if (customHeader) {
      headers[customHeader] = secret;
    } else {
      headers["X-Webhook-Secret"] = secret;
      headers["Authorization"] = `Bearer ${secret}`;
    }
  }

  const tag =
    payload.event === "high_priority_change"
      ? `[HIGH PRIORITY${payload.revision ? ` #${payload.revision}` : ""}]`
      : payload.event === "auto_published"
        ? `[Auto-published${payload.revision ? ` #${payload.revision}` : ""}]`
        : payload.event === "bot_published"
          ? `[Bot published${payload.revision ? ` #${payload.revision}` : ""}]`
          : payload.event === "bot_undone"
            ? `[Undone${payload.revision ? ` #${payload.revision}` : ""}]`
            : "[Review queued]";

  const lines = [`${tag} ${payload.label}`, payload.reason, ...(payload.urls ?? [])].filter(Boolean);
  const text = lines.join("\n");
  const body = JSON.stringify({
    ...payload,
    site: "https://dawgportal.com",
    text,
    content: text,
  });
  const fetchImpl = config.fetchImpl ?? fetch;
  const retryDelayMs = config.retryDelayMs ?? 300;

  let lastStatus: number | undefined;
  for (let attempt = 0; attempt < 2; attempt += 1) {
    try {
      const response = await fetchImpl(url, { method: "POST", headers, body });
      lastStatus = response.status;
      if (response.ok) return { ok: true, status: response.status };
      console.warn(`portal webhook failed with HTTP ${response.status} (attempt ${attempt + 1}/2)`);
      if (response.status < 500 || attempt === 1) return { ok: false, status: response.status };
    } catch (error) {
      console.warn(`portal webhook request error (attempt ${attempt + 1}/2)`, error);
      if (attempt === 1) return { ok: false, status: lastStatus };
    }
    if (retryDelayMs > 0) {
      await new Promise((resolve) => setTimeout(resolve, retryDelayMs));
    }
  }
  return { ok: false, status: lastStatus };
}
