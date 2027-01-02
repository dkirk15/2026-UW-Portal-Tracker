# UW Husky Football Portal Tracker

**[Open the live tracker](https://uw-portal-tracker.dkirk15.workers.dev)** · [Transfers](https://uw-portal-tracker.dkirk15.workers.dev/#portal) · [2027 depth](https://uw-portal-tracker.dkirk15.workers.dev/#projected)

Interactive tracker inspired from Dave "Softy" Mahler's marked-up 2026 Husky Depth Chart for Washington vs. Arizona State at the Independence Bowl.

- Yellow = Back
- Pink or unmarked = Waiting
- X = Gone, now split into Graduating, NFL Draft, and Portal out

The original snapshot has 18 returning players, including 16 unique returning starters and co-starters across offense, defense and special teams. Derek Colman-Brusa is a backup at defensive tackle. Status edits are saved on the server and shared across reloads and devices.

Returning production uses official GoHuskies 2026 stats through the 12-game regular season. Players marked Back are counted once, including Dezmen Roebuck, Geirean Hatchett, Jeron Jones, and Hunter Green. The handwritten `+ DCB` note is Derek Colman-Brusa.

Snap counts are PFF 2026 regular-season totals for listed players. Tyler Robles, Hunter Green, Luke Dunne, and Ryan Kean have no public PFF snap counts, so the tracker shows those as unpublished.

## Finding your way around

Open **Overview** for unit and transfer counts. The default **Depth Chart** keeps the formation, list and projection together. Tap a position’s depth button for backups or open a player to move through that position. Search and status filters reveal backups automatically. Use the header’s Night or Day button to save a theme locally. The palette follows the [UW Athletics guide](https://gohuskies.com/documents/download/2026/3/25/25_26_UW_ICA_Brand_Guidelines.pdf#page=5). Yellow and pink preserve the original chart markings.

## Tracking transfers

Open **Transfers** or share the site URL ending in `/#portal`. Use **Add transfer** for a 2027 UW commitment, signing or enrollment. Enter the previous school, position group, announcement date and a public HTTPS source. Update the same player as the stage changes. Use **Edit → Remove** to retract a listing. Editors can also review imported reports when monitoring is configured.

Mark any 2026 player **Portal out** from Full Roster. Publishing reported intent also marks the player **Portal out** and displays a **Reported** badge beside the source. Net listed counts tracked arrivals minus all roster players marked Portal out. Returning production lists departing bowl-chart players under each stat they contributed to. Bars show positive totals by status, with signed values in the key. Other covers the difference between the team total and listed players. A chart reset restores the original 50 statuses and clears their source overrides.

## Roster and projections

- **Depth Chart → 2026 Field** (`/#chart`) and **2026 List** (`/#list`) cover the original 50 players at 55 spots. Production uses the same population and keeps its original denominators.
- **Full Roster** (`/#roster`) tracks 103 people from the [online roster](https://gohuskies.com/sports/football/roster/2026) and [bowl guide](https://gohuskies.com/documents/download/2026/12/8/2026_UW_FB_Indy_Bowl_Guide.pdf), plus [26 December signees](https://gohuskies.com/news/2026/12/2/uw-football-adds-25-high-school-athletes-on-signing-day) and saved transfers. The 2027 filter includes returning players, signees and transfer commitments. Source data was checked December 19, 2026. Keep the JSON files in `src/data` and existing player IDs stable when updating these snapshots. Preserve bowl-chart aliases.
- **2027 Projection** (`/#projected`) promotes returning players by original chart order and lists newcomers as candidates. Try different starters and optionally include Waiting players. Leaving the view clears private selections. UW roster positions determine position groups. Experience totals include only known bowl-chart snaps or OL starts. No prior-school production is counted as returning UW production.

## Portal targets (`/#targets`)

Open **Targets** (`/#targets`) for position-by-position transfer targets synced from a shared Google Sheet and automatically enriched with public PFF NCAA position rank, snap totals, height/weight, and profile links (both FBS and FCS). Optional numeric PFF grades are read strictly from an optional `PFF Grade` column in the sheet.

Configure `GOOGLE_SHEETS_SPREADSHEET_ID`, `GOOGLE_SHEETS_API_KEY`, optional `TARGETS_ATTRIBUTION`, and an optional targets-only collaborator key (`PORTAL_TARGETS_KEY_<NAME>`) so curators can trigger manual syncs without gaining access to UW roster edits. See [docs/portal-targets-sheet-guide.md](docs/portal-targets-sheet-guide.md) for the full setup guide.

## Editor access and recovery

Every environment starts read-only unless a server-side key is configured. Use long independent random values. Place local credentials in the ignored `.env.local` file and configure separate production secrets through your host. Use HTTPS on the public site. Never use a public Next.js environment prefix for credentials.

- Set `PORTAL_OWNER_KEY` for the owner. Only the owner can reset the bowl chart or restore history.
- Set one `PORTAL_EDITOR_KEY_<NAME>` per editor, such as `PORTAL_EDITOR_KEY_ALEX`. The suffix identifies the editor in history. The original `PORTAL_EDITOR_KEY` is also supported as a single generic editor. Rotate or remove an individual key and restart the server to revoke access.
- Open **Editor sign-in** near the footer and enter your key. The browser keeps it in memory until sign-out or reload. Edit a status and provide a public HTTPS source before publishing. The Transfers tab offers Add, Edit and Remove when signed in.
- **Refresh queue & history** lists changes since migration 004. **Restore before** restores all tracked statuses, sources and arrivals to the state just before a selected change. That also reverses later changes. Restoration records a new change and keeps prior history. It cannot restore edits from before logging began.
- All writes require the current tracker version. Stale edits are rejected. Reload and sign in again before retrying. Public views refresh on focus and every minute while visible. Automatic publication is disabled by default.

## Cloudflare production

The public site runs on the `uw-portal-tracker` Worker. Vite builds the same React components used by Next.js. The Worker serves the API with a separate D1 database, `uw-portal-tracker-2027`. Each published change appends a version containing status overrides, sources and arrivals. A unique revision prevents concurrent writers from silently replacing one another. Revision zero uses the bundled seed. D1 and the Next.js database are independent.

Use **Editor sign-in** near the footer. The production owner credential is a Cloudflare Worker secret. Keep a private copy in a password manager. Never commit it. Cloudflare hosting does not use the Next.js development key.

Pushing to `main` automatically runs [Deploy tracker to Cloudflare](https://github.com/dkirk15/2026-UW-Portal-Tracker/actions/workflows/deploy.yml). The workflow tests, type-checks, builds and validates the Worker before deploying the tested package. It then checks the public site, tracker API and editor access. Other branches do not deploy. Use **Run workflow** on the latest `main` commit to retry a release.

GitHub's `production` environment is restricted to `main`. Only the publish step receives `CLOUDFLARE_ACCOUNT_ID` and `CLOUDFLARE_API_TOKEN`. Rotate the deployment token in Cloudflare and update its GitHub environment secret together. Keep editor and owner keys in Cloudflare Worker secrets. This workflow does not apply PostgreSQL migrations or publish Next.js-only API routes.

The schema in [cloudflare/schema.sql](cloudflare/schema.sql) is already installed on the live database. Apply it to a new empty D1 database when provisioning a separate environment and change the binding accordingly. The integration test creates an isolated database in Miniflare and exercises concurrent changes, sources, permissions, transfer edits, resets and restoration. The Next.js PostgreSQL migrations do not apply to D1.

### Google Analytics (GA4)

Production builds embed `VITE_GA_MEASUREMENT_ID` during `npm run cf:build` (via `vite.config.mts`). In GitHub Actions, set `VITE_GA_MEASUREMENT_ID` as a repository or `production` environment variable (`vars.VITE_GA_MEASUREMENT_ID`) — when unset, analytics stays completely inactive with zero network requests.

- **Allowed hosts:** Runs only on `dawgportal.com` and `www.dawgportal.com` (never on `localhost`, `*.workers.dev`, or local Next.js dev).
- **Tracked signals:** Virtual `page_view` events for SPA views and dashboard sections (`/`, `/portal`, `/rooms`, `/production`, `/roster`, `/targets`, `/targets/<position>`, `/chart`, `/projected`, `/list`), `player_stats_open` when opening the player stats drawer, and GA4 built-in Enhanced Measurement (turn off "Page changes based on browser history events" in your GA4 web stream settings to avoid duplicate hash-change page views).
- **Privacy & exclusions:** Disables Google Signals and ad personalization (`allow_google_signals: false`, `allow_ad_personalization_signals: false`), suppresses tracking while signed in as an editor (`window["ga-disable-<ID>"] = true`), and supports per-browser opt-out via `https://dawgportal.com/?ga_opt_out=1` (clear with `?ga_opt_out=0`).
- **Verification:** Visit `https://dawgportal.com/?ga_debug=1` to enable GA4 `debug_mode` for DebugView (works even in an opted-out browser without clearing the opt-out flag).

## Automated X monitoring (Grok quorum & Portal Bot)

The Cloudflare Worker and Next.js API share the 16-account list in `src/lib/sources.ts` (5 UW-specific accounts plus 11 national/regional accounts grouped under `on3`, `247_cbs`, and `espn` so same-network accounts count as one outlet):

- **UW-specific:** `@UW_Football` (official), `@ChristianCaple` (On Montlake), `@ANYamashita` (Seattle Times), `@UWFanNation` (SI Huskies), `@UWHuskiesWire` (UW Huskies Wire)
- **National/regional (UW filter required):** `@TransferPortal`, `@PeteNakos`, `@walexander`, `@Hayesfawcett3`, `@BrandonHuffman` (`on3`); `@247SportsPortal`, `@mzenitz`, `@chris_hummer`, `@CfbRalb` (`247_cbs`); `@max_olson`, `@PeteThamel` (`espn`)

Key automation rules:
- Single high-trust reports (`@UW_Football`, `@ChristianCaple`, `@ANYamashita`, On3, 247/CBS, ESPN) auto-publish as **Reported** across all forward moves and auto-upgrade to **Confirmed** on a second independent outlet or direct `@UW_Football` confirmation. Local aggregators (`@UWFanNation`, `@UWHuskiesWire`) require a second outlet.
- Reversals (`back → portal`) and `portal_withdraw` auto-publish on direct `@UW_Football` or 2+ independent outlets (with zero conflicts) and send a high-priority webhook. Denials (`conflict`) always freeze withdrawals and queue post-publish disputes for manual confirmation without silently reverting.
- `POST /api/bot/publish` and `POST /api/bot/undo` enable direct pushes and targeted single-record undo from Portal Bot (`PORTAL_OWNER_KEY` or `PORTAL_EDITOR_KEY_PortalBot`). `POST /api/ingest/reports` accepts structured observations (including `amplifyingUrls` and `echoStance`) through the quorum engine. See [docs/portal-bot-skill.md](docs/portal-bot-skill.md) for the full contract and skill prompt.

On Cloudflare, `cloudflare.config.ts` declares an hourly staggered cron trigger (`30 * * * *`) with Worker observability enabled (`logs` and `traces`). Polling runs in 2 focused batches (5 UW + 11 national, automatic `<=10` fallback on HTTP `400`) outside the D1 optimistic lock, guarded by a D1 lease and one fresh-reload retry on `409`. Use `{"dryRun":true}` on `POST /api/ingest` to preview decisions without saving reports, changing the roster, or sending alerts.

Configure these server environment variables / Cloudflare Worker secrets (never commit keys):

- `XAI_API_KEY`: xAI API key from console.x.ai (required for cron polling and `POST /api/ingest`).
- `XAI_MODEL`: Optional model override (defaults to `grok-4-1-fast`).
- `XAI_MAX_TURNS`: Optional cap on `x_search` tool-call turns per batch (defaults to `3`).
- `CRON_SECRET`: Bearer token authorizing external `POST /api/ingest` and `POST /api/ingest/reports` calls.
- `CRON_INGEST_DISABLED`: Set to `true` to pause the hourly Cloudflare Cron Trigger off-season without redeploying.
- `PORTAL_EDITOR_KEY_PortalBot`: Dedicated revocable key enabling Portal Bot direct publish, auto-published undo, and report ingestion.
- `AUTO_PUBLISH_ENABLED`: Set to `true` only after verifying dry runs; defaults to `false` (queue-only mode).
- `ALERT_WEBHOOK_URL` / `ALERT_WEBHOOK_SECRET` / `ALERT_WEBHOOK_HEADER`: Optional webhook settings for auto-published, high-priority, and newly queued alerts (retried once on `5xx`/network error).

Signed-in editors can inspect pending and auto-detected items in **Editor sign-in → Quorum review queue** to approve, verify, dismiss, or (owner only) undo changes. Migration `005_source_ingestion.sql` creates the supporting PostgreSQL/PGlite tables.

## Next.js local development and alternative PostgreSQL deployment

```bash
npm ci
npm test
npm run dev
```

For isolated development, leave `DATABASE_URL` and `CURSOR_APP_ID` unset. Development PGlite stores records under `.pglite/` and runs migrations on first access. A standalone production process without a database uses temporary memory. A published Cursor app requires a database.

For persistence in production, provide PostgreSQL via `DATABASE_URL`. The build runs `node scripts/migrate.mjs` after Next compiles. Supply the database environment to the migration process before serving traffic, including migrations 003 for transfers and 004 for versioned changes. Run migrations with the intended database environment explicitly set. The standalone migration script does not load Next.js environment files.

See the [December 2026 review](docs/tracker-review.md) for coverage limits, priorities and validation.

## Source

Dave "Softy" Mahler, [@Softykjr](https://x.com/Softykjr), December 18, 2026:
https://x.com/Softykjr/status/2134131990463185226
