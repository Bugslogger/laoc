# Migrating an application's calling provider

The backend package includes a provider migration coordinator, identity mapper, independent REST adapter and reversible history archive. They work with an unrelated host application through injected adapters. They do not modify a messaging application or supply an existing provider's SDK.

Install the matching private tarballs as described in [packaging](packaging.md). Rebuild them after updating source. These additions are part of the current private 0.1.0 source; previously generated tarballs do not acquire new exports automatically.

## Backend ownership and persistence

```js
const {
  createSqliteMigrationStore,
  createMigrationIdentityMapper,
  createMigrationCoordinator,
  createIndependentMigrationProvider,
  createHistoryMigration
} = require('@calling-internal/sdk-server');

const store = createSqliteMigrationStore({filename: privateMigrationDatabasePath});
const options = {
  tenantId: callingApplication.tenantId,
  applicationId: callingApplication.applicationId,
  identitySource: 'your-identity-system',
  store,
  authorize: async ({actorId, operation, request, route}) => {
    // Authenticate the host request first. Resolve its user from that session.
    // Check current tenant membership, blocks and operation-specific permissions.
    return hostCallingPolicy.allows({actorId, operation, request, route});
  }
};
const identities = createMigrationIdentityMapper(options);
const independent = createIndependentMigrationProvider({
  apiUrl: callingApiUrl,
  getAccessToken: async ({tenantId, applicationId, actorId, identity}) => {
    // Resolve this application's server credential and the authenticated device.
    // Use the same calling device/session as the initiating platform SDK.
    return issueHostCallingToken({tenantId, applicationId, actorId, identity});
  }
});
const migration = createMigrationCoordinator({
  ...options,
  providers: {independent, legacy: yourExistingProviderAdapter}
});
```

The names `hostCallingPolicy`, `issueHostCallingToken` and `yourExistingProviderAdapter` represent your host implementations. They are not exported services. Tokens come from the host's authenticated identity exchange described in [authentication](authentication.md); never forward a client-supplied tenant, actor, application key or arbitrary token callback.

This coordinator is backend-only. Its policy, import and rollback methods are trusted administrative operations; exposing them directly as public endpoints would bypass host authorization. Authenticate administrators, enforce tenant roles and CSRF protections, and audit policy changes in your host.

The SQLite reference store uses atomic synchronous transactions, WAL and full synchronization. Protect the database directory, database/WAL/SHM files and backups with host filesystem permissions; review Windows ACLs. It stores identity and call metadata, so include it in your host retention, tenant erasure and recovery procedures. The calling API's PostgreSQL backup/erasure commands do not include this separate file. Use consistent SQLite backup tooling, not a live copy of the database file alone.

For a different persistence backend, implement `transaction(scope, callback)` with a synchronous transaction view exposing `get(bucket,key)`, `put(bucket,key,value)`, `delete(bucket,key)` and `list(bucket) -> [{key,value}]`. It must commit all changes atomically, roll back on any error, isolate scopes and serialize concurrent writes across processes. Network requests occur outside these callbacks. An asynchronous remote database needs a host adapter around equivalent atomic operations; do not pass an async callback to the reference store. The reference history reader scans one scope's archive; benchmark your workload before treating it as a high-volume history service.

## Map existing identities once

```js
identities.mapUser({
  source: 'your-identity-system',
  externalUserId: authenticatedHostUser.id,
  callingUserId: existingCallingUserId // omit to preserve the external ID exactly
});
const device = identities.mapDevice({
  source: 'your-identity-system',
  externalUserId: authenticatedHostUser.id,
  externalDeviceId: authenticatedHostDevice.id
});
```

IDs are opaque, case-sensitive strings, not numeric conversions or display names. Calling device IDs are stable generated UUIDs. Mappings are immutable and tenant/application scoped; collisions and remaps fail. The host must map every independent participant before reserving a call. Provision the calling API's actual pair/contact policy too: a migration identity mapping does not grant permission to call someone.

## Rollout gates and flag

Routing defaults to the existing provider. `getPolicy()` returns its revision. A trusted operator enables a cohort with compare-and-set policy updates:

```js
const current = migration.getPolicy();
migration.setPolicy({
  expectedRevision: current.revision,
  reason: approvedChangeReference,
  independentEnabled: true,
  legacyAvailable: true,
  rolloutPercent: 5,
  rolloutKey: 'initial-cohort',
  evidence: reviewedAcceptanceEvidence
});
```

`evidence` must contain `independentAcceptance`, `integrationApproval` and `parityAcceptance`. Each is `{accepted:true, reference, reviewedAt}` with a nonempty review reference and a timestamp. This validates an operator's declaration; it does not perform the review or establish acceptance. Do not use the synthetic example's evidence for a real rollout. Reference your actual device, media, platform, security and production acceptance results before enabling migration.

The cohort is deterministic for a tenant/application/actor and rollout key. Changing the key changes the cohort. Unsupported independent capabilities stay on the existing provider if it is available and supports the request; otherwise creation fails. The provided independent adapter supports online 1:1 audio/video only. Group routing additionally requires `groupReleaseAcceptance` and a separately verified provider adapter advertising group support. Local/offline calls never use this online coordinator.

## Reserve before client capture, then bind

The host should authorize a start request and reserve one stable UUID `callKey` per user-intended call. An uncertain retry reuses that key and exactly the same peers/kind. Persist or recover it rather than allocating a new one after a timeout.

```js
// Authenticated host backend:
const route = await migration.reserve({
  callKey: hostCallKey,
  actorId: authenticatedHostUser.id,
  peerIds: authorizedHostPeerIds,
  kind: 'audio'
});
// Return only the client fields needed for its selected provider, not this whole record.
```

For independent calling, return the reserved `providerRequestId`, mapped peer IDs and selected provider through your authenticated host endpoint. Keep credentials and administrative evidence on the server. In the browser/native user-gesture handler:

```js
const call = await independentClient.startCall(
  {peerIds: reservation.callingPeerIds, kind: 'audio', mode: 'online'},
  {idempotencyKey: reservation.providerRequestId}
);
// Send call.id and the stable host call key back to your authenticated backend.
```

The backend confirms the binding with `migration.bindCall({callKey, actorId, providerCallId})`. It fetches the provider snapshot through the authenticated adapter and checks initiator, participants, kind and mode. A client-supplied snapshot is never accepted as proof. Media capture, WebRTC and native presentation stay in the platform SDK. The coordinator's `startCall()` alternative creates the provider's control-plane record itself; that method does not capture or connect media.

The SDK retries HTTP creation with the same idempotency key. The API's durable idempotency retention is finite; reconcile an old uncertain call against authoritative history before its expiry rather than retrying creation forever. Pending reservations are counted as undrained. Capture denial or an unknown create outcome must be reconciled by the host; the toolkit does not guess that no external call exists or delete the reservation automatically.

Existing calls resolve through `getRoute({callKey,actorId})` or `getRouteByProviderCall({provider,providerCallId,actorId})`. Incoming events may race binding; queue/retry their resolution in your host. Never route an incoming event by the current rollout flag. Calls created outside the coordinator have no verified route until explicitly reconciled.

`action({callKey,actorId,action,requestId})` and `getCall({callKey,actorId})` use the pinned provider. Actions support accept/reject/cancel/end/leave with stable UUID request IDs. The host authorization adapter runs on every access. The provider must enforce its own identity/membership/state authorization too.

## Existing-provider adapter contract

Inject an adapter with these functions; no existing-provider dependency is installed here:

- `capabilities: {audio:boolean,video:boolean,group:boolean}`.
- `start({tenantId,applicationId,idempotencyKey,request,identities}) -> {callId}`. Persist idempotency before external side effects; if the existing provider lacks deduplication, the host adapter must implement it. Calls returning after a lost acknowledgement must resolve to the same ID.
- `getCall({tenantId,applicationId,actorId,identity,callId}) -> snapshot`.
- `action({tenantId,applicationId,actorId,identity,callId,action,idempotencyKey}) -> snapshot`, also idempotent.

Snapshots use `callId` and canonical states CREATED/RINGING/CONNECTING/ACTIVE/RECONNECTING/ENDED/REJECTED/CANCELED/MISSED/FAILED. Binding also requires `initiatorId`, `participantIds`, `kind` and `mode`. The existing provider uses host identity IDs; the independent adapter uses mapped calling user IDs. Normalize the actual provider's states explicitly. Never infer a terminal result from an HTTP timeout. An unavailable or failed pinned provider is surfaced as an error; calls do not jump to another provider.

## History mapping and rollback

`createHistoryMigration(options)` imports into a separate read-only archive. It never inserts live API calls or outbox events and cannot replay an old invite. Transform the actual host schema into:

```js
const normalized = {
  sourceCallId: existingRecord.id,
  initiatorId: existingRecord.callerId,
  participantIds: existingRecord.participantUserIds,
  kind: 'audio', mode: 'online', state: 'ENDED',
  createdAt: existingRecord.createdAt,
  answeredAt: existingRecord.answeredAt || null,
  endedAt: existingRecord.endedAt,
  endReason: null
};
const archive = createHistoryMigration(options);
const batch = {source: 'your-old-history', batchId: stableBatchUuid, records: [normalized]};
const plan = archive.importBatch(batch); // dry run by default
archive.importBatch({...batch, dryRun: false});
const page = await archive.getHistory({actorId: authenticatedHostUser.id, limit: 20});
archive.rollbackBatch({batchId: batch.batchId}); // dry run
archive.rollbackBatch({batchId: batch.batchId, dryRun: false});
```

Use at most 500 terminal records per batch. All participants need identity mappings. Timestamps require explicit timezones and must be ordered. Local history additionally requires an explicit `localHistoryConsentReference`; there is no automatic offline-history synchronization. Unknown metadata such as SDP, candidate addresses or tokens is not retained.

Deduplication is by tenant/application/source/source-call ID. Changed imports fail atomically. Preserve stable batch IDs for retries. Rollback deletes only unchanged archive rows inserted by that batch, leaving source history and other batches/scopes alone. Edited records block the whole rollback. A rolled-back batch cannot be silently replayed; use a new reviewed batch ID for intentional re-import. Combine the read-only archive with live history in your host UI while keeping provenance and IDs distinct; the calling API history endpoint is unchanged.

## Rollback and retirement

To stop new independent reservations, compare-and-set the policy with `independentEnabled:false` and `rolloutPercent:0`; retain existing provider availability. Existing reservations/calls retain their original provider, including uncertain retries. Inspect `getDrainState()` and reconcile pending calls; keep both providers, credentials and incoming-event handlers running until calls have reached authoritative terminal states. The host's separate authorization policies still apply during drain.

`getLegacyRetirementReadiness()` requires reviewed gates, `legacyRetirementApproval`, a full independent rollout with legacy disabled for new calls, and zero undrained legacy routes. It checks only recorded routes and operator evidence. Inventory all pre-coordinator legacy sessions, pass actual media/platform/history parity and V1/V2 regressions, and review those results before trusting retirement readiness. No method removes the old provider, changes the messaging database, or grants integration/release approval.
