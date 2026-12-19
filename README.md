# UW Husky Football Portal Tracker

Interactive tracker built from Dave "Softy" Mahler's marked-up 2026 Husky Depth Chart for Washington vs. Arizona State at the Independence Bowl.

- Yellow = Back
- Pink = Waiting
- X = Gone
- Unmarked stays unmarked

The snapshot starts at 17 returning starters. Status edits are saved on the server and shared across reloads and devices.

Returning production uses official GoHuskies 2026 stats through the 12-game regular season. Players marked Back are counted once, including Dezmen Roebuck, Geirean Hatchett, Jeron Jones, and Hunter Green. The handwritten `+ DCB` note is Derek Colman-Brusa.

Snap counts are PFF 2026 regular-season totals for listed players. Tyler Robles, Hunter Green, Luke Dunne, and Ryan Kean have no public PFF snap counts, so the tracker shows those as unpublished. Use Depth Chart or Roster List to switch views.

## Local development

```bash
npm install
npm test
env -u DATABASE_URL npm run dev
```

Without `DATABASE_URL`, the app stores statuses in a local PGlite database under `.pglite/`.

## Source

Dave "Softy" Mahler, [@Softykjr](https://x.com/Softykjr), December 18, 2026:
https://x.com/Softykjr/status/2134131990463185226
