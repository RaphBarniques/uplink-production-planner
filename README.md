# Uplink Production Planner

A free, self-hostable AV production planning tool based on EasySchematic. Plan signal connections, generate equipment and cable manifests, manage the Stockroom and event packing containers, and follow mobile packing, setup, teardown and return checklists. Create printable crew sheets and labels, reuse event templates, and synchronize saved projects across devices.

## Install with Docker / Portainer

GitHub Actions publishes multi-architecture images to GitHub Container Registry on main and version tags, after tests pass. Once the first workflow succeeds, use the image shown in the repository's Packages section. Copy `compose.registry.yml` into a Portainer stack and set:

- `UPLINK_IMAGE` — `ghcr.io/<github-owner>/<repository>:latest` (lowercase path; pin a release tag for predictable updates).
- `UPLINK_PASSWORD` — unique password, at least 12 characters.
- `UPLINK_USERNAME` — optional, defaults to uplink.
- `UPLINK_PUBLIC_ORIGIN` — exact externally visible HTTPS origin when using Traefik, Caddy or Cloudflare Tunnel.
- `UPLINK_BIND` and `UPLINK_PORT` — defaults to 127.0.0.1 and 8080.

Set the package visibility to public in GitHub Packages for anonymous pulls. Keep the same stack/volume when updating. Pull the desired tag and recreate the container; back up first. No automatic updates are assumed.

If building locally instead, use the included `compose.yml` and `docker compose up -d --build`.

Read [the self-hosting guide](docker/SELFHOST.md) for migrations, backups and reverse proxy setup. See [production documentation](PRODUCTION.md) for application features and limitations.

## Development and history

Node 24 LTS. Run `npm ci --legacy-peer-deps`, then `npm run dev`. The history preserves the 13 original development milestones in order; hosted-site metadata and unrelated upstream CI/CD are omitted. Commit messages are milestone summaries. GitHub Actions checks focused tests and builds containers; it does not deploy the ChatGPT-hosted instance.

## License

Modified [EasySchematic](https://github.com/duremovich/EasySchematic), AGPL-3.0. See [LICENSE](LICENSE), [original upstream README](README.upstream.md) and [production documentation](PRODUCTION.md). The Docker image includes corresponding source. No paid hosting or database service is required.
