# C8 migration parity and acceptance

Updated 27 December 2026. This matrix records evidence and blockers, not authorization to integrate. No messaging source, database, identity schema or existing-provider runtime was accessed.

| Requirement | Independent / standalone evidence | Actual existing host/provider | Acceptance |
|---|---|---|---|
| Authenticated identity | Immutable scoped user/device mapping; real REST calls use mapped identities and scoped sessions | Actual ID/device/contact/block schema and adapter not supplied | Blocked |
| Lifecycle and retries | Real REST create/read/reject/cancel, durable request deduplication, verified binding and host authorization tests | Existing-provider action/idempotency/state translation not verified | Blocked |
| New-call rollout / rollback | Default existing provider, reviewed evidence declarations, deterministic cohorts, compare-and-set flags, pinned existing calls and restart recovery tested | Host feature endpoints, incoming-event routing and production rollout not integrated | Blocked |
| History | Terminal metadata archive, dry run, deduplication, provenance, membership/pagination and conflict-safe atomic rollback tested | Actual source transformation, record reconciliation, UI merge, backup and retention not verified | Blocked |
| Direct and TURN media | Prior same-host synthetic Chromium media evidence; final regression results recorded separately | Actual previous-provider baseline and separate-network comparisons absent | Blocked |
| Group calling | Current independent control-plane/client group integration unavailable | Three/eight-person baseline and approved encryption mode not established | Blocked |
| Native lifecycle | SDK adapter source and previous build evidence; physical iOS/Android/background/push acceptance remains incomplete | Actual messaging lifecycle/audio-route parity untested | Blocked |
| Offline | Separate local path has synthetic browser evidence; physical WAN-disabled acceptance incomplete | Existing host offline integration and consent/history parity absent | Blocked |
| V1/V2 messaging | No messaging files modified | Actual V1/V2 regression suite not supplied or executed | Blocked |
| Existing-provider retirement | Toolkit reports policy/evidence/drain blockers; it cannot discover pre-coordinator sessions | Full session inventory, production rollback rehearsal and retirement approval absent | Blocked |

## Required host evidence before integration

Document the actual tenant/application/user/device/contact/block/history schemas and identify their owner. Supply the approved integration target and an existing-provider adapter meeting the SDK contract without adding its dependency to this independent project. Review immutable ID mappings and run dry-run history reconciliation on an isolated export. Establish baseline behavior, then execute the direct/relay/group/native/offline matrix and V1/V2 regressions in the approved host environment.

Rehearse disabling new independent reservations during active calls and a lost creation acknowledgement. Verify that each call finishes on its original provider, history remains readable with provenance and rollback preserves changed/source records. Inventory sessions that predate routing records. Preserve both providers and credentials through drain. Record the evidence, reviewer, date, deployment configuration and rollback outcome before expansion or old-provider removal.

Actual messaging integration still requires the separate approval and acceptance gate in `AGENTS.md`. Group mode has its own approval/security boundary. Synthetic gate references from local tests never satisfy these requirements.
