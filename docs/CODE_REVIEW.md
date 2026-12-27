# Milestone implementation review

Reviewed 15 December 2026 against root CALLING_SYSTEM.md, current commit `502d261`, and the current working tree. This is a source review and local verification, not a security audit or physical-device acceptance. Application source was not changed during the review.

## Findings

1. **P1 — Receive transports cannot complete DTLS connection.** `media-server/rooms/room-manager.js:55` always calls `ownedTransport(..., 'send')`. A transport created for its legitimate receiver with direction `recv` consequently fails `connectTransport` with `TRANSPORT_FORBIDDEN`. Consuming requires a connected receive transport, so this blocks an eventual real SFU receive path. Reproduced with the manager and fake worker. Validate ownership independently of direction for connection; keep direction restrictions on produce/consume. Add a test that connects both owned send and receive transports rather than consuming from an unconnected fake transport.

2. **P1 — Concurrent first joins create competing routers and lose participants.** `media-server/rooms/room-manager.js:20` reads the room map before awaiting router creation and inserts only after the await. Two simultaneous joins both create a router; the later insertion replaces the earlier room. Reproduction returned two routers, one room, and participant counts `[1,1]`; manager shutdown left one router unclosed. The lost participant cannot subsequently access its endpoint, and the orphan retains native resources. Serialize/deduplicate room creation per scoped room key and handle shutdown/failure while creation is pending. Test concurrent first joins and closure during creation.

3. **P2 — Native incoming UI remains ringing when a different device answers.** `packages/sdk-react-native/index.js:60` dismisses only terminal call states. Server acceptance produces CONNECTING with the selected device, and `PeerCall.update` cleans up losing devices without emitting `ended`; the lifecycle never dismisses those system calls. A synthetic CONNECTING update selecting another device produced zero UI dismissals. Dismiss the local presentation when ownership is assigned elsewhere, without ending the winning call. Cover the complete two-device lifecycle, not only the server's atomic acceptance.

4. **P2 — SFU cleanup listens to close events that real mediasoup does not emit on the resource itself.** `media-server/rooms/room-manager.js:21`, `:45` and `:64` attach ordinary `close` listeners; real mediasoup emits explicit closure through `resource.observer`. The fake resource emits ordinary `close`, hiding this mismatch. A real mediasoup worker/transport/audio producer reproduced `closeProducer` returning `{closed:true}` twice, whereas the existing fake test expects the second call to return false. Closed producers remain retained in the endpoint map, and other explicit closure callbacks likewise miss cleanup. Use the real observer and parent-closure events, explicitly remove resources where appropriate, and make test doubles match real event semantics.

5. **P2 — Failed mobile connection attempts retain native event subscriptions.** `examples/demo-mobile/src/app.jsx:35` creates a lifecycle before `sdk.connect()`, but the failure branch at `:44` disposes only the SDK. The next attempt replaces the ref without disposing the old lifecycle. Old native answer/end handlers can still target a disposed SDK; a stale answer failure calls `endCall` on the same system UUID and can dismiss the current call. Dispose the lifecycle on failed connect and before replacement, and serialize connect attempts. Cover fail/retry/answer and unmount during initialization.

## Local verification

- `npm run lint`: passed.
- `npm test`: 59 passed, zero failures/skips, including local PostgreSQL/Redis integration tests.
- `npm run test:contract`: one passed, no generated-contract drift.
- `npm run demo:mobile:bundle -- android`: failed resolving `react-native-callkeep` imported by the mobile demo. It is declared and locked, but absent from this working installation. The new server workspace is also not linked in the current installation. This is an installation/verification blocker, not proof of a bad dependency declaration. Root dependencies were not replaced during this review because the development web server is running. Reinstall from the lockfile in a clean workspace and repeat bundling/autolinking/native builds.
- Targeted manager reproductions confirmed findings 1 and 2; a lifecycle callback reproduction confirmed finding 3; a real mediasoup worker/producer confirmed finding 4. Finding 5 follows from the failed-connect cleanup and native handler control flow; no physical native reproduction was performed.
- Browser E2E, updated APK compilation, iOS compilation, phone calls and public/separate-network TURN were not run in this review. The previously built APK predates CallKeep and cannot establish current native compatibility.

## Milestone assessment

| Gate | Current assessment | Missing implementation or evidence |
|---|---|---|
| C0 | Partial | iOS/native runtime compatibility, Linux verification, complete dependency/license/security findings |
| C1 | Implemented; local integration passes | Remote CI and release hardening remain separate gates |
| C2 | Implemented P2P path; acceptance open | Physical Android/iOS and separate-network forced TURN; rebuild current mobile changes |
| C3 | Partial implementation | Fix native lifecycle findings; APNs/FCM adapter, native PushKit receipt, execution/audio-session policy, physical locked/background/terminated and route checks |
| C4 | Foundation only | Fix SFU findings; group call state, authenticated media RPC/socket commands, mediasoup-client adapters, 3/8-party RTP and crash/load evidence; required group encryption/release decision |
| C5 | Foundation only | Trust-record validation exists, but no authenticated local signaling/media/state/history path or WAN/backend-disabled physical test |
| C6 | Foundation only | Server token/revocation helper exists; clean npm-pack installation, independent/API-only host example and signed SSRF-safe webhooks remain. Subscription route still returns 501 |
| C7 | Foundation only | HTTP counters and an operations outline exist; actual load/security/backup-restore/deployment/draining evidence and broader observability remain |
| C8 | Preparation only | Provider-selection helper exists; host adapter, identity/history mapping, persisted routing and migration/rollback parity are not implemented. Separate integration approval remains required |

Adding files for each C does not complete those milestones. The current status document correctly keeps C3–C8 incomplete. The next implementation priority is to fix the SFU and native lifecycle defects, restore/reverify the current mobile installation, then complete one end-to-end milestone path at a time.
