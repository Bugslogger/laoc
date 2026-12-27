# @calling-internal/sdk-server

Private calling integration package, version 0.1.0. Install the matching tarball set with npm. Use only documented public exports.

See the SDK/API customer guides in docs/sdk and docs/integration.md in the source distribution. API keys are backend-only; browser/native clients receive short-lived user tokens. Native runtime and platform support require separate validation.

Private distribution only; UNLICENSED. No public registry publication or open-source license grant is implied.

Provider migration exports: `createMigrationCoordinator`, `createMigrationIdentityMapper`, `createHistoryMigration`, `createIndependentMigrationProvider` and backend-only `createSqliteMigrationStore`. The latter lazily loads Node's built-in SQLite API. See `docs/sdk/migration.md` in the source distribution for persistence, trusted administrative boundaries, adapter contracts and rollback. Defaults keep the existing provider; no messaging platform is integrated by these exports.
