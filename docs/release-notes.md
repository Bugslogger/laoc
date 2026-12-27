# Private production-tooling update

27 December 2026. This update adds production engineering around the existing standalone control plane. It does not declare the full system production accepted.

- Added fixed-field Winston JSON logging, bounded Prometheus metrics, private authenticated operations, process/queue/dependency/quality diagnostics and alert templates.
- Added readiness withdrawal, graceful call draining, bounded forced terminal shutdown and a database-wide control-plane lease. Fixed shutdown waiting for in-flight worker work.
- Added overlapping token-key IDs, encrypted webhook key IDs/rewrapping, scoped retention, explicit tenant erasure and authenticated encrypted database backup/empty-target restore.
- Added digest-pinned Linux container deployment, restricted app DB/Redis roles, non-root API/proxy, TLS routing and systemd/native deployment instructions.
- Added security inventory/SBOM/secret scans, load and recovery reports. Removed the unused Sequelize dependency and its vulnerable transitive UUID package; no ORM/storage migration was performed.
- Optimized metadata dispatch to filter nonparticipants before authorization, use a narrow membership check and bound concurrent delivery, retaining transactional outbox retry and revision reconciliation.

Upgrade requires migration `005_operations.sql`; run local setup for new metrics/backup secret defaults and review the new operations/retention settings. Retention is disabled by default. New optional online quality samples include `connectionType`; SDK `telemetry:false` disables them. No candidate addresses/SDP are telemetry fields. Rebuild private SDK artifacts when distributing updated source; existing clients remain supported by the updated server's optional field.

Back up before migration, preserve keyrings and durable jobs across rollback, and retain the previous code/configuration. The additive columns/indexes can remain if rolling back API code; do not drop live tables or key material as a rollback shortcut. Drain before service replacement and verify restored metadata before relying on a recovery plan.

Outstanding: independent security/license review, public trusted TLS and separate-network TURN, Linux non-Docker host verification, 30-minute media/resource evidence, C4 group acceptance/encryption decision, physical native matrix, owner release decisions and remote CI results. No production SLA/capacity, reviewed E2EE or messaging migration approval is implied.

## Private migration-toolkit addition

Added the backend migration coordinator, scoped identity/device mappings, durable rollout policies/provider bindings, independent REST adapter and reversible terminal history archive. The SDK online `startCall` options now accept a host-reserved UUID `idempotencyKey`. Rebuild the private tarballs when distributing this source; previously packed files remain unchanged until rebuilt.

The toolkit uses a separate host-owned migration store, not the calling API's live history tables. Deploy its host authorization/admin boundaries and backup/retention policy deliberately. Rollback disables new independent reservations while existing reservations/calls stay pinned; keep both providers and credentials available through reconciliation/drain. Actual messaging integration and old-provider removal remain unapproved and unverified. See the [migration guide](sdk/migration.md) and [parity matrix](c8-parity-matrix.md).
