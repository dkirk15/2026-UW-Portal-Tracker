# Portal Targets Google Sheet Setup Guide

This guide explains how to connect a shared Google Sheet to the **Targets** workspace (`/#targets`) on `dawgportal.com`, collaborate safely with community target curators, and configure optional PFF Grade columns and scoped sync keys.

## 1. Create and Share the Google Sheet

1. Create **one** Google Sheet workbook (e.g., `UW 2027 Portal Targets`).
2. Add **one tab per position**. Supported tab names include `QB`, `RB`, `WR`, `TE`, `OL`, `OT`, `IOL`, `EDGE`, `DL`, `IDL`, `LB`, `CB`, `S`, `DB`, `ST` (common variants like `Running Backs`, `Edges`, `Safeties`, `Corners`, or `RB Targets` also work automatically).
3. Helper tabs starting with `_` (such as `_Info`, `_Notes`, `_Scratch`) or named `Info`, `README`, `Notes`, `Summary`, `Template`, or `Archive` are automatically ignored.
4. Set sharing permissions:
   - **Link access:** **Anyone with the link → Viewer** (so the Cloudflare Worker can read it via the Google Sheets API key).
   - **Collaborator access:** Invite your collaborator by email as **Editor**.

## 2. Tab Format & Optional Columns

The parser accepts the existing Discord screenshot format **as-is**, with zero reformatting required:

- **Tier divider rows:** Place a tier heading alone in Column A (e.g., `P4 STARTERS`, `G5/FCS`, `G5/FCS STARTERS`, `P4 BACKUPS`, `BACKUPS`). It also works when `P4 STARTERS` sits in cell `A1` on the same row as `TEAM` and the stat headers.
- **Unlabeled Notes & Status columns:** Blank header columns between `TEAM` and the first stat column are auto-classified:
  - Freeform intel (`offered by Scottie`, `followed by Walters`, `Injury`, `likely draft`) becomes **Notes / Connection**.
  - Status keywords (`Entering`, `Entered`, `Portal`, `Committed`, `Withdrawn`) become **Portal Status** and trigger the `Entering` pill + filter.
- **Dynamic position stats:** Any remaining labeled columns become sortable stat columns on that position tab. Duplicate `YARDS` and `TOUCHDOWNS` headers (such as RB rushing vs. receiving) are automatically disambiguated to `Rush Yds` / `Rush TD` and `Rec Yds` / `Rec TD`.
- **Optional labeled columns** (add anywhere in the header row whenever helpful):
  - `PFF Grade` (0–100 numeric score, e.g., from PFF+). Numeric overall grades are **only** read from this sheet column — the site never scrapes paywalled PFF+ grades.
  - `Tier`, `Notes`, `Status` (if you prefer explicit headers instead of divider rows / unlabeled columns).
  - `Height`, `Weight`, `Snaps` (when omitted on a position tab, these auto-fill in the compact subtitle under the player name from public PFF data).

### Optional Attribution (`_Info` Tab)

Add a tab named `_Info` (hidden or visible) with two columns:

| Key | Value |
| --- | --- |
| `Attribution` | `Curated with <Name> · Dub'd Up Huskies` |

If `_Info` is omitted, the `TARGETS_ATTRIBUTION` environment variable is used.

## 3. Configure Google Sheets API Key

1. Open [Google Cloud Console](https://console.cloud.google.com/) and create or pick a project.
2. Enable **Google Sheets API**.
3. Under **APIs & Services → Credentials**, create an **API key**.
4. Restrict the API key to **Google Sheets API** only.
5. Copy the **Spreadsheet ID** from the Google Sheet URL:
   `https://docs.google.com/spreadsheets/d/<SPREADSHEET_ID>/edit`

## 4. Configure Cloudflare Worker Secrets & Variables

Set these on the `uw-portal-tracker` Worker in Cloudflare (or in `.env.local` for Next.js local dev; never commit secrets):

| Variable / Secret | Required? | Purpose |
| --- | --- | --- |
| `GOOGLE_SHEETS_SPREADSHEET_ID` | Yes (to sync) | The `<SPREADSHEET_ID>` from the shared Google Sheet URL |
| `GOOGLE_SHEETS_API_KEY` | Yes (to sync) | Free Google Cloud API key restricted to Google Sheets API |
| `TARGETS_ATTRIBUTION` | Optional | Fallback credit line in the Targets header (overridden by `_Info` tab if present) |
| `PORTAL_TARGETS_KEY_<NAME>` | Optional | Scoped collaborator key (e.g., `PORTAL_TARGETS_KEY_Scout`). Lets them sign into **Editor tools** to click **Sync targets now** and inspect PFF match reports, while returning `403` on all UW roster, transfer, queue, reset, and restore endpoints |
| `CRON_TARGETS_SYNC_DISABLED` | Optional (`"false"`) | Set to `"true"` to pause hourly background target syncing off-season without redeploying |

## 5. How Syncing & Public PFF Enrichment Work

- **Hourly cron (`30 * * * *`):** Piggybacks on the existing Cloudflare Cron trigger.
- **Manual sync:** Any signed-in owner, editor, or `PORTAL_TARGETS_KEY_<NAME>` collaborator can click **Sync targets now** (or **Sync + refresh PFF**) inside **Editor tools**.
- **Public PFF enrichment:** For each school, the Worker looks up PFF's public NCAA team page (`fbs` + `fcs`) and caches it for **7 days** in `pff_team_cache` to stay fast and comfortably inside Cloudflare subrequest limits (up to 14 uncached schools fetched per sync). It extracts public **position rank & pool size**, **2026 snaps**, **height/weight**, and **PFF player profile link**.
- **Failure safety:** If the Google Sheet is temporarily unreachable or returns 0 valid targets, the error is logged in sync diagnostics and the previous live targets remain untouched on the website.
