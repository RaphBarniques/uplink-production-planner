# EasySchematic — Uplink production extension (v1.2.3)

Based on the user-provided upstream EasySchematic 0.45.1 source at c8d32816e3112ca14f3fc6fa7841403e00d0f046, copyright upstream authors, AGPL-3.0. This is a modified version, not a replacement editor. Changes: project-scoped production model, integrated menu and responsive workspace, automatic inventory, source assignment, supplemental items, checklists, CSV export, tests, Docker source packaging. See LICENSE for terms.

## Quick start
- Docker: see docker/SELFHOST.md for the prebuilt release, Portainer stack, local image build, HTTPS reverse proxy, migration and backups. The source build remains available with `docker compose up -d --build`. Set UPLINK_PASSWORD (at least 12 characters), and UPLINK_PUBLIC_ORIGIN to the exact HTTPS origin when using a reverse proxy. Default bind is loopback.
- Developer: Node 24 LTS recommended; `npm ci`, `npm run dev`, visit the URL printed by Vite.
- Build: `npm run build`. Docker also includes the corresponding source archive.
- Test: `npm test -- src/__tests__/production.test.ts`.

## Workflow
1. Open or create a schematic normally. In the top menu, choose **Production → Production Inventory**.
2. Open **Project → Equipment sources**; rename presets or add your actual company, lender, venue and rental provider.
3. Assign the source in each row or use bulk selection. Venue-provided devices default to the venue source.
4. Add standalone items (tools, extra cable, power accessories, batteries). Assign sources in the inventory list. Cable length edits update the native cable schedule; patch segment lengths are handled separately.
5. Exclude any logical link that is not a physical cable. Wireless and direct-attach links are automatically excluded from cable requirements; a logical NDI/Dante stream over existing network infrastructure needs manual exclusion. Native power reports remain available.
6. Choose Packing, Setup / unpacking, Teardown or Return. Packing/return aggregate like items from the same source; setup/teardown track individual connections. Teardown automatically hides items that were never marked unpacked in Setup / unpacking, and tracks only the unpacked quantity (for instance, 3 of 10 cables). Unused packed spares are still included on Return. CSV includes a Teardown required quantity. Venue items do not participate in packing/return. Consumables are not expected back.
7. Use the phase cards to view whole-project progress. Packing and Return default to grouping by source; Setup and Teardown default to location. Switch to Remaining to hide completed groups, or view all items to undo a check. Search and filters show matching quantities without changing whole-project progress. Open Item details to view the individual entries in an aggregated checklist row.
8. Report an issue directly on a checklist row. Record its type, affected quantity and notes. **Project → Equipment issues** shows open and resolved exceptions, with phase and item filters; they can be edited, resolved or reopened. Reporting/resolving an issue does not change checklist progress. The issue log has its own CSV export and lives inside the schematic; new-from-template clears the log.
9. The homepage lists your saved projects. Create a project or enable sync for an existing local draft. Linked projects automatically save after edits and check for remote changes every ten seconds while visible, and when returning online or to the tab. Access checklists directly from the dashboard. If both devices edit the same revision, preserve both with Save as separate project, or back up your draft before opening latest.
10. Export CSV, or File → Save/Save As to store the entire schematic including production data. New blank files start fresh; new-from-template resets checklist counts.

## Project duplication and templates
- On the project homepage, use **Reuse → Duplicate project** or **Save as template** from a saved project. The current draft has its own Reuse menu for unsynchronized edits. Copies are separate records and do not replace the currently open project.
- **Templates → Use template** creates a new named project without modifying the template. The diagram, manual items, sources, Stockroom links, containers, allocation quantities and report settings are retained. The event date, checklist counts and issue log are reset. Review retained venue, drawing title and other event details before use.
- Templates are immutable snapshots (rather than live linked projects). Create a project from one, edit it, then save another template when needed.
- Sync checks unchanged revisions with a compact metadata response. Once a device has a confirmed common baseline, non-overlapping assignment/checklist edits can merge automatically. Changes to layout, issue log, sources, containers, other project settings or conflicting progress values still require explicit recovery if both devices changed the project. Baselines are cached locally in IndexedDB; unavailable or older baselines fall back to manual conflict protection.

## Stockroom and packing plan
- Open **Stockroom** from the project homepage. Create permanent equipment entries, owned quantities, cable lengths/specifications, owners, reusable storage locations and default cases. Create a reusable case before assigning items to it. The Stockroom is stored separately from projects in the same owner-scoped database, with optimistic revisions; each submitted edit is saved immediately.
- In Production, **Manifest** is the equipment and cable bill for the event. Open **Packing plan → Containers** to create a project-specific box or copy a reusable case label, return destination and notes. Add standalone items from the Stockroom or link existing manifest rows directly in the **Manifest**; use bulk assignment to assign unallocated items to a box. Split a row by quantities across multiple containers or storage entries.
- Stockroom matching uses explicit Stockroom IDs, linked device-library model IDs, or an explicitly selected connection cable type with equal normalized physical length. Name-based matches are suggestions only; unknown lengths and ambiguous matches require a choice. Pick Stockroom equipment from the schematic sidebar or quick-add picker (the selected source is highlighted). Cables are connections rather than device nodes: draw the connection, then choose its cable in the Manifest. Manifest rows show linked stock, collection location and event box in one place; change provenance to unlink stock. Advanced splits remain in Packing plan. This is not a live reservation system across events.
- **Documents → Crew checklist** produces printable PDF documents. Choose packing (by source or box), setup, teardown, return or planned box contents; filter and download the PDF. Teardown includes remaining unpacked quantities only. Partial progress for split allocations is flagged separately because the project tracks progress by item rather than box. Unassigned destinations are also shown separately. Print sheets are snapshots, not synchronized forms.
- Stockroom form edits require a connection. Project-contained allocation and container data follow normal project auto-save/offline synchronization. Copies of location/owner remain attached to a project even if the Stockroom item is later removed. Existing project JSON without logistics remains valid.

## Production documents
- Open **Production → Production Documents** in the editor, or open production checklists from the homepage and select **Documents**.
- Download a standalone, printable PDF for equipment manifests, cable / power connection schedules, packing and setup checklists, teardown and return sheets grouped by container, planned box contents, or large box labels / signs. Use Letter or A4, filter by source, event area or container, and optionally omit the structured equipment-owner and item/container-note fields. Review the preview before sharing: storage locations, equipment specifications and other free-text fields may still contain internal information.
- The box labels display the event container name, return location and planned quantity. One label per page is intended for ordinary paper and physical box signage; P-touch-specific label sizing or direct printer integration is not included. Box checklist pages start separately, with check-off rows and a signature line. The old Print sheets entry is consolidated into Documents.
- Teardown documents always exclude never-unpacked equipment. Remaining-only documents use current checklist counts; “All eligible quantities” ignores completion but keeps teardown eligibility. For a partially completed item split across boxes, a separate Verify partial quantities sheet preserves the amount without guessing a destination. Planned box contents are independent of progress and can be printed before the event.
- PDFs are generated client-side and are dated, read-only snapshots. They do not create public links, expose project editing, or synchronize paper checkmarks back into the project.

## Self-hosting and migration
- The **Backups** control on the project homepage exports saved projects, templates and the Stockroom as a portable JSON bundle. Revisions are checked before and after export; a changed workspace fails rather than silently exporting mixed versions. Unlinked drafts and browser recovery copies are separate, and a current draft can be exported individually.
- The Node 24 self-hosted server uses persistent SQLite, a single-user sign-in page, HTTP-only session cookies, failed-login throttling, logout, and optional HTTPS origin configuration. The container runs as a non-root user. Session tokens expire on restart; browser-local drafts are not erased on logout.
- Restore the workspace bundle into an empty SQLite volume using server/maintenance.mjs; the restore preserves IDs, metadata and documents and refuses to overwrite existing records. The same utility makes consistent SQLite backups while the app is running. See docker/SELFHOST.md. Hosted and self-hosted copies are independent after migration.
- The prebuilt Docker release does not need npm on the host. The base image still needs to be pulled if absent. Do not expose unencrypted HTTP to the internet. No public image registry publication is required.

## Scope and limitations
- This is a first integrated version. Browser auto-save and ordinary project JSON are supported. Shared projects are stored per hosted signed-in owner in D1; the Docker version uses a persistent SQLite volume and session-based single-user authentication (use HTTPS for remote access). Linked projects automatically synchronize using optimistic revisions, not live collaborative editing (independent checklist changes may merge safely from a common baseline). Offline edits to the active project retry when online; new projects created offline remain local until Enable sync is selected. Only the active draft is cached for offline editing. Recovery copies are stored in browser storage when switching away from unsynchronized changes. The current project file is limited to 1.5 MB when shared; larger projects can still be saved locally. Back up the Docker volume, including the SQLite database and WAL, with a consistent database backup. Persistent multi-event stock reservations and a custom offline sync service are not implemented. Existing upstream optional cloud services still use upstream API; don't assume project data stays private if explicitly using them.
- The source list is event-scoped; upstream owned-device stock remains unchanged. The new list is a per-instance breakdown, not an independent purchasing system.
- Progress is attached to stable row IDs and specification signatures; source changes or selected spec changes reset counts. Diagram deletion removes rows from the visible list; retained metadata can reappear on undo. Manual progress changes are not integrated in diagram undo/redo.
- Review all calculated cable lengths and power requirements; physical wiring, consumable quantities and unmodeled accessories must be checked by the operator.
- Setup/teardown of venue equipment is included by default; exclude rows that aren't your responsibility.
- The production feature is separate from existing Reports; upstream report output is unchanged.
- Projects are compatible with the upstream schema as an optional versioned extension. An unmodified upstream app may discard the extension when re-saving. Keep backups.
- To meet AGPL for a deployed modified version, provide corresponding source to its users. Docker includes /production-source.tar.gz; the hosted test build also provides it in Help.

### Stockroom linking
Choose **Link to schematic** when editing Stockroom equipment: select a device model or cable type and measured length. The Owner dropdown reuses existing Stockroom names and owned sources from the active project; new company/personal owners are saved with your equipment for future use. Other event sources remain project-specific.

Link pickers search the full cable type and device model library and project Stockroom. Select a matching result to retain its stable identity; short result lists can be narrowed by typing.


### Shared custom device library
User Templates (Create New Device → Save as User Template) now automatically synchronize independently of projects through the same private database. Existing browser templates merge on first connection; templates embedded in older projects are also imported when those projects are opened. Open the app on each device that has legacy local templates once to migrate them. Deletion markers prevent stale copies from resurrecting removed templates. Concurrent edits to one template preserve differing device edits as recovered copies; existing schematic instances and Stockroom model snapshots are not rewritten. Library organization (groups/order) remains local to each browser. Referenced custom signal/connector definitions are carried with the library; unrelated user-defined types remain local. The global library is included in workspace backups; older backups remain restorable. Changes made offline retry on reconnect.

### Project settings
The **Project** production tab gathers project name, venue, event date, production company, drawing details, equipment sources, equipment issues and project synchronization. Sections expand as needed; item-specific issue links still open the filtered issue log. Event details use the existing title block fields and are shared with production documents, without creating duplicate venue records. Manifest, checklists, packing plan and documents remain separate.

## Crew checklists (v1.2.0, self-hosted)

Checklists prioritize item and length, planned box/case, setup room, and relevant source. Technical connection details remain on the manifest/connection schedule. Packing and setup documents show planned boxes; box-based teardown and return documents keep their destination grouping. Mixed or partial container allocations are **planned** quantities, not verified physical contents.

Open a synchronized project's **Checklists**, select the phase, and open **Share live checklist / QR**. Create a phase-specific link (1–30 days, default 7), copy/share it or download the printable scannable QR PDF. Save the URL at creation; the server stores only its SHA-256 hash. Revoke an active link at any time. Helpers open the link without an account, enter a self-reported name, and can update checklist quantities for that phase only. The main project, Stockroom, schematic, private notes and other phases are not shared. The link is a bearer capability: anyone who has it can change that phase; keep it within the crew. Names are not verified identities. Crew activity records the name, time and before/after quantity; the most recent 2,000 events remain in the project.

The phone view polls every five seconds while visible and saves directly to the synchronized project. It requires connectivity; failed writes are not queued. Concurrent writes are optimistic and stale counts must be refreshed. The main planner continues to use its existing autosave and conflict handling. Only unpacked items appear in teardown. Links are not included in portable workspace backups; create new links after a portable restore. The SQLite database migration runs automatically. If an external authentication gateway is used, permit unauthenticated access only to /crew and /api/uplink/crew, leaving normal planner paths protected. The self-host login remains required for link management.

### v1.2.1 sharing updates

Use **Share checklist** to open the sharing dialog. Select one or more phases and choose a single combined link or separate links in one batch. Existing active links created in v1.2.1 can be viewed, copied, shared or printed again; all active recoverable links can be printed as a multipage QR PDF. The authenticated link-management API retrieves the bearer token from SQLite, so protect the database and raw SQLite backups. Pre-v1.2.1 links remain valid until revoked/expired, but cannot be reconstructed from their stored hashes; create replacements when necessary. Revocation also clears the stored recoverable token. A shared link grants only its selected phases; helpers can switch between them without signing in.

Organizer checklist changes appear in the same activity log and on crew rows as **Organizer**, distinguished from a self-reported crew name. Crew can report missing, damaged, substituted or other equipment issues with description and quantity, including when viewing completed items. Reports arrive in Project → Equipment issues, with reporter name; they do not change quantities automatically. Crew can see the number of open reports on each item, not private report notes or the rest of the project. Independent new reports and checklist changes merge during sync; competing changes to the same report require conflict resolution.

### v1.2.2 interface cleanup and deletion

Project and library synchronization use a compact header indicator; warning text appears only on failure. Settings, item details, filters, allocation editors, equipment/case forms, and print options open as structured dialogs. Checklist essentials and manifest quantities, sources, cable lengths and planned boxes remain visible; technical details and individual editing controls are on each manifest item's **Details** dialog. Bulk source assignment is unchanged.

On Projects, **More actions** contains reuse and deletion. Delete requires explicit confirmation and the current revision. A stale deletion is rejected. Deleting a saved project removes its server record and associated crew links; templates may also be deleted. When deleting the currently open saved project, unsynchronized edits are saved to a browser recovery copy first; the current editor resets to a blank draft, or remains detached if it changed during the request. Global Stockroom and device library are unaffected. Deletion is permanent; use a backup before deleting anything you may need again.

### v1.2.3 mobile refinement

The active saved project is highlighted in its list rather than duplicated; unsaved or offline drafts remain accessible. Project actions use shorter single-line labels and a compact More actions button. Recovery copies are available under Backups. Checklist filters no longer compress the view toggle; single-unit items use the checkbox alone, and repeated grouping information is omitted.

## Permanent asset tags and TM95 labels (v1.3.0)

In Stockroom, open **Owners** and assign each owner a unique 2–4 letter code
(e.g. UP for Uplink Productions, ZL for another owner). Codes are permanent.
Loaned and rental equipment can have their own owner codes while retaining the
Uplink PROD return branding. Venue-provided items do not need asset tags.

Edit a single physical unit (quantity 1), select its owner, choose **Assign
reference**, add any included parts, then save. The owner's sequence generates
a permanent base (e.g. UP0042); the main item uses UP0042-1, subsequent
components UP0042-2, UP0042-3, etc. Removed asset and part numbers are not
reused. Register individual units separately; ordinary bulk stock stays
untagged. A linked project's manifest, crew and organizer checklists, and print
documents show its tag and included parts. Parts are kit contents, not separate
manifest quantities: check the kit only once all required components are present.
Existing linked project items refresh their tag snapshots when the organizer
opens the production panel with the Stockroom available.

The item's **Labels** button opens a label queue with the main item and each
part. Use **Printer** for a free-form or generic venue label. The TM95 path runs
locally in a Web Bluetooth-capable browser, e.g. Bluefy on iPhone or Chromium on
a Bluetooth-capable computer, over HTTPS. Disconnect RLabel before connecting.
Print each label, verify it, then choose Next part. No printer access or
additional server service is needed. The printer's physical leading tape margin
remains; adjustment is not confirmed. The original standalone test page
(`/tm95-test.html`) remains available for diagnostic use.
