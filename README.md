# Independent calling system

This is a separate calling project governed by [CALLING_SYSTEM.md](docs/CALLING_SYSTEM.md). C1 implements a standalone online 1:1 control plane: tenant/application authentication, scoped calling tokens, transactional call state, REST and Socket.IO signaling. C2 adds headless web/RN SDK source, a real browser P2P demo and a mobile demo scaffold; physical-phone and separate-network acceptance remains incomplete. It has no runtime dependency on the messaging application or LiveKit. See [C2 setup and limits](docs/c2.md).

For a folder-by-folder explanation, key source files, startup/call-flow diagrams, storage boundaries and debugging pointers, read the [codebase and code-flow guide](docs/codebase-guide.md). It describes the current implementation and distinguishes examples, generated files and unfinished features.

Use Node 22.13+ within the declared engine range. Follow [C1 local setup, authorization and protocol](docs/c1.md). With a dedicated PostgreSQL `DATABASE_URL` in your ignored `.env` and Redis running locally:

```text
npm ci
npm run setup:local
npm run migrate
npm start
```

Run `npm run lint`, `npm test`, `npm run test:contract` and `npm run demo:build`. Required database/Redis acceptance uses `npm run test:integration` and fails without explicit test connection URLs; see the C1 guide. The suite also creates a mediasoup worker and Opus router, then closes both. It does not connect media callers, verify codecs on devices or prove React Native compatibility. See [implementation status](IMPLEMENTATION_STATUS.md), [compatibility](docs/compatibility.md), and [security](docs/security.md).

The initial C1 schema can be applied to a dedicated PostgreSQL database by setting `DATABASE_URL` and running `npm run migrate`. The database isolation test runs only when `CALLING_TEST_DATABASE_URL` points to a migrated, disposable test database; otherwise it is skipped. The migration is forward-only: before applying it to any non-disposable environment, take and verify a backup; rollback requires restoring that backup. Do not point it at the messaging application's database.

Application API keys are described in [API key setup](docs/api-keys.md). Operators can provision applications through the protected API; host backends exchange their application credential for scoped user/device tokens. See the [OpenAPI](docs/openapi.yaml), [AsyncAPI](docs/asyncapi.yaml), and C1 guide before integration.

For SDK purpose, supported platforms, architecture, backend token exchange, web examples and REST/Socket.IO integration, read the [SDK and API integration guide](docs/integration.md). The standalone API now serves the customer console at `/admin/` for tenant-scoped application/policy/API-key management; follow [console enrollment and setup](docs/customer-console.md). No default customer password is created.

Private SDK/UI release `0.1.0` is available through `npm run sdk:pack`; seven tarballs and an integrity manifest are written to `.verification/c6-packages/`. `npm run test:c6:packages` installs them into a clean unrelated host and verifies real token/socket/invite/reject/history integration. [Signed webhooks](docs/sdk/webhooks.md), durable delivery/receiver examples and [optional UI packages](docs/sdk/packaging.md) are included. Nothing is published to a public registry. See [C6 evidence](docs/c6.md).

Run `npm run docs:web` to open the standalone documentation website at `http://127.0.0.1:5175`. It reads the existing guides directly and includes search, navigation, diagrams, copyable examples and schema downloads. Build with `npm run docs:build`; static output is `examples/docs-web/dist/`. See [documentation website setup](examples/docs-web/README.md) for preview, deployment and tests. The docs website runs independently of all calling services.

For the local Alice/Bob browser calling demo, run `npm run demo:setup`, then `npm start`, `npm run demo:backend` and `npm run demo:web` in separate terminals. Follow [Calling Lab setup](docs/c2.md) for direct/TURN routes, SDK APIs and the mobile demo. Same-host synthetic-media tests do not prove physical-device or separate-network behavior.

For the independent offline LAN demo, run `npm run demo:lan` and `npm run demo:web`, then open `/?mode=local&user=alice` and `/?mode=local&user=bob` in separate browser profiles. Exchange and verify pairing cards on both sides before connecting. No calling API, token issuer, PostgreSQL, Redis or TURN is required. See [offline setup and acceptance](docs/offline.md) and the [local SDK guide](docs/sdk/local.md). Physical WAN-disconnected/mobile/hotspot acceptance remains open.

For replacing an application's existing calling provider, the [migration SDK guide](docs/sdk/migration.md) covers durable routing, tenant-scoped identity mappings, gated cohort rollout and reversible history archives. `npm run demo:migration` runs a disposable synthetic example; `npm run test:c8` also checks the real independent REST path using dedicated test services. Actual messaging integration, parity and old-provider removal remain subject to separate approval and acceptance. See [C8 status](docs/c8.md).
