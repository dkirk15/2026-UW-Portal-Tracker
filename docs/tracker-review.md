# UW football portal tracker review

December 19, 2026 · GitHub main at `290efc2` plus the local Transfers changes

## Implementation update

The analysis below records the original review and first Transfers implementation. The subsequent local changes address the first three priorities and supersede the earlier permissions, coverage and reset descriptions.

- Shared writes require an owner or editor key. Only owners may restore or reset. Writes use a transaction with a locked revision, a change log and a recoverable prior snapshot. Readers refresh on focus and once a minute while visible. New status edits require evidence. Historic edits without sources still need editorial review.
- Full Roster reconciles 99 online UW records with four additional bowl-guide players and 26 high school signees. Incoming transfers are added separately. Portal totals now cover the extended roster. The original chart and production still cover 50 unique players. The [roster](https://gohuskies.com/sports/football/roster/2026), [bowl guide](https://gohuskies.com/documents/download/2026/12/8/2026_UW_FB_Indy_Bowl_Guide.pdf) and [signing release](https://gohuskies.com/news/2026/12/2/uw-football-adds-25-high-school-athletes-on-signing-day) are point-in-time sources.
- 2027 Depth lists projected starters, candidates, openings and returning experience. Readers can include Waiting players and experiment privately. Changes have no effect on shared records.
- Thirteen automated tests and the production build passed. Chrome checks covered read-only browsing, sign-in, transfer management, off-chart status updates, projected picks and owner recovery. The hosted environment and live PostgreSQL remain untested.

See the [current setup guide](../README.md) for access, recovery, the editorial queue and optional monitoring alerts. The original findings below describe an earlier version.

## Original product verdict

Keep the formation as the signature view. A reader can see where someone played, who shared the job and how much of Washington’s production is returning. The biggest opportunity is to connect each credible report to **what changed at that position**. The largest immediate risk is that readers and editors currently have the same power over the shared depth chart.

Build for three visits. A fan arriving from a post wants to verify the news. A fan returning tomorrow wants to see what changed since yesterday. A fan studying the team wants to know which positions have experience coming back. The app is strongest on the third visit.

## What the current numbers actually mean

The Dec 18 seed has 50 people across 55 chart appearances. Of those, 18 are Back, eight Waiting, five Graduating and 19 Unmarked. None are initially marked NFL Draft or Portal out. The corrected total is 16 unique returning starters and co-starters. The handwritten DCB note identifies a backup defensive tackle. Specialists also qualify. Unit totals can overlap. These counts describe a marked bowl chart, not the entire UW roster.

- **Offensive line is the best first case for a position story.** Four returning players account for 40 of 60 team line starts. Two graduating linemen account for 18 more. Two starts fall outside this chart. Show an incoming lineman’s prior starts next to those 18 departing starts, with school and season attached. Let the reader assess fit without assigning a starting job.
- **The secondary has a meaningful range of outcomes.** Six of 13 team interceptions are Back. Five more belong to Waiting players across the defense. Show the potential range of six to eleven, with the players behind it. Label this as a scenario, separate from confirmed totals.
- **Coverage changes the denominator.** The snapshot returns 5,263 of 8,764 listed offensive snaps and 4,376 of 8,654 listed defensive snaps. Those denominators cover the chart. Four specialists lack public snap numbers. Preserve missing values as unknown.
- **The passing total checks out.** The [UW cumulative statistics](https://gohuskies.com/sports/football/stats/2026) show 2,452 passing yards from Demond Williams Jr. and 58 from Dezmen Roebuck. Together they produce the app’s 2,510 returning yards out of 3,224. The official 1,203 rushing yards and 4,427 total yards also agree. This was a spot check. I did not independently revalidate every player, PFF figure or eligibility decision.

## What changed locally

The Transfers view at `/#portal` shows sourced incoming players, chart departures, a net count and a position breakdown. Each incoming record has a school, position group, stage, announcement date and link. It can be corrected or removed. The board counts each incoming record once from commitment through enrollment. The names and schools are searchable. At the time of review, [A to Z Sports](https://atozsports.com/cfb-roster-builder/teams/washington/transfer-portal/) listed zero UW additions for 2027. No names were seeded.

The new table is separate from `player_status`. That preserves the historic chart and excludes transfers from returning production. Edits check a revision so a stale form cannot silently overwrite a newer record. Local development can edit on localhost with PGlite. Other environments require a configured editor key. The key is a temporary mechanism for a small editorial team and provides no individual attribution. Existing roster permissions are unchanged.

The other views now have shareable hashes. Roster “Show all” clears all filters, loading failures offer a retry, and the Production explanation stays accurate when statuses change.

## Findings in release order

### 1. Protect shared data before promoting the public URL

**Critical if publicly reachable.** [Status](../src/app/api/status/route.ts) validates player and status. [Reset](../src/app/api/reset/route.ts) restores the entire snapshot. Neither checks editor identity. The confirmation dialog is a browser affordance. An upstream access gate may exist, but the repository supplies none for these writes. A visitor could change the shared figures everyone sees.

Make public browsing read-only, give named editors permission to publish, and reserve snapshot restoration for an owner. Check permissions on the server for all mutations. Keep fan scenarios in personal storage. Record author, prior state, new state, source and time for each published change. Keep retractions in history. Require a restore preview and make it reversible. Verify that anonymous writes fail, stale writes conflict and authorized restores preserve arrivals.

### 2. Cover the whole roster and distinguish reported intent from a move

**High.** [The roster](../src/lib/roster.ts) contains only bowl-chart players. [The store](../src/lib/store.ts) rejects unknown IDs. [Sports Illustrated reported](https://www.si.com/college/washington/football/huskies-reportedly-lose-edge-rusher-to-coming-portal-01m9vfeamztv) that edge Devin Hyde planned to enter the portal. He is absent from the 50. That report illustrates why a zero chart count cannot establish zero program activity. Intent alone should never be labeled a completed transfer.

Add a season roster independent of depth-chart slots, including players with no slot. Give every person a durable ID. Store dated events for announced intent, entry, withdrawal, destination commitment, signing and enrollment. Derive the current state from reviewed events. Keep visits, offers and targets on a separate watchlist. A withdrawal must reverse the portal count without erasing the initial report. Never count an incoming commit a second time when he signs. Distinguish eligibility, draft decisions and transfer activity so a senior can pursue the draft without being counted twice as a loss.

### 3. Show the source, freshness and consequence of every change

**High.** Current roster statuses have a shared timestamp and a general credit. They lack individual sources. [Migration 002](../migrations/002_split_gone_status.sql) converted five known legacy departures to Graduating and other Gone rows to Unmarked. Review any previously customized database against a backup or editor notes. The migration cannot reconstruct the original reason. A database initialization timestamp is also a poor proxy for editorial review.

Put a concise “Since your last visit” feed above the formation, with a source, date in Pacific time and old and new state. Show both the time of the report and the last time an editor checked it. Prioritize official UW announcements and player statements. Label attributed reporting and corrections. Provide a review queue for conflicting sources. Start with manual curation, then automate discovery and deduplication. Avoid automatic publication from headlines.

### 4. Make concurrent edits and resets reliable

**High.** [TrackerApp](../src/components/TrackerApp.tsx) makes optimistic edits and replaces the entire status map on each response. Two overlapping requests can finish in reverse order and leave a stale screen. A second browser does not refresh on its own. [The store](../src/lib/store.ts) reads data and metadata separately. Reset issues 50 separate upserts without a shared transaction. A failure midway can leave a partially reset chart.

Use a transaction for the change, revision and history row. Batch the reset and return one consistent snapshot. Reject stale versions and ignore out-of-order responses. Refresh on tab focus and use a conditional version check while visible. Test with two browser contexts, delayed responses and a forced reset failure. A reader should see either the old or new snapshot in full.

### 5. Make search and mobile navigation dependable

**Medium.** [The formation](../src/components/DepthChartBoard.tsx) dims unmatched starters, while reserves stay collapsed. Searching for backup Elijah Brown can leave the matching name hidden. The Production screen also presents roster filter controls that do not filter the metrics. Dialogs declare modality but lack explicit focus containment and restoration.

Reveal matching reserves and show the number of unique matches. Offer a clear action when none match. Use read-only summary labels on Production or make the filter effect explicit. Use native modal dialogs or equivalent focus management. Test keyboard navigation, Escape, focus return, long names, 200% zoom and screen readers. Distinguish tapping a player for stats from editing a status.

### 6. Improve speed, discovery and durability

**Medium.** [The home page](../src/app/page.tsx) renders a client shell before loading the tracker. Transfers then fetches arrivals. Initial HTML has no player list. Hash links are useful for sharing in a browser, but crawlers and social previews receive the same URL content. [The store](../src/lib/store.ts) runs four SQL statements on an already seeded read, including an insert attempt. Empty initialization adds 50 sequential inserts. [Database setup](../src/lib/db.ts) uses memory in standalone production without PostgreSQL.

Seed in bulk during migration. Load public data once on the server with a versioned response. Fetch independent sections concurrently. Give each season and player a stable path, descriptive title and social image. Lazy-load detailed stat drawers if bundle measurements justify it. Require a durable production database, test backup restoration, and alert on stale data or failed imports. Track initial render time, update latency and error rates on actual mobile connections before optimizing further.

### 7. Keep the data maintainable across seasons

**Medium.** [Stats](../src/lib/stats.ts) and [snaps](../src/lib/snaps.ts) maintain parallel name maps. Unknown names and duplicates are silently skipped. The 51 stat rows currently represent 50 players because Roebuck has two roles. The duplicate is intentional and currently counted correctly. Future conflicting rows could silently depend on source order. The OL list, 60 starts, position group rules, year and bowl copy are spread across files.

Move season settings and role mappings into one validated dataset. Use stable IDs for joins. Flag unmapped records, mismatched duplicate stats, missing denominators and unresolved source dates at import. Preserve the distinction between a true zero and an unpublished figure. The incoming editor currently deduplicates only by season, normalized name and school. Aliases still require review. Confirm redistribution rights before expanding third-party stat displays.

## How to stand out

[On3](https://www.on3.com/college/washington-huskies-20319/football/2026/transfers/) offers a timeline and rankings. [A to Z Sports](https://atozsports.com/cfb-roster-builder/teams/washington/transfer-portal/) offers shareable roster building. [UW Dawg Pound](https://www.uwdawgpound.com/washington-football/72835/transfer-portal-tracker-2-0) gives recruits context. Washington-specific depth and evidence are the clearest opportunity here.

1. **First release** — Separate publishing from fan experimentation. Add the full roster, evidence per change, corrections and a shareable daily digest. Measure what fraction of published moves have sources and how long corrections take.
2. **Next release** — Make each position row expandable. Show returning snaps, departures, unresolved decisions and prior-school experience for arrivals. Surface starts, eligibility when verified and one position-specific stat. Keep prior-school production separate from UW retention. Let fans open the affected formation spot.
3. **After the data is dependable** — Add a private “What if?” depth chart with shareable frozen scenarios. Offer opt-in alerts for a player or position. Keep historical seasons accessible so fans can compare projections with actual participation. Measure repeat visits and shares alongside stale records and correction rates.

## Verification and limits

The original eight tests passed before changes. Eleven tests now cover the original snapshot, migrations, production, arrival validation, position reconciliation, write authorization, duplicate and stale edits, reset isolation and removal. The production build passed. Chrome checks exercised add, reload, edit, search, removal, roster filtering, a repeated-player departure and the formation. Checked transfer layout at 320, 375, 768 and 1280 CSS pixels. Development and production checks used isolated PGlite data. The production dependency audit reported no known vulnerabilities at review time.

No hosted deployment, production data, external authentication layer, live PostgreSQL, paid data feed, real phone or screen reader was tested. The code review and local smoke tests do not establish production capacity or current public accuracy.
