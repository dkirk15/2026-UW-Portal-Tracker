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

Mark any 2026 player **Portal out** from Full Roster. Publishing reported intent also marks the player **Portal out** and displays a **Reported** badge beside the source. Net listed counts tracked arrivals minus all roster players marked Portal out. Analytics assigns a departing bowl-chart player’s production to the portal and shows each departing receiver’s catches, yards and touchdowns. A chart reset restores the original 50 statuses and clears their source overrides.

## Roster and projections

- **Depth Chart → 2026 Field** (`/#chart`) and **2026 List** (`/#list`) cover the original 50 players at 55 spots. Production uses the same population and keeps its original denominators.
- **Full Roster** (`/#roster`) tracks 103 people from the [online roster](https://gohuskies.com/sports/football/roster/2026) and [bowl guide](https://gohuskies.com/documents/download/2026/12/8/2026_UW_FB_Indy_Bowl_Guide.pdf), plus [26 December signees](https://gohuskies.com/news/2026/12/2/uw-football-adds-25-high-school-athletes-on-signing-day) and saved transfers. The 2027 filter includes returning players, signees and transfer commitments. Source data was checked December 19, 2026. Keep the JSON files in `src/data` and existing player IDs stable when updating these snapshots. Preserve bowl-chart aliases.
- **2027 Projection** (`/#projected`) promotes returning players by original chart order and lists newcomers as candidates. Try different starters and optionally include Waiting players. Leaving the view clears private selections. UW roster positions determine position groups. Experience totals include only known bowl-chart snaps or OL starts. No prior-school production is counted as returning UW production.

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

## Automated X monitoring (Grok quorum)

The Cloudflare Worker and Next.js API share the account list in `src/lib/sources.ts`. They monitor `@UW_Football` (official), `@ChristianCaple`, `@LockedOnHuskies`, `@dubduphuskies`, `@ANYamashita` and `@Hayesfawcett3`. A confirmed move requires an official `@UW_Football` confirmation or two independent outlets. Withdrawals, conflicts, reversals and changes to editor-verified records require review.

For national reports from `@Hayesfawcett3`, the post text must identify the player and UW. Roster moves must match the UW directory by name. Incoming college transfers need explicit transfer language and UW as the destination. Ambiguous posts are dropped before review. Changing an external bot's watchlist does not change the site's search. A POST to `/api/ingest` starts a separate search and returns per-player `decisions` for new items. An empty list means no new decision was returned.

With auto-publishing on, one monitored account reporting either intent or entry can trigger a **Reported** portal departure for a matching Waiting player on the full roster. The report must be within 48 hours and pass the identity, source and conflict checks. Reposts count once, with the original reporter credited when available. A second independent confirmation of entry or official confirmation upgrades the departure to **Confirmed** without counting the player twice. Intent alone cannot confirm entry.

On Cloudflare, an owner can recheck a saved pending entry by posting `action: "reprocess"`, `candidateId`, the item's `updatedAt` and current tracker `version` to `/api/candidates`. This applies the same publishing rules to that item's stored evidence without running another X search.

Cloudflare stores attribution and certainty with each new revision. Earlier D1 revisions with only a URL retain that link without an invented confirmation. Unpublished queue items do not count. The first authorized queue request creates the private D1 tables `review_state` and `review_items` automatically. No PostgreSQL migrations are needed on Cloudflare.

For scheduled checks, configure an external scheduler to POST JSON `{}` to `/api/ingest` with the `Authorization: Bearer <CRON_SECRET>` header. The deployment itself does not start a schedule. Use `{"dryRun":true}` to preview decisions without saving reports, changing the roster or sending alerts. A dry run still uses the provider API. The Cloudflare owner’s Undo reverses just the automatic change if the record is still current. On PostgreSQL, Undo restores the preceding full snapshot.

Configure these server environment variables (e.g. in `.env.local` for local testing or your host's secrets manager — never commit keys):

- `XAI_API_KEY`: xAI API key from console.x.ai (required to poll X via `POST https://api.x.ai/v1/responses`).
- `XAI_MODEL`: Optional model override (defaults to `grok-4-1-fast`).
- `CRON_SECRET`: Bearer token authorizing scheduled `POST /api/ingest` calls (owners signed in with `PORTAL_OWNER_KEY` can also trigger dry-run or live checks from the editor panel).
- `AUTO_PUBLISH_ENABLED`: Set to `true` only after verifying dry runs; defaults to `false` (queue-only mode).
- `ALERT_WEBHOOK_URL`: Optional Discord/Slack webhook URL for newly queued or auto-published alerts.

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
