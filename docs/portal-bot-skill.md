# Portal Bot Integration & Skill Spec (`dawgportal.com`)

DawgPortal uses **Option C (Hybrid Automation)**:

1. **Fast Lane (you → Portal Bot → live site):** When you paste a tweet/article into Portal Bot chat, Portal Bot checks `GET /api/tracker`, then calls `POST /api/bot/publish` directly — no web login, no polling wait, and any X account is accepted. Reply `"undo"` (or `"undo <rev>"`) in chat and Portal Bot calls `POST /api/bot/undo` to revert only that single record.
2. **Evidence Lane (Portal Bot hourly `:00` routine → quorum rules):** Portal Bot searches X natively (catching quote tweets and retweets it sees) and submits structured observations (with `amplifyingUrls` proof links when available) to `POST /api/ingest/reports`. DawgPortal runs deterministic context-aware UW guards, outlet-group deduplication, cross-outlet amplification consensus, post-publish denial alerts, and `Reported → Confirmed` upgrades.
3. **24/7 Safety-Net Lane (Cloudflare Cron Trigger, hourly at `:30`):** `uw-portal-tracker` runs a 2-batch 16-account `x_search` check on `30 * * * *` (staggered against Portal Bot's `:00` routine for ~30-minute daytime coverage at half the cost, with Cloudflare's 15-minute hourly CPU budget). Polling runs outside the optimistic D1 lock with a 2-minute lease and one fresh-reload retry on `409`.
4. **Webhook Alerts (DawgPortal → Portal Bot):** Background auto-publishes, high-priority reversals/withdrawals/denials, and newly queued review items push structured JSON directly to your Grok Bot Webhook Trigger (with HTTP status checking and 1 retry on `5xx`/network error). Direct `/api/bot/publish` and `/api/bot/undo` calls do **not** echo webhooks back unless `notify: true` is passed.

---

## 1. Cloudflare Worker Secrets & Variables

Configure these on the `uw-portal-tracker` Worker in Cloudflare (do **not** commit values to git):

| Variable / Secret | Required? | Purpose |
| --- | --- | --- |
| `PORTAL_OWNER_KEY` | Yes (existing) | Owner key (full access, restore, reset, direct bot publish, undo any revision) |
| `PORTAL_EDITOR_KEY_PortalBot` | **Yes (new)** | Dedicated revocable key for Portal Bot (`editor.name = "PortalBot"`). Only `Owner` and `PortalBot` can call `/api/bot/publish` or undo `auto_published` items via `/api/bot/undo`. |
| `CRON_SECRET` | Yes (existing) | Authorizes external calls to `POST /api/ingest` and `POST /api/ingest/reports` |
| `XAI_API_KEY` | Yes (existing) | Used by the Cloudflare Cron Trigger and `POST /api/ingest` |
| `XAI_MAX_TURNS` | Optional (`3`) | Caps `x_search` tool-call loop turns per batch (clamped `1–10`) |
| `AUTO_PUBLISH_ENABLED` | Yes (`"true"`) | Enables automatic publishing and `Reported → Confirmed` upgrades |
| `CRON_INGEST_DISABLED` | Optional (`"false"`) | Set to `"true"` in the Cloudflare dashboard to pause the hourly cron off-season without redeploying |
| `ALERT_WEBHOOK_URL` | Recommended | Your Grok Bot Webhook Trigger `https://...` URL |
| `ALERT_WEBHOOK_SECRET` | Recommended | Shared secret sent on outbound webhook requests |
| `ALERT_WEBHOOK_HEADER` | Optional | Custom header name for the secret (if omitted, sends both `X-Webhook-Secret` and `Authorization: Bearer <secret>`) |

---

## 2. API Reference (`https://dawgportal.com`)

All authenticated endpoints take `Authorization: Bearer <KEY>`.

### `POST /api/bot/publish` — Direct Publish (Immediate Live Update)
- **Auth:** `PORTAL_OWNER_KEY` or `PORTAL_EDITOR_KEY_PortalBot` **only** (standard editor keys like `PORTAL_EDITOR_KEY_Writer` return `403`, as does `CRON_SECRET`).
- **Defaults:**
  - `certainty` defaults to **`"reported"`** — pass `"confirmed"` explicitly when the source confirms the move.
  - `announced` defaults to today in **`America/Los_Angeles` (PT)**.
  - Direct pushes do **not** trigger outbound webhooks unless `"notify": true` is supplied.
  - Any stale `pending` queue items for the same player/status (or transfer at equal/earlier stage) are auto-dismissed.
  - Direct `"reported"` pushes use the standard fingerprint so a later independent outlet can still auto-upgrade them to `"confirmed"`.
- **Roster status payload:**
  ```json
  {
    "kind": "roster_status",
    "playerName": "Rahshawn Clark",
    "status": "portal",
    "certainty": "confirmed",
    "source": "https://x.com/player_or_insider/status/2135999999999999999",
    "sourceLabel": "@player_or_insider (X)",
    "reportedAt": "2026-12-27T18:30:00Z"
  }
  ```
- **Incoming transfer payload:**
  ```json
  {
    "kind": "arrival",
    "name": "Jordan Portal",
    "school": "Boise State",
    "position": "OL",
    "stage": "Committed",
    "certainty": "confirmed",
    "announced": "2026-12-27",
    "source": "https://x.com/TransferPortal/status/2135888888888888888"
  }
  ```

### `POST /api/bot/undo` — Targeted Single-Record Undo
- **Auth:**
  - `PORTAL_OWNER_KEY`: can undo any tracked revision.
  - `PORTAL_EDITOR_KEY_PortalBot`: can undo `auto_published` items and its own `"PortalBot"` edits.
  - Other staff editor keys: can undo **only** their own edits (cannot undo `auto_published` or `PortalBot` edits).
- **Body:** `{ "revision": 49 }` (or `{ "candidateId": 12 }`, or `{}` for the most recent eligible revision). Optional `"notify": true`.
- **Safety:** Restores **only** that single player or transfer from `revision - 1`. Refuses with `409` if that exact record changed again after `revision` (on both D1 and Postgres).

### `POST /api/ingest/reports` — Structured Evidence Submission (Quorum Engine)
- **Auth:** `PORTAL_EDITOR_KEY_PortalBot`, `PORTAL_OWNER_KEY`, or `CRON_SECRET`.
- **Body:**
  ```json
  {
    "dryRun": false,
    "fromDate": "2026-12-27",
    "reports": [
      {
        "url": "https://x.com/some_player/status/2135777777777777777",
        "handle": "some_player",
        "postedAt": "2026-12-27T18:15:00Z",
        "verbatimText": "Officially in the transfer portal from Washington.",
        "imageText": "Thank you Husky Nation...",
        "isCitationEcho": false,
        "citedHandle": null,
        "amplifiedByHandles": ["christiancaple", "transferportal"],
        "amplifyingUrls": [
          "https://x.com/christiancaple/status/2135777777777777778",
          "https://x.com/transferportal/status/2135777777777777779"
        ],
        "echoStance": "endorse",
        "moveType": "portal_entry",
        "certainty": "confirmed",
        "playerId": "elijah-brown",
        "rawPlayerName": "Elijah Brown",
        "previousSchool": null,
        "position": "QB",
        "reasoning": "Player post retweeted/quoted by ChristianCaple and TransferPortal"
      }
    ]
  }
  ```
- **Quorum & safety rules enforced server-side:**
  - **Same parent network = 1 outlet:** `on3`, `247_cbs`, `espn`.
  - **Stance rules:** Missing `echoStance` defaults to `"neutral"`. Direct monitored non-echo posts count normally even when `"neutral"`. Quote-tweets/citation echoes count toward consensus **only** when `"endorse"`; `"skeptical"` freezes auto-publish.
  - **`@UW_Football` Tier-1 fast-track:** Requires a direct `@UW_Football` status URL (`amplifiedByHandles` alone never sets `hasOfficial`).
  - **Unmonitored original post:** Accepted if ≥1 monitored handle appears in `amplifiedByHandles`/`amplifyingUrls` and the context-aware UW guard passes. Single-amplifier `Reported` requires a **beat or official** handle; `Confirmed` requires 2+ high-trust outlets (or 3+ total outlets).
  - **Server-side `pollGrokXSearch` proof requirement:** Automated xAI polls only accept amplifiers backed by validated `amplifyingUrls`.
  - **Reversals & withdrawals:** Auto-publish on `@UW_Football` or 2+ independent outlets (zero conflicts) with `high_priority_change`. Denials (`moveType: "conflict"`) always freeze withdrawals too, and post-publish denials queue a pending review item + `high_priority_change` webhook without silently reverting.
  - **Run diagnostics:** Returns `droppedReports`, `droppedSamples` (up to 5), and (on `POST /api/ingest` / cron) `postsFetched` and `partialError`.

### `GET / POST /api/candidates` — Review Queue Actions
- **Auth:** Any authenticated editor or owner (`undo` requires owner).

### `GET /api/tracker` — Public Readback
- Returns `revision`, `statuses`, `sources`, `statusMeta`, `arrivalMeta`, `arrivals`, and `summary`.

---

## 3. Ready-to-Paste Portal Bot Skill (for xAI Grok Bot App)

```markdown
# Skill: DawgPortal Automated Publisher

Base URL: https://dawgportal.com
Auth header: Authorization: Bearer $PORTAL_EDITOR_KEY_PortalBot

## 1. Direct User Tweet / Update ("Fast Lane")
Whenever the user sends a tweet URL, screenshot, or news link for UW football:
1. Extract the exact HTTPS URL and read any attached text/graphics (Notes app, commitment graphics).
2. First call `GET https://dawgportal.com/api/tracker` to check the player's or transfer's current status/certainty/source. If it already matches the exact status/stage, certainty, and source, reply that it is already up to date without posting.
3. Classify the move and set `certainty` explicitly (`"confirmed"` only for completed/official announcements; `"reported"` for plans/intent/single-source rumors):
   - Existing UW player: `kind: "roster_status"`, `playerName` (exact name or alias), `status` (`back`, `waiting`, `graduating`, `draft`, or `portal`), `certainty`, `source`.
   - Incoming college transfer: `kind: "arrival"`, `name`, `school`, `position`, `stage` (`Committed`, `Signed`, or `Enrolled`), `certainty`, `announced` (`YYYY-MM-DD` PT), `source`. If `school` or `position` is missing, ask the user in ONE concise reply first.
4. Call `POST https://dawgportal.com/api/bot/publish` immediately. Do NOT wait for web approval or run `/api/ingest`.
5. Reply concisely: `Live (#<rev>): <Player> → <Status> (<Certainty>) · Source: <handle> · Reply "undo <rev>" to revert.`

## 2. Chat Undo Command
Whenever the user replies `undo` or `undo <rev>`:
1. Call `POST https://dawgportal.com/api/bot/undo` with `{ "revision": <rev> }` (or `{}` if no number was given).
2. Report the undone revision, new revision, and restored status/summary.

## 3. Hourly X Monitoring Routine (Run on the Hour `:00`)
Search the 16 monitored accounts (5 UW: @UW_Football, @ChristianCaple, @ANYamashita, @UWFanNation, @UWHuskiesWire; 11 national: @TransferPortal, @PeteNakos, @walexander, @Hayesfawcett3, @BrandonHuffman, @247SportsPortal, @mzenitz, @chris_hummer, @CfbRalb, @max_olson, @PeteThamel):
1. For any retweet or quote-tweet of a player/reporter original post, populate BOTH `amplifiedByHandles` (lowercase handles without `@`) AND `amplifyingUrls` (exact tweet URLs when visible), plus `echoStance` (`"endorse"`, `"neutral"`, or `"skeptical"`).
2. Transcribe any relevant graphic/Notes-app text into `imageText`.
3. Submit candidates to `POST https://dawgportal.com/api/ingest/reports` with `{ "dryRun": false, "reports": [...] }`.
4. Do NOT call `POST /api/ingest` — Cloudflare Cron handles the staggered backup poll at `:30` past each hour.

## 4. Webhook Alert Handling
When triggered by DawgPortal's webhook:
- `auto_published`: Send a brief one-line FYI with the revision number and remind the user they can reply `undo <rev>`.
- `high_priority_change`:
  - If `moveType === "conflict"` (post-publish denial disputing a live record): clearly flag it, link the disputing post, and **ask the user before calling `/api/bot/undo`** (never auto-undo a live record on your own).
  - If a reversal/withdrawal was auto-published: highlight prominently with source links and `undo <rev>`.
- `review_queued`: Post the summary, hold reason, and tweet links. On user reply `approve <candidateId>` or `dismiss <candidateId>`, fetch `GET /api/tracker` (`revision`) and `GET /api/candidates` (`updatedAt`), then call `POST /api/candidates`.
```
