# Uplink Production Planner v0.10 — self-hosting

This release contains prebuilt application assets, a Node 24 SQLite server, the container build files, and corresponding source in dist/production-source.tar.gz. No npm install or frontend build runs on your host. Docker needs to pull the official Node 24 base image if not present. It supports Docker's normal amd64/arm64 base-image variants. A paid cloud service is not required.

## Portainer (Docker Standalone on Ubuntu)
1. Transfer the release ZIP to your Docker host, extract it, and open its directory in a terminal.
2. Build the local image: `docker build -t uplink-production-planner:0.10.0 .`
3. In Portainer → Stacks → Add stack, use the Web editor and paste the included compose.yml. Set UPLINK_PASSWORD (unique, 12+ characters), and optionally UPLINK_USERNAME, in the environment variables section. Deploy the stack. Use the same stack name when upgrading so Docker reuses the same named volume.
4. Default host binding is 127.0.0.1:8080. For a reverse proxy on the host this is appropriate. For a proxy running in Docker, attach the planner and proxy to the same Docker network and forward to planner:8080 (or use your existing host gateway routing). Use your own network name; do not expose the port to the internet.
5. For HTTPS access from another device, configure your existing Traefik/Caddy/Cloudflare Tunnel to the planner and set UPLINK_PUBLIC_ORIGIN to the exact externally visible origin (e.g. https://planner.example.com, no trailing slash). This enables Secure session cookies and same-origin request checks. Do not use a public HTTP endpoint. If using plain HTTP on a trusted LAN, some browser crypto/PWA features may be unavailable; HTTPS is recommended.
6. Open the URL, sign in, create projects and check sync across devices.

CLI alternative: copy env.example to .env, edit values, run `docker compose up -d` after building the image. Set UPLINK_BIND to the host LAN address only if needed and protected by your network/firewall. The application uses single-user login; session tokens expire after 7 days or on container restart, and Sign out revokes the current session. The password is not stored in the database. Keep it private; Docker administrators can inspect environment variables. Optional UPLINK_PASSWORD_FILE is supported by the server if you mount a secret and adapt compose configuration.

## Move from the hosted Site
- Open the hosted homepage → Backups → Download workspace backup. Verify successful export and keep the JSON file private. Save the current draft separately if it is not synchronized. Use the exported file only while no other device is editing.
- To import into a fresh self-hosted volume, do not create a test project first. Start the stack, then stop its planner service. From the directory with compose.yml, with the same Compose project/stack name (replace STACK_NAME):
  ```sh
  docker compose -p STACK_NAME stop planner
  docker compose -p STACK_NAME run --rm -v "$PWD/uplink-workspace.json:/import.json:ro" planner node server/maintenance.mjs restore /import.json
  docker compose -p STACK_NAME up -d
  ```
  Rename the downloaded JSON to uplink-workspace.json or change the mount. Ensure it is readable by container user 1000. If Portainer owns the stack, you can stop and restart it from Portainer; the CLI project name must match the stack. Restore refuses a nonempty database, preserves project IDs, revisions, templates, checklist progress, issues, packing plan and Stockroom, and remaps ownership to the self-hosted owner. It does not modify the hosted Site. The two deployments do not synchronize with each other.
- Open the new origin and verify the project list and Stockroom. The current draft is stored per browser origin; do not delete your hosted copy until you verify migration.

## Backup and update
- Export a portable JSON snapshot from Backups.
- For a consistent SQLite backup even while the app is running:
  ```sh
  docker compose -p STACK_NAME exec planner node server/maintenance.mjs backup /data/backups/uplink-2026-12-25.sqlite
  docker cp "$(docker compose -p STACK_NAME ps -q planner)":/data/backups/uplink-2026-12-25.sqlite ./uplink-2026-12-25.sqlite
  ```
  Choose a new filename each time, and store copies outside the container volume. Do not copy only the live SQLite file while it is in use (WAL may contain committed data).
- Keep the same named volume on upgrades, take a backup first, and use a new image tag. Never use compose down -v unless you intend to remove data. A raw SQLite restore is a separate administrative operation: stop the service, restore into a fresh volume with correct UID 1000 permissions, then start; keep the original volume untouched until verified.
- Backups and the application contain private production information. Do not share them with untrusted parties. Logging out does not clear browser-local drafts, so use a trusted device. Existing upstream optional services may still call upstream APIs if explicitly used.
- Circuit calculations remain outside the scope of this milestone.

## Source and license
Modified EasySchematic, AGPL-3.0. Corresponding source is included in dist/production-source.tar.gz and available in the app's Help menu. Preserve attribution and provide source to users of modified network deployments.
