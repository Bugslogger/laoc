# Standalone provider migration acceptance example

From the repository root, run `npm run demo:migration`. This creates a private disposable SQLite store under `.verification/c8/`, maps unrelated employee IDs, enables an explicitly synthetic cohort, restarts storage, disables new independent calls while ending an already pinned call, and imports/rolls back terminal history. The disposable database is removed; `sample-acceptance.json` retains results without user/device/call identifiers.

Both providers in this example are simulated. It does not load an existing calling SDK, connect media, reach the messaging application or certify parity. `npm run test:c8` also exercises the real independent REST API against dedicated local PostgreSQL/Redis test services and validates the migration failure paths.

See [the migration SDK guide](../../docs/sdk/migration.md) for the production adapter and trusted administrative boundaries. Use your actual host authentication/policy, reviewed evidence and existing-provider adapter for a separately approved integration. Never copy the synthetic gate declarations into deployment configuration.
