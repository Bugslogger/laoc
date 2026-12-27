# Calling operations runbook

All commands run from this repository. Read their dry-run output before an irreversible action. Real production URLs and secret files are operator configuration; examples contain no credentials. Run backups, load fixtures and destructive acceptance only against their intended isolated targets.

## Database backup and restore

Install matching PostgreSQL client tools. On Windows the tool discovers the installed PostgreSQL `bin` directory; override `PG_BIN_DIR` if needed. On Linux use the intended tools on PATH. `BACKUP_ENCRYPTION_KEY_PATH` must refer to exactly 32 random binary bytes; local setup creates one in ignored storage. Protect and escrow that key separately. Connection credentials are passed to PostgreSQL tools through their environment, not command-line URLs.

```sh
node infrastructure/scripts/backup.js create --output .verification/calling.backup
```

Backup exports one repeatable-read snapshot, records a table/count inventory in its encrypted payload, streams a custom-format `pg_dump` through Node's AES-256-GCM implementation and authenticates the archive header. Output creation is exclusive and never overwrites an existing archive. Keep completed encrypted archives on durable protected storage and implement the approved retention/offsite policy. This versioned wrapper uses established authenticated encryption; it is not an independently audited backup product.

Create a separate empty database and set `RESTORE_DATABASE_URL` to it:

```sh
node infrastructure/scripts/backup.js restore --input .verification/calling.backup --confirm-empty
```

The tool authenticates/decrypts before contacting the target or running restore, rejects the original source tuple and nonempty targets, restores without ownership/ACL changes and compares table counts. Temporary plaintext is created with restricted permissions in the staging directory and removed afterward. A process/host crash may leave staging data; restrict and inspect that directory. Table counts and authenticated bytes do not replace application-level recovery drills. `npm run test:c7:backup` tests a disposable localhost restore, tampering and nonempty-target refusal, then drops only the database it created.

## Signing keys and encrypted webhook secrets

```sh
node infrastructure/scripts/operations.js keyring --kind token --directory .local-secrets --legacy-file .local-secrets/token-signing.key
node infrastructure/scripts/operations.js keyring --kind webhook --directory .local-secrets --legacy-file .local-secrets/webhook-encryption.key
```

The generator creates a new active random key, preserves previous entries, writes atomically and returns only file/identifier metadata. It does not rewrite the service environment or delete old keys. Configure `TOKEN_SIGNING_KEYRING_PATH` and `WEBHOOK_ENCRYPTION_KEYRING_PATH`, then use the drain/restart procedure to load them. Tokens carry an allowlisted `kid`; unsigned/unknown/removed IDs fail closed. A `legacy` entry accepts earlier tokens without a key ID. Keep previous signing keys until no process issues with them and all issued sessions (up to 900 seconds plus skew/rollback allowance) have expired. There is no multi-instance rolling-service guarantee.

Rewrap webhook secrets with the new encryption key while retaining the old key:

```sh
node infrastructure/scripts/operations.js rewrap-webhooks
node infrastructure/scripts/operations.js rewrap-webhooks --apply
```

Optionally scope the operation with `--tenant`. Dry run decrypts and reports the candidate count without rewriting. Apply locks rows, authenticates each old envelope and encrypts with the active key ID; the receiver signing secret/version remains unchanged. Missing or wrong keys fail the transaction. Before retiring keys, verify no database rows reference them and retain keys needed by all retained backups. Do not confuse this with the separate subscription signing-secret rotation API.

## Retention and deletion

```sh
node infrastructure/scripts/operations.js retention --all-tenants --days 90
node infrastructure/scripts/operations.js retention --tenant TENANT_UUID --days 90 --apply
```

Policy accepts 7–3650 days and bounded batches. It selects only terminal calls older than the cutoff, removes their dependent metadata/jobs and expires old sessions/idempotency records. Active/recent calls are retained. The scheduler is opt-in; local defaults do not delete user history. For larger backlogs, schedule repeated batches and monitor lag/database load. Deletion from the live database does not erase retained archives or host copies; the retention/offboarding policy must cover those separately.

For approved full tenant offboarding, quiesce/drain its traffic first:

```sh
node infrastructure/scripts/operations.js erase-tenant --tenant TENANT_UUID
node infrastructure/scripts/operations.js erase-tenant --tenant TENANT_UUID --apply --confirm-tenant TENANT_UUID
```

Erasure refuses active calls, requires the exact confirmation ID and transactionally removes that tenant's credentials, sessions, applications, accounts and call/webhook metadata. Other tenants are untouched. Global secret files are not tenant-specific and are not deleted. Redis pseudonymous presence/replay/rate keys expire normally; subsequent credentials fail DB authorization. Coordinate retained backups/exports before claiming complete offboarding.

## Security, capacity and release evidence

- `npm run ops:security`: current production dependency audit, CycloneDX SBOM, license inventory and source-pattern secret scan. These are automated inventories, not an independent security/legal review. The unused Sequelize dependency was removed; its old `uuid` finding is described in [GHSA-w5hq-g745-h8pq](https://github.com/advisories/GHSA-w5hq-g745-h8pq). Persistence continues to use the existing parameterized `pg` implementation.
- `npm run test:c7:load`: 100 real Socket.IO clients, 50 authorized calls, isolation and teardown checks against explicit disposable services. This is signaling/control-plane load with no generated media. Do not run it concurrently with other signaling fixtures sharing the same test database. Longer `--hold-seconds` runs still do not establish a 30-minute media/SFU resource result.
- `npm run test:c7:process`: native Node process lifecycle, readiness withdrawal, new-call rejection, existing terminal action, forced durable failure and captured-log checks. The local run is Windows; Linux without Docker is not inferred.
- `npm run test:c7:deployment`: disposable Linux-container stack with non-root API, restricted DB role, private operations, TLS proxy and Prometheus checks. Loopback self-signed test certificates do not verify public trust.
- `npm run ops:doctor`: configuration and evidence checks, including owner-reviewed external references. A blocked report is expected in local development. Do not turn missing gates into success by inventing review records.

CI now contains these checks and artifact export. Its remote execution remains unverified until that workflow actually runs. The separate messaging migration still requires C8 acceptance and approval.
