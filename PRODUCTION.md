# EasySchematic — Uplink production extension (v0.6.1)

Based on the user-provided upstream EasySchematic 0.45.1 source at c8d32816e3112ca14f3fc6fa7841403e00d0f046, copyright upstream authors, AGPL-3.0. This is a modified version, not a replacement editor. Changes: project-scoped production model, integrated menu and responsive workspace, automatic inventory, source assignment, supplemental items, checklists, CSV export, tests, Docker source packaging. See LICENSE for terms.

## Quick start
- Docker: extract the archive, create a .env containing UPLINK_PASSWORD (at least 12 characters; optionally UPLINK_USERNAME and UPLINK_BIND), run `docker compose up -d --build`, visit http://localhost:8080. The default bind is loopback; use an authenticated HTTPS reverse proxy for remote access. To go directly to the editor visit http://localhost:8080/app.
- Developer: Node 24 LTS recommended; `npm ci`, `npm run dev`, visit the URL printed by Vite.
- Build: `npm run build`. Docker also includes the corresponding source archive.
- Test: `npm test -- src/__tests__/production.test.ts`.

## Workflow
1. Open or create a schematic normally. In the top menu, choose **Production → Production Inventory**.
2. Open **Sources**; rename presets or add your actual company, lender, venue and rental provider.
3. Assign the source in each row or use bulk selection. Venue-provided devices default to the venue source.
4. Add standalone items (tools, extra cable, power accessories, batteries). Assign sources in the inventory list. Cable length edits update the native cable schedule; patch segment lengths are handled separately.
5. Exclude any logical link that is not a physical cable. Wireless and direct-attach links are automatically excluded from cable requirements; a logical NDI/Dante stream over existing network infrastructure needs manual exclusion. Native power reports remain available.
6. Choose Packing, Setup / unpacking, Teardown or Return. Packing/return aggregate like items from the same source; setup/teardown track individual connections. Teardown automatically hides items that were never marked unpacked in Setup / unpacking, and tracks only the unpacked quantity (for instance, 3 of 10 cables). Unused packed spares are still included on Return. CSV includes a Teardown required quantity. Venue items do not participate in packing/return. Consumables are not expected back.
7. Use the phase cards to view whole-project progress. Packing and Return default to grouping by source; Setup and Teardown default to location. Switch to Remaining to hide completed groups, or view all items to undo a check. Search and filters show matching quantities without changing whole-project progress. Open Item details to view the individual entries in an aggregated checklist row.
8. Report an issue directly on a checklist row. Record its type, affected quantity and notes. The Issues tab shows open and resolved exceptions, with phase and item filters; they can be edited, resolved or reopened. Reporting/resolving an issue does not change checklist progress. The issue log has its own CSV export and lives inside the schematic; new-from-template clears the log.
9. The homepage lists your saved projects. Create a project or enable sync for an existing local draft. Linked projects automatically save after edits and check for remote changes every ten seconds while visible, and when returning online or to the tab. Access checklists directly from the dashboard. Return anytime with the prominent All projects button in the editor or production workspace. If both devices edit the same revision, preserve both with Save as separate project, or back up your draft before opening latest.
10. Export CSV, or File → Save/Save As to store the entire schematic including production data. New blank files start fresh; new-from-template resets checklist counts.

## Scope and limitations
- This is a first integrated version. Browser auto-save and ordinary project JSON are supported. Shared projects are stored per hosted signed-in owner in D1; the Docker version uses a persistent SQLite volume and HTTP Basic authentication (use HTTPS for remote access). Linked projects automatically synchronize using optimistic revisions, not live collaborative or automatic offline merging. Offline edits to the active project retry when online; new projects created offline remain local until Enable sync is selected. Only the active draft is cached for offline editing. Recovery copies are stored in browser storage when switching away from unsynchronized changes. The current project file is limited to 1.5 MB when shared; larger projects can still be saved locally. Back up the Docker volume, including the SQLite database and WAL, with a consistent database backup. Persistent multi-event stock reservations and a custom offline sync service are not implemented. Existing upstream optional cloud services still use upstream API; don't assume project data stays private if explicitly using them.
- The source list is event-scoped; upstream owned-device stock remains unchanged. The new list is a per-instance breakdown, not an independent purchasing system.
- Progress is attached to stable row IDs and specification signatures; source changes or selected spec changes reset counts. Diagram deletion removes rows from the visible list; retained metadata can reappear on undo. Manual progress changes are not integrated in diagram undo/redo.
- Review all calculated cable lengths and power requirements; physical wiring, consumable quantities and unmodeled accessories must be checked by the operator.
- Setup/teardown of venue equipment is included by default; exclude rows that aren't your responsibility.
- The production feature is separate from existing Reports; upstream report output is unchanged.
- Projects are compatible with the upstream schema as an optional versioned extension. An unmodified upstream app may discard the extension when re-saving. Keep backups.
- To meet AGPL for a deployed modified version, provide corresponding source to its users. Docker includes /production-source.tar.gz; the hosted test build also provides it in Help.
