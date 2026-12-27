# Production deployment and operations

The implemented production scope is the standalone online 1:1 API, web SDK integration, customer console and webhook worker. Group SFU control/client integration and physical mobile acceptance remain open; the deployment below does not enable or certify those features. Docker and native-process tooling are available. Local validation is not public deployment approval.

## Linux without Docker

Install a supported Node 22.13+ or 24 runtime, PostgreSQL, Redis, Coturn, Nginx and matching `pg_dump`/`pg_restore` client tools. Use separate service accounts and private database/Redis listeners. Copy this repository beneath `/opt/calling-system`, install the lockfile, prepare protected secret files, apply migrations as the schema owner and run the API as an unprivileged service user. Keep schema-owner credentials separate from application credentials.

```sh
npm ci --omit=dev --workspace @calling-internal/server --include-workspace-root=false --ignore-scripts
node server/migrations/run.js
node infrastructure/scripts/grant-app-role.js
```

The grant helper assumes an existing `calling_app` database role and a migration-owner connection. It grants table CRUD but only SELECT on migration metadata, and removes public schema creation. Supply the application role's URL when starting the API. Do not run the API with database superuser credentials. Production systemd templates are in `infrastructure/systemd/`; replace installation/Node paths with the verified paths on the target host. The service runs as `calling`, restricts writable filesystem access, uses journal output and allows the configured call-drain window before termination. Enabling the retention timer is an explicit operator decision.

Use `infrastructure/nginx/calling.conf.example` with your trusted certificate and hostname. API binds loopback by default. Configure `TRUST_LOOPBACK_PROXY=true` for that exact topology, or narrow `TRUST_PROXY_CIDRS` for a separate proxy. Public requests cannot assert HTTPS through an untrusted peer. Keep `/ops/`, `/metrics`, and dependency readiness private. WebSockets use the normal `/socket.io/` Engine.IO path with namespace `/calls`; UDP media is not proxied through HTTP.

## Docker Compose

Generate a protected deployment directory without overwriting existing credentials:

```sh
node infrastructure/scripts/deploy-config.js --hostname calling.your-domain.com --directory .local-secrets/deployment
```

Install your trusted full-chain `tls.crt` and private `tls.key` there. The generator does not manufacture a publicly trusted certificate. Review `compose.env`, origin policy, ports, private subnet and retention execution before starting. The default public bind is loopback for staging; explicitly change `PUBLIC_BIND` to the intended public interface when deployment is approved. The generated directory uses a private parent directory; file-backed Compose secret mounts are readable by the intended non-root container users. On Windows, review the actual ACLs; POSIX mode bits alone do not prove host protection.

```sh
docker compose --env-file .local-secrets/deployment/compose.env -f infrastructure/docker/compose.yaml build api
docker compose --env-file .local-secrets/deployment/compose.env -f infrastructure/docker/compose.yaml --profile monitoring up -d
```

The API/runtime dependency image uses a digest-pinned Node base and production workspace installation. PostgreSQL, Redis, proxy and monitoring images are pinned. API runs as a non-root UID, with a read-only root filesystem, dropped capabilities, private secrets and no public API/operations/database/Redis port publication. Nginx alone publishes the configured HTTP/HTTPS ports. A one-shot migration service uses owner credentials; the API uses the restricted application role. Redis ACLs restrict the calling user to the calling namespace and required commands. Retain named database volumes on ordinary shutdown. Never use `down --volumes` against live data; the acceptance script uses it only for its uniquely named disposable project.

`test:c7:deployment` builds and starts a separate Linux-container stack with generated loopback-only test certificates, then checks TLS routing, UID, DB permissions, authenticated metrics and Prometheus configuration before cleaning up only that project. It does not test public certificate trust or a non-Docker Linux installation.

## Runtime configuration

- `NODE_ENV=production`, exact HTTPS `ALLOWED_ORIGINS`, separately restricted `ADMIN_ALLOWED_ORIGINS` and explicit trusted proxy CIDRs.
- `DATABASE_URL`/`REDIS_URL`, or their `_FILE` variants. Use verified TLS for services outside the isolated private deployment network. Compose uses a private service network; that is not a claim of encrypted DB/Redis transport.
- `TOKEN_SIGNING_KEY_PATH` or `TOKEN_SIGNING_KEYRING_PATH`, `OPERATOR_SECRET_PATH`, `METRICS_AUTH_TOKEN_PATH`, and webhook encryption key/keyring paths. Secret values never belong in source, image layers or shell arguments.
- Authenticated `TURN_URLS` and `TURN_SHARED_SECRET_PATH`. Configure per-application push adapters separately; native wake-up is not implied by these settings.
- `PORT`, `BIND_HOST`, `OPS_PORT`, `OPS_BIND_HOST`, `DRAIN_TIMEOUT_MS`, `LOGGING_ENABLED`, `LOG_LEVEL`.
- Explicit `HISTORY_RETENTION_DAYS` and an approved executor: opt-in `RETENTION_ENABLED=true`, systemd timer or an external scheduler. Local setup leaves deletion disabled.

Apply migration `005_operations.sql` before starting this version. Startup also holds a PostgreSQL advisory lease, preventing a second control-plane owner of the same database even with a different Redis namespace. Redis's existing lease remains required. Horizontal signaling fanout is not implemented.

## TURN and media networking

The optional Compose `turn` profile uses the same generated server-only secret as the API. Review its generated `turnserver.conf`, actual listening/relay IPs, public `external-ip` mapping, certificate, realm, relay range, quotas and firewall. Do not enable it before configuring the real public/NAT topology. It denies private/link-local/reserved peers and does not use the relaxed local laboratory relay settings. Do not open an unauthenticated relay. Reserve UDP/TCP 3478, TLS 5349 and the configured relay UDP range; verify conflicts with existing services first.

Coturn's private Prometheus listener is available on 9641 without username labels. Add the supplied `infrastructure/monitoring/coturn.scrape.yml.example` only when that private profile is running. Never publish the exporter port publicly. Native TURN counters supply relay traffic measurements; application client path reports are sampled diagnostics rather than bandwidth billing or a verified media route.

The API reports SFU unavailable because group integration is not enabled. `media-server/observability.js` can collect numeric worker/room/transport/producer/consumer usage for a running worker. CPU values use the upstream worker's documented milliseconds; max resident usage is exported in native units rather than assuming a portable byte conversion. This helper does not complete C4 or create a public group service.

## Observability and drain

The separate operations listener defaults to loopback. `/metrics` requires its metrics bearer token; `/ops/state` and `POST /ops/drain` require the operator token and reject browser Origin requests. Do not expose these through the public proxy. Production API `/metrics` returns 404. Prometheus rules cover availability, dependency failure, outbox lag, webhook failures and activation latency. Configure actual alert delivery and disk retention in the operator's monitoring stack.

Metrics have fixed label values only: HTTP operation/status/latency, socket command latency/outcomes/disconnects, call event/activation/recovery latency, aggregate quota saturation, queue depth/age, push/webhook attempts, dependency state and process CPU/memory/event-loop delay. SDK online `call:quality` reports add bounded RTT/jitter/loss/path samples with no addresses or SDP. They are client-reported, not security evidence. Set SDK `telemetry:false` to disable these samples. Local mode sends no online telemetry.

Winston application logs use fixed event/field allowlists and do not serialize arbitrary requests, headers, URLs, errors, identity fields, SDP or ICE. Raw Nginx access logging is disabled in the generated profile; restrict any additional infrastructure logs separately. Journald/Docker log rotation and retention are operator controls. Automated tests confirm redaction for the exercised application paths, not every future third-party message.

```sh
node infrastructure/scripts/operations.js drain
```

Drain withdraws readiness and rejects new calls while allowing existing actions and refresh/reconnect. Workers continue until calls finish or the configured grace expires. At deadline, remaining calls are durably failed with `server_shutdown`, then sockets/workers/leases/pools close. A database-lease failure closes promptly without pretending to retain ownership. A supervisor's stop timeout must exceed the configured drain plus worker shutdown time.

The API's Compose/systemd policy restarts failures, but an intentional successful drain exits without automatically reopening admission. Start/recreate the reviewed replacement explicitly after maintenance. An unhealthy container alone is not an automatic media failover mechanism.

## Backup, restore and key rotation

See [operations runbook](operations.md) for authenticated encrypted backups, empty-target restore, retention/tenant erasure and overlapping key rotation. Back up all keys needed to read restored encrypted secrets separately from the database archive. Verify an isolated restore before relying on the backup and before migrations; keep pre-upgrade backups through rollback windows. A database backup is not a media recording and does not include local-only client history.

Run `npm run ops:doctor` on the intended deployment and provide owner-reviewed evidence references for external gates. Its local report remains blocked until trusted public TLS/TURN, Linux non-Docker deployment, independent review and required media/group acceptance are supplied. It does not authorize messaging integration.
