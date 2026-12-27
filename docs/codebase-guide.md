# Codebase guide: folders and code flow

Updated 27 December 2026. This is a maintainer guide to the source currently in this repository. It explains where code lives and how the implemented paths connect. Feature acceptance and remaining work are tracked separately in [IMPLEMENTATION_STATUS.md](../IMPLEMENTATION_STATUS.md).

## 1. Start here

| What you want to understand | Read first |
|---|---|
| How the API starts | [server/server.js](../server/server.js), then [config/runtime.js](../server/config/runtime.js) and [app.js](../server/app.js) |
| How a REST request reaches business logic | [control.routes.js](../server/routes/control.routes.js), [control.controller.js](../server/controllers/control.controller.js), [call.service.js](../server/services/call.service.js) |
| How invitations and signaling reach another device | [control.worker.js](../server/workers/control.worker.js), [websocket/index.js](../server/websocket/index.js) |
| How a client connects and starts a call | [sdk-core/client.js](../packages/sdk-core/client.js), then [peer-call.js](../packages/sdk-core/peer-call.js) |
| Browser capture and media controls | [sdk-web/index.js](../packages/sdk-web/index.js) and [Calling Lab](../examples/demo-web/src/view/calling-lab.jsx) |
| React Native media and system call UI | [sdk-react-native/index.js](../packages/sdk-react-native/index.js) and [mobile app.jsx](../examples/demo-mobile/src/app.jsx) |
| Offline calls | [local-client.js](../packages/sdk-core/local-client.js), [LAN relay](../packages/lan-signaling/index.js), [Local Lab](../examples/demo-web/src/view/local-lab.jsx) |
| API keys, customer console and webhooks | [admin.service.js](../server/services/admin.service.js), [api-key.service.js](../server/services/api-key.service.js), [webhook.service.js](../server/services/webhook.service.js) |
| Provider migration | [sdk-server/migration.js](../packages/sdk-server/migration.js), [migration guide](sdk/migration.md) |
| Hosting | [deployment guide](deployment.md), [Compose](../infrastructure/docker/compose.yaml), [operations runbook](operations.md) |

The SDK is installed in a host application; it is not a separate server process. The calling API, signaling, database, Redis and Coturn are services. The host application's authentication/backend remains a separate integration boundary.

## 2. Repository map

```text
Iaoc/
  server/                 REST, Socket.IO, authorization, persistence and workers
  packages/               Protocol, headless SDKs, UI helpers and LAN relay
  media-server/           Group SFU foundation and resource helpers; not an integrated service
  examples/               Browser/mobile demos, docs site and unrelated host examples
  infrastructure/         Deployment, Coturn, monitoring and operational scripts
  tests/                  Cross-component browser, contract and load checks
  docs/                   Specifications, guides, schemas and milestone evidence
  .github/workflows/      CI pipeline
  package.json            Workspace declarations and root commands
  package-lock.json       Locked npm dependency graph
  .env.example            Configuration names and example paths
  AGENTS.md               Repository working/integration rules
  IMPLEMENTATION_STATUS.md
  README.md
```

Application source is JavaScript/CommonJS except for frontend ES modules/JSX and the upstream native platform wrappers. Shared packages use npm workspaces. Examples consume public package exports rather than importing server internals as their application integration API.

Other root files: `eslint.config.js` configures linting; `playwright.config.js` configures online browser tests; `playwright.c5.config.js`, `playwright.c6.config.js` and `playwright.docs.config.js` configure their separate fixtures. `.dockerignore` and `.gitignore` control generated/private content.

Inside `docs/`, `CALLING_SYSTEM.md` is the project specification; `sdk/` contains customer integration/platform/package guides; `openapi.yaml` and `asyncapi.yaml` describe generated REST/signaling contracts. The `c1.md` through `c8.md` files, device/parity matrices, compatibility/security notes and code review track engineering evidence and limits. Deployment/operations guides explain service administration. These documents have different audiences; only the explicit customer page list is bundled into the docs website.

Generated/local directories are not additional application layers:

| Path | Meaning |
|---|---|
| `node_modules/`, including workspace-local copies | Installed dependencies/workspace links; do not edit as source |
| `.local-secrets/` and local `.env` | Local/deployment credentials and configuration; do not commit or distribute |
| `.verification/` | Reports, private package tarballs, build artifacts, isolated fixture copies/stores and toolchain caches; some contents are sensitive |
| `examples/*/dist/` | Generated frontend bundles |
| Native `build/`, Gradle caches or Pods when generated | Native dependencies/build output, not authored calling logic |
| `.git/` | Version-control metadata |

## 3. The server folders

The runnable entry point is [server/server.js](../server/server.js). Tests can construct an isolated Express app through `createApp(pool, runtime)` without starting the normal process.

| Folder/file | Responsibility |
|---|---|
| [server/config/](../server/config) | `load-env.js` loads root configuration; `runtime.js` validates it and constructs shared services; `keyring.js` loads bounded, purpose-specific keyrings |
| [server/app.js](../server/app.js) | HTTP request IDs, fixed metrics/logging, health endpoints, TLS/origin/rate checks, JSON limits, route mounting and shared error responses |
| [server/routes/](../server/routes) | URL/method-to-controller wiring; `control.routes.js` handles calling/device/webhook endpoints; `admin.routes.js` handles customer administration |
| [server/controllers/](../server/controllers) | HTTP credentials/scopes/input parsing and delegation to calling, admin or webhook services |
| [server/middleware/](../server/middleware) | `api-key.middleware.js` authenticates backend application keys |
| [server/validators/](../server/validators) | Zod schemas for REST identifiers, request bodies, scopes and customer integration inputs |
| [server/services/](../server/services) | Authorization, state transitions, metadata queries, authentication, jobs and operational behavior; detailed below |
| [server/models/](../server/models) | `database.js` provides PostgreSQL transaction handling and commit observers; it is not a Sequelize model layer |
| [server/migrations/](../server/migrations) | Numbered SQL schema changes and `run.js`, which locks migration execution, applies missing files in order and records them |
| [server/websocket/](../server/websocket) | Socket.IO authentication, session refresh, envelope/replay/device checks, commands and private delivery |
| [server/workers/](../server/workers) | In-process periodic control/push dispatch, webhook delivery and optional retention tasks |
| [server/operations.js](../server/operations.js) | Separate authenticated metrics/operator listener; distinct from the public API |
| [server/public/admin/](../server/public/admin) | Customer console HTML, CSS and browser JavaScript served at `/admin/` |
| [server/script/](../server/script) | Local/demo setup, customer-admin enrollment, key issuance/revocation, demo token and schema-generation CLI entry points |
| [server/utils/](../server/utils) | `errors.js` defines API errors and sanitized public error objects |
| [server/tests/](../server/tests) | Service/unit and database/Redis integration tests, including C6/C7/C8 fixtures |

There are no separate controller implementations for media frames. Express and Socket.IO carry metadata/signaling only. The `pg` driver and parameterized SQL implement current persistence; Sequelize was removed.

### Services by responsibility

| Service files in `server/services/` | What happens there |
|---|---|
| `call.service.js` | Create/read/history/actions, participant/device ownership, locked acceptance, lifecycle events, timeouts/recovery, targeted signaling authorization and shutdown termination |
| `authorization.service.js` | Default-deny pair/contact authorization from application/tenant policy; replace through server-side dependency injection for host policy |
| `lifecycle.js` | Allowed call-state transitions; callers still supply locking and authorization |
| `idempotency.service.js` | Durable actor/request deduplication, request matching and transaction locking shared by REST/socket mutation paths |
| `api-key.service.js` | Backend application-key issuance, authentication, expiry and revocation |
| `token.service.js` | Scoped user/device tokens, session/device validation, revocation and signing-key selection |
| `admin.service.js` | Customer accounts/sessions, roles, application/policy management and key administration |
| `redis.service.js` | Temporary presence, rate limits, replay checks and renewable instance lease |
| `ice.service.js` | Short-lived authenticated TURN configuration for authorized clients; not a TURN server |
| `push.service.js` | Validate an expiring invite reference and invoke the configured host push adapter |
| `webhook.service.js` | Subscription metadata, encrypted signing secrets, transactional delivery records, signing/retries, rotation and rewrapping |
| `webhook-destination.js` | Public destination checks, DNS revalidation/pinning and redirect restrictions |
| `logger.service.js`, `metrics.service.js`, `observability.service.js` | Fixed-field structured logging, bounded metrics and aggregate dependency/process/queue diagnostics |
| `lifecycle.service.js` | Process admission/drain lifecycle; different from the call-state graph in `lifecycle.js` |
| `retention.service.js` | Scoped expired/terminal metadata deletion and explicit tenant erasure; not automatic removal of backups/host copies |

### Schema changes and storage

| Migration | Purpose |
|---|---|
| [001_initial.sql](../server/migrations/001_initial.sql) | Initial tenant/application/device/call/participant/event/idempotency/outbox/webhook structures |
| [002_application_api_keys.sql](../server/migrations/002_application_api_keys.sql) | Application API-key storage |
| [003_control_plane.sql](../server/migrations/003_control_plane.sql) | Calling sessions and control-plane ownership/state/idempotency fields and constraints |
| [004_integration.sql](../server/migrations/004_integration.sql) | Customer admin integration, application policy and durable webhook delivery support |
| [005_operations.sql](../server/migrations/005_operations.sql) | Operational timestamps, webhook key identifiers and retention/expiry indexes |

PostgreSQL is authoritative for online metadata and history. `calls`, `call_participants` and `call_events` track call state and lifecycle; `outbox` carries durable metadata/push jobs; `webhook_deliveries` tracks delivery attempts. Authentication, customer and subscription tables hold their respective scoped records. Redis is temporary coordination, not the only history store.

Migrations are forward-only. The runner is separate from normal API startup. Compose runs its migration service first; the API itself checks that the required schema exists. Follow the backup/recovery runbook before changing a deployed database.

## 4. Shared packages

| Package folder | Responsibility and main files |
|---|---|
| [packages/protocol/](../packages/protocol) | `index.js`: state/event names, snapshot/envelope schemas and implemented command payload validation; generic reserved event names do not prove feature support |
| [packages/sdk-core/](../packages/sdk-core) | UI-independent online/local client lifecycle, peer negotiation, history adapters and errors |
| [packages/sdk-web/](../packages/sdk-web) | `index.js`: browser capture/peer/device/output/screen-share adapter and microphone gain processing; `local-storage.js`: IndexedDB local identity/trust/history |
| [packages/sdk-react-native/](../packages/sdk-react-native) | Native WebRTC media adapter, optional audio integration, CallKeep bridge and native incoming-call lifecycle adapter in `index.js` |
| [packages/sdk-server/](../packages/sdk-server) | Backend HTTP client, webhook verifier and provider migration toolkit; server credentials stay on the host backend |
| [packages/ui-react/](../packages/ui-react) | Optional React subscription hook and calling controls; does not authenticate users or own signaling |
| [packages/ui-react-native/](../packages/ui-react-native) | Optional native UI helpers/controls using a supplied calling client |
| [packages/lan-signaling/](../packages/lan-signaling) | `index.js`: standalone LAN-only authenticated-route WebSocket relay; no cloud token service, media forwarding or history database |

The private pack script currently produces seven protocol/SDK/UI tarballs. The LAN relay package is a workspace implementation and is not in that seven-package distribution list.

### Inside SDK core

| File | Responsibility |
|---|---|
| [index.js](../packages/sdk-core/index.js) | Public exports and `applySnapshot`, including revision/terminal-state protections |
| [client.js](../packages/sdk-core/client.js) | Online API requests, token refresh, Socket.IO session, call creation/actions/history, event reconciliation and disposal; dispatches explicit local mode to the local client |
| [peer-call.js](../packages/sdk-core/peer-call.js) | Per-call tracks/peer connection, offer/answer/ICE buffering, fingerprint/device checks, controls, ICE restart, statistics and terminal cleanup |
| [stats.js](../packages/sdk-core/stats.js) | Summarize platform WebRTC statistics into sanitized diagnostics |
| [media-resources.js](../packages/sdk-core/media-resources.js) | Consistent release of tracks/streams and platform-specific resources |
| [errors.js](../packages/sdk-core/errors.js) | SDK errors, error conversion and immutable data helpers |
| [local-client.js](../packages/sdk-core/local-client.js) | Separate authenticated offline call lifecycle and local state/history |
| [local-identity.js](../packages/sdk-core/local-identity.js), [local-trust.js](../packages/sdk-core/local-trust.js) | Signing identity/envelope helpers and explicit verified/expiring/blocked peer trust checks |
| [local-transport.js](../packages/sdk-core/local-transport.js) | Local relay transport, private-address rules and reconnect handling |
| [local-history.js](../packages/sdk-core/local-history.js) | Metadata whitelist, memory history and injected native SQLite history adapter |

### Inside the backend SDK

`index.js` exports the HTTP client plus webhook/migration exports. `webhooks.js` verifies signed webhook bodies and timestamps. `migration.js` manages reviewed rollout policies and durable provider bindings. `migration-common.js` implements scoped identity mappings/validation; `migration-provider.js` adapts independent REST calls; `migration-history.js` imports a reversible read-only archive; `migration-store.js` lazily loads Node SQLite reference persistence.

This host-owned migration archive is separate from both online PostgreSQL history and local device history. It never creates an old call as a fresh invite. See [migration integration](sdk/migration.md).

## 5. Examples and frontends

| Folder | How to read it |
|---|---|
| [examples/demo-backend/](../examples/demo-backend) | `index.js` exchanges isolated Alice/Bob identities for scoped tokens through the API. This synthetic identity provider refuses production mode; it is not a public authentication system |
| [examples/demo-web/](../examples/demo-web) | Browser Calling Lab; `vite.config.js` supplies development API/signaling/demo-backend proxies |
| [examples/demo-mobile/](../examples/demo-mobile) | Foreground RN demo, Metro/Babel configuration and Android/iOS application shells; physical lifecycle behavior remains a separate acceptance task |
| [examples/docs-web/](../examples/docs-web) | Standalone static customer SDK/API documentation website; no calling service needed to read it |
| [examples/external-host/](../examples/external-host) | Unrelated inventory identity integration: SDK-based host, API-only path, signed webhook receiver/inbox and clean packed-package smoke test |
| [examples/migration-host/](../examples/migration-host) | Explicitly simulated providers and migration verification; not an actual messaging or old-provider integration |

Browser entry: [src/index.jsx](../examples/demo-web/src/index.jsx) renders `CallingLab`, or `LocalLab` when `?mode=local` is selected. Under `src/`, `view/` owns these flows; `components/` supplies readiness cards and the isolated microphone test; `hooks/` tracks browser status; `utils/` supplies report downloads; `style/` owns the dark theme. The view subscribes to SDK events and attaches supplied local/remote streams to media elements; it does not implement its own signaling protocol.

Mobile entry: [index.js](../examples/demo-mobile/index.js) registers [src/app.jsx](../examples/demo-mobile/src/app.jsx). `android/` contains Gradle configuration/wrapper, `app/src/main/AndroidManifest.xml`, Kotlin application/activity wrappers and resources. `ios/` contains the Xcode project/shared scheme, Podfile, Swift app/scene wrappers, permissions/privacy configuration and assets. Metro/Babel configuration supports workspace source resolution. A bundle/build result does not establish a phone runtime result.

Docs entry: [src/index.jsx](../examples/docs-web/src/index.jsx) renders `src/view/app.jsx`; `src/pages.js` explicitly imports customer Markdown/schemas; `src/components/markdown.jsx` renders Markdown/diagrams; `src/utils/content.js` provides search/heading/link behavior; `src/style/` owns presentation. Maintainer guides, milestone status, private configuration and reviews are not automatically published. This document is linked from the repository, not added to the customer site's page list.

## 6. Infrastructure and tests

| Folder | Responsibility |
|---|---|
| [infrastructure/coturn/](../infrastructure/coturn) | Reviewed starting configuration for the separate TURN relay; public IP/NAT/firewall settings must match deployment |
| [infrastructure/docker/](../infrastructure/docker) | Production API image and Compose services: database, Redis, migrations, API, proxy and optional monitoring/TURN profiles |
| [infrastructure/nginx/](../infrastructure/nginx) | Native-install reverse proxy example; HTTP/WebSocket routing does not forward UDP media |
| [infrastructure/monitoring/](../infrastructure/monitoring) | Prometheus alerts and optional private Coturn scrape configuration |
| [infrastructure/systemd/](../infrastructure/systemd) | Native API service and optional retention service/timer |
| [infrastructure/scripts/](../infrastructure/scripts) | Deployment preparation, health/role setup, LAN/TURN labs, packaging, native builds, backup/restore, key/retention operations, security inventory and isolated acceptance scripts |
| [.github/workflows/](../.github/workflows) | CI definition; a configured pipeline is distinct from evidence that a remote run succeeded |

Key infrastructure scripts: `deploy-config.js` generates private deployment inputs; `grant-app-role.js` separates migration/runtime DB privileges; `backup.js` creates/restores authenticated encrypted PostgreSQL archives; `operations.js` handles drain/keyrings/retention/erasure; `doctor.js` reports configuration/evidence blockers; `security-report.js` creates audit/SBOM/license/source-scan artifacts. `pack-sdks.js` builds private tarballs; `verify-packed-host.js` installs them into an unrelated clean host. `bundle-mobile.js` and `build-android.js` produce native-development artifacts. `verify-backup.js`, `verify-process.js` and `verify-deployment.js` run their explicitly isolated operational fixtures.

Tests live beside a package/service when they test that component. Cross-component suites live here:

| Test folder | Scope |
|---|---|
| [tests/contract/](../tests/contract) | Generated REST/socket schema drift |
| [tests/e2e/](../tests/e2e) | Online Chromium media, controls, audio and workspace behavior; dedicated backend/DB/Redis fixture and cleanup |
| [tests/c5/](../tests/c5) | Offline browser fixture and real WebRTC with synthetic capture |
| [tests/c6/](../tests/c6) | Customer-console browser fixture and access behavior |
| [tests/docs/](../tests/docs) | Static customer docs navigation, search, diagrams, downloads and content boundaries |
| [tests/load/](../tests/load) | 100-client signaling/control-plane benchmark; not generated media/SFU capacity |

Use explicitly disposable PostgreSQL/Redis test URLs for database fixtures. Keep signaling fixtures sharing a test database sequential. Physical-device, public-network and long media evidence cannot be inferred from passing local synthetic-media tests.

## 7. Startup and request flow

```mermaid
flowchart TD
    Start[server/server.js] --> Config[Load env and runtime configuration]
    Config --> Runtime[Construct services, logger, metrics and drain lifecycle]
    Runtime --> Dependencies[Connect Redis and check PostgreSQL schema]
    Dependencies --> Ownership[Acquire database and Redis ownership leases]
    Ownership --> Recover[Recover and expire existing call metadata]
    Recover --> HTTP[Create HTTP app and attach Socket.IO]
    HTTP --> Workers[Start control, webhook and optional retention workers]
    Workers --> Listen[Listen on API and optional private operations ports]
```

`npm start` invokes this entry point. Database configuration is required; normal startup does not create a database, run migrations or start Coturn. The current API allows one control-plane owner per database. A PostgreSQL advisory lock plus Redis lease enforce that boundary; adding API replicas is not a supported fanout solution.

An ordinary API request passes through `app.js` request metadata/security checks, then route middleware and controller validation, then its service. The controller derives tenant/application/user/device from authenticated credentials. `call.service.js` checks database-backed live session, membership, device ownership and policy for the relevant operation. `database.js` provides transaction boundaries; `idempotency.service.js` and row/advisory locks resolve duplicates and races. Public errors are serialized by `utils/errors.js` and the app error middleware.

## 8. Online call flow, end to end

```mermaid
sequenceDiagram
    participant UI as Host UI
    participant SDK as Client SDK
    participant Host as Host backend
    participant API as Calling API
    participant DB as PostgreSQL
    participant Worker as Control worker
    participant Socket as Socket.IO
    participant Peer as Recipient SDK
    UI->>SDK: connect()
    SDK->>Host: Authenticated user/device token request
    Host->>API: POST /api/v1/tokens with backend API key
    API->>DB: Validate application and persist scoped device/session
    API-->>Host: Short-lived user token
    Host-->>SDK: Scoped token
    SDK->>Socket: Authenticated /calls namespace connection
    UI->>SDK: startCall() after user action
    SDK->>API: Get ICE configuration, then POST /api/v1/calls after capture
    API->>DB: Commit call, participants, event and durable jobs
    API-->>SDK: Authoritative call snapshot
    Worker->>DB: Read pending metadata outbox
    Worker->>Socket: Authorized participant delivery
    Socket-->>Peer: call:invite
    Peer->>API: Fetch current authorized snapshot
    Peer->>API: POST accept after user capture permission
    API->>DB: Lock acceptance and assign winning device
    SDK->>Socket: Targeted RTC offer and ICE
    Socket-->>Peer: Authorized peer signaling
    Peer->>Socket: Targeted RTC answer and ICE
    Socket-->>SDK: Authorized peer signaling
    SDK<<->>Peer: WebRTC media, direct or via Coturn
```

The diagram condenses repeated metadata notifications and both clients' connections. The exact code paths are:

1. **Connect and authenticate:** `sdk-core/client.js` calls the injected token provider and opens Socket.IO. `websocket/index.js` validates the token, emits the authenticated session/epoch and maintains temporary presence. The SDK reconciles authorized history after connecting. API keys never enter the client SDK.
2. **Start:** the SDK checks capabilities/idle state, obtains ICE configuration, requests media after a user action and creates the call over REST using a UUID idempotency key. The service writes the initial online record directly as `RINGING`, revision 1; the protocol also defines `CREATED`, but normal creation does not emit every abstract state.
3. **Commit and invite:** `call.service.js` writes participant/event/outbox metadata in the same transaction. `control.worker.js` dispatches committed jobs through `runtime.deliver`, which is installed by `attachSignaling`. Delivery checks tenant/application/session/membership before emitting. Durable metadata delivery can be repeated; SDK revision handling reconciles it.
4. **Accept or reject:** the recipient fetches current state before presenting a durable invite. Explicit acceptance captures media and posts an action. The server locks the call and records the first winning device; other devices receive answered-elsewhere metadata. Standard SDK lifecycle actions use REST. Supported socket commands share the server service path, and retryable terminal actions can fall back to Socket.IO with the same request ID.
5. **Negotiate media:** `peer-call.js` creates the platform peer connection, attaches tracks, exchanges targeted offer/answer/ICE, buffers early ICE and checks sender/device/DTLS fingerprint consistency. Socket middleware enforces scope, call/device/epoch/sequence and replay rules. SDP/ICE is relayed transiently rather than written to lifecycle history.
6. **Reach ACTIVE:** clients report connectivity over signaling; `call.service.js` validates the selected participants before advancing authoritative state. A connected socket or successful REST creation alone is not an audible-media result.
7. **Operate:** mute/camera/input/screen controls change platform tracks/senders through the adapter. Statistics are summarized locally; optional bounded online quality reports travel through authenticated signaling. Audio playback/autoplay handling belongs to the host UI, illustrated in Calling Lab.
8. **End:** terminal SDK actions release local media promptly and request the server transition. The server persists the terminal event/jobs; remote snapshots trigger peer/track/timer/listener cleanup. The host may refresh history from the API. An unreachable server may need its timeout/recovery path to finalize durable state.

The common state progression is `RINGING -> CONNECTING -> ACTIVE -> RECONNECTING -> ACTIVE`, ending in `ENDED`, `REJECTED`, `CANCELED`, `MISSED` or `FAILED` as allowed by the state graph. Terminal snapshots cannot resurrect a call.

## 9. Other important flows

### Customer login and API-key generation

An operator enrolls a customer through `server/script/create-customer-admin.js`; there is no default public signup/password. `/admin/` calls `/api/v1/admin/...`. `admin.controller.js` enforces the customer session, origin, CSRF and role boundary before `admin.service.js` creates an application, updates policy or delegates key handling. The API key is revealed at issuance; list endpoints provide metadata. The host backend subsequently authenticates with that application key to request user tokens. Customer-console login is not the host application's end-user identity system.

### Webhooks and push

Call transitions enqueue subscription delivery metadata inside their transaction. `webhook.worker.js` periodically invokes `webhook.service.js` to obtain due jobs, decrypt the scoped signing secret, validate/revalidate the destination, sign the body and deliver/retry. The receiving host uses `sdk-server/webhooks.js` and a durable event/inbox deduplication policy. See [webhooks](sdk/webhooks.md).

Push is a separate job type in `outbox`. The control worker invokes `push.service.js`, which drops expired invite references and dispatches through the configured host module. The host owns APNs/FCM device registration, credentials and native receipt/reporting. The built-in adapter boundary is not a complete PushKit/FCM production implementation.

### Reconnect, refresh and shutdown

Token refresh must retain tenant/application/user/device identity. A reconnect obtains a new socket epoch and reconciles authoritative snapshots; media connectivity and signaling connectivity are separate. `peer-call.js` performs bounded ICE recovery. `call.service.js` handles disconnect/setup/ring/recovery deadlines, and `control.worker.js` expires due calls. Process startup recovers persisted calls rather than treating the database as empty.

On a signal or authenticated drain request, `server/server.js` withdraws readiness and blocks new creates through `lifecycle.service.js`. Existing calls/actions and workers remain available during the grace period. At the deadline, outstanding calls receive durable failure before worker/socket/lease/dependency shutdown. See [operations](operations.md).

### Offline local calling

```mermaid
flowchart LR
    UI[Local Lab or host UI] --> Local[Separate local-mode client]
    Local --> Trust[Local identity and verified peer trust]
    Trust --> Relay[LAN WebSocket relay]
    Relay --> Other[Verified peer local client]
    Local <-->|Host-only WebRTC media| Other
    Local --> History[Device-local metadata history]
```

`createCallingClient({mode:'local', ...})` selects `local-client.js`. Hosts supply local identity, explicit peer trust, local signaling and history. Signed envelopes/SDP binding and replay/scope checks precede accepted peer actions. The relay routes signed messages; it is not the trust authority. No online token provider/API/Redis/PostgreSQL/TURN is required by this path. Private host-only ICE has no automatic internet fallback. Browser adapters persist through IndexedDB; native hosts inject persistent signing/trust/SQLite bridges. Export requires consent and does not automatically synchronize history. See [offline guide](offline.md).

### Provider migration

The host backend constructs a scoped coordinator from `sdk-server`. Administrative rollout changes persist a policy revision/audit and require reviewed gate declarations. `reserve()` records a provider and stable request ID before external creation. The platform SDK can create the call with that key; `bindCall()` checks authoritative provider identity/participants before storing the binding. Actions and incoming lookups use the binding, not today's feature flag. Disabling rollout affects new reservations; existing and uncertain calls remain pinned.

`migration-history.js` imports terminal metadata into a separate read-only archive. Dry run is the default; rollback compares the batch's inserted records and refuses changed data. This does not alter the host's source records or the API's live call tables. The example providers are synthetic; actual messaging schemas/provider parity and integration approval remain outstanding.

### Group media foundation

[media-server/rooms/room-manager.js](../media-server/rooms/room-manager.js) manages scoped room/transport/producer/consumer resources using an injected mediasoup worker. [observability.js](../media-server/observability.js) collects aggregate numeric resource usage. `media-server/tests/worker-smoke.js` exercises a real worker/router/transport foundation.

This folder currently has no integrated production service entry point or completed API/SDK group flow. Reserved SFU event names, the room manager and a successful worker smoke test do not enable group calling. Do not read the planned architecture as an implemented media RPC/fanout service.

## 10. Debugging map

| Symptom/change | Start investigating here |
|---|---|
| `DATABASE_URL` missing, startup failure or wrong secret path | `server/config/load-env.js`, `runtime.js`, process environment and startup stage |
| Schema/readiness failure | `server/migrations/`, private readiness/dependency checks and `server/server.js` |
| Calls forbidden despite a valid token | `authorization.service.js`, application policy, scopes and participant/device ownership in `call.service.js` |
| Incoming call never appears | Outbox state, control worker, `runtime.deliver`, authenticated socket and recipient SDK snapshot reconciliation |
| Replayed/epoch errors | `protocol/index.js`, `websocket/index.js`, socket session/refresh and SDK sequence handling |
| Video connects but speech is absent | Device capture/input level, remote audio tracks/playback/autoplay/output, RTP statistics, browser adapter and Calling Lab; API health alone cannot diagnose audio |
| TURN fails or route remains direct | `ice.service.js`, configured URLs/credentials, Coturn public IP/NAT/firewall and selected candidate diagnostics |
| Tracks/timers survive end or camera switch | `peer-call.js`, `media-resources.js`, web/native adapter release hooks and host UI subscriptions |
| Old/duplicate history or state | Authoritative `call.service.js` queries, idempotency/revision handling; identify online, local or migration archive first |
| Customer key/console issue | Admin controller/service, API-key service, cookies/CSRF/origins and `server/public/admin/` |
| Webhook retry/signature problem | Delivery rows, webhook worker/service/destination checks and receiver raw-body verification |
| Offline pairing/reconnect failure | Local trust/identity/transport, relay origin/private-address policy, browser secure context and LAN reachability |
| Group option unavailable | Current C4 implementation boundary; not a feature-flag-only issue |
| Hosting/API works but web demo is absent | Compose hosts the API/console; static demo/docs and an authenticated host token endpoint need their own deployment routing |

## 11. Useful root commands

| Command | Entry/scope |
|---|---|
| `npm start` | Run the calling API/signaling process |
| `npm run migrate` | Apply numbered SQL migrations to the explicitly configured database |
| `npm run demo:backend`, `npm run demo:web` | Development-only identity backend and browser lab |
| `npm run demo:lan` | Standalone private local signaling relay |
| `npm run demo:mobile` | Metro development server for the mobile demo |
| `npm run docs:web`, `npm run docs:build` | Customer docs dev server/static build |
| `npm run sdk:pack` | Private SDK/UI tarballs and integrity manifest |
| `npm run lint`, `npm test`, `npm run test:contract` | Source/unit/integration/schema checks; database tests require the proper dedicated test configuration |
| `npm run test:e2e`, `npm run test:c5:browser`, `npm run test:c6:browser` | Separate online/offline/console browser fixtures |
| `npm run test:c6:packages`, `npm run test:c8` | Clean-package integration and migration acceptance fixtures |
| `npm run deploy:prepare`, `npm run ops:doctor` | Generate deployment inputs and report evidence/configuration blockers |

Read [integration](integration.md) for customer-facing APIs, [deployment](deployment.md) and [operations](operations.md) for hosting/recovery, and [implementation status](../IMPLEMENTATION_STATUS.md) for what is actually verified. Folder existence, sample code and configured CI are not evidence that a platform/network/feature acceptance gate passed.
