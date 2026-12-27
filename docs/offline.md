# Offline LAN integration

Local mode is a separate foreground, one-to-one SDK path. It does not connect to the calling REST API, Socket.IO, host token issuer, PostgreSQL, Redis, push, STUN or TURN. Both peers must be on a reachable private LAN/hotspot and explicitly verify each other's persistent signing-key fingerprint. There is no automatic switch to online calling.

## Components and trust

Use a namespace that isolates your application/tenant and a stable local user/device identity. Online login does not automatically authorize a local peer. Trust records contain `peerId`, `deviceId`, a SHA-256 **signing public-key fingerprint**, `verified:true`, `blocked:false`, and an expiry. This is not a cached ephemeral WebRTC certificate fingerprint. Legacy fingerprint-only records without a device are insufficient for local calling.

The provided identity adapter uses WebCrypto ECDSA P-256/SHA-256. It signs complete envelopes, including namespace, sender/recipient devices and keys, recipient session challenge, request identity, timestamp, call actions and SDP/ICE. SDP's DTLS fingerprint is consequently bound to the previously verified signing key; the existing media layer also pins that DTLS fingerprint for the call lifetime. Established WebCrypto/native implementations perform cryptographic operations. This implementation has not received an independent security review; no reviewed E2EE claim is made.

Fresh recipient-session nonces and a bounded replay window prevent old invitations from becoming new calls. The standalone relay additionally requires a connection-specific signed challenge before registering routes. The relay verifies route ownership and targets non-discovery messages to the exact application/user/device/signing key. Discovery broadcasts contain only signed identity/presence information. The relay does not store history or process media. WSS protects signaling confidentiality on a LAN; signatures alone do not hide signaling metadata from the relay.

## Browser example

```js
import {
  createCallingClient, createWebMediaAdapter,
  createBrowserLocalStore, createLanSignalingAdapter
} from '@calling-internal/sdk-web';

const namespace = 'your-tenant-app';
const userId = 'your-local-user';
const store = await createBrowserLocalStore({ namespace, userId });
const pairingCard = {
  namespace, userId, deviceId: store.deviceId,
  fingerprint: await store.identity.fingerprint(store.identity.publicKey)
};
// Exchange pairingCard in person/through a trusted channel. Compare the full
// fingerprint before invoking verifyPeer. Do this independently on both devices.
await store.trustStore.verifyPeer({
  peerId: verifiedCard.userId,
  deviceId: verifiedCard.deviceId,
  fingerprint: verifiedCard.fingerprint,
  expiresAt: new Date(Date.now() + 7 * 86400000).toISOString()
});

const client = createCallingClient({
  mode: 'local', namespace,
  identity: { userId, deviceId: store.deviceId },
  localIdentity: store.identity,
  localTrustStore: store.trustStore,
  localHistory: store.history,
  localSignalingAdapter: createLanSignalingAdapter({
    url: 'wss://192.168.1.20:5103/local'
  }),
  mediaAdapter: createWebMediaAdapter()
});
client.on('incomingCall', ({call}) => showAcceptReject(call));
client.on('peersChanged', ({peers}) => showVerifiedReachablePeers(peers));
await client.connect();
const call = await client.startCall({
  peerIds: ['verified-peer'], kind: 'video', mode: 'local'
});
// Existing call controls, track events, stats, accept/reject/cancel/end and
// bounded ICE restart remain available. Dispose before closing the store.
await call.end();
await client.dispose();
store.close();
```

`getCapabilities()` reports `online:false`, `localCalling:true`, `groupCalling:false`, `wifiDirect:false`. Creating an online client still reports local calling unavailable; supplying a LAN URL alone does not activate local mode. SDK configuration requires every local dependency up front and never calls `getAccessToken` or `fetch`.

## Standalone LAN relay and demo

For a same-computer development exercise:

```sh
npm run demo:lan
npm run demo:web
```

Open two independent browser profiles at `http://127.0.0.1:5173/?mode=local&user=alice` and `http://127.0.0.1:5173/?mode=local&user=bob`. Create/load identities, exchange and compare pairing cards, explicitly verify each peer, and connect to `ws://127.0.0.1:5103/local`. The calling API and its databases can remain stopped. The online demo is still available at `/`.

For separate devices, configure the relay process with `LAN_HOST` set to its private interface, `LAN_PORT` (default 5103), `LAN_ALLOWED_ORIGINS` as an explicit comma-separated list, and `LAN_TLS_CERT`/`LAN_TLS_KEY` pointing to trusted local certificate/key files. Use WSS and serve the demo/app through trusted HTTPS on a private address. There is no certificate bypass. Bind only the required LAN interface and permit that port only on the local firewall profile. Do not expose or forward the relay to the public internet. Its hard limits are 32 connections, 96 KiB envelopes, 100 messages/second/connection and bounded outbound buffering.

The address is supplied manually or by an existing host local-discovery adapter. The provided relay discovers verified peers on that address through signed presence; it does not scan subnets or implement Bonjour/Wi-Fi Direct. Literal private/link-local/loopback IPs are required, avoiding external DNS. ICE uses no servers or pre-gathered candidate pool; outgoing SDP/candidates retain only private/link-local or mDNS host candidates, and incoming non-host candidates are rejected. Internet routing, external STUN/TURN and online fallback are unavailable in this mode.

## Local lifecycle and recovery

The initiator coordinates revisioned state over mutually authenticated signaling. Accept selects the already verified invitee device. Simultaneous invitations use caller identity ordering; explicit actions remain idempotent at terminal state. Default ring/setup/reconnect deadlines are 30/20/30 seconds; callers may configure each between 100 ms and 120 seconds. Capture starts only on start/accept. Permission errors, expired/blocked trust, invalid signatures, wrong devices, stale invitations and mismatched descriptions fail closed.

Relay loss does not tear down established media. The adapter retries its same LAN address, reauthenticates its route and exchanges local snapshots on recovery. Media failure uses bounded ICE restart on the same private network and fails explicitly after its retry/deadline budget. If a peer disappears, setup/recovery times out; no cloud push or WAN path is attempted. Changing namespaces, origins, keys or device IDs requires appropriate new trust. AP isolation, denied local-network permission, incompatible hotspots and unreachable private interfaces require a user-visible error.

## Persistence and React Native

Browser storage uses IndexedDB scoped by namespace/user, persistent non-extractable signing keys, verified trust records and whitelisted local call metadata. Media, SDP, ICE addresses and credentials are not call-history fields. History stays local. `clearHistory()` deletes history; `exportLocalHistory({consent:true})` returns metadata only after explicit host/user consent and does not upload anything. Any host synchronization must be a separate, explicitly approved operation; imported history must never create invitations. After a client restart, interrupted persisted calls are marked failed, not resumed as invitations.

The core has no DOM dependency. React Native can use the same local client through `@calling-internal/sdk-react-native`, with its existing WebRTC media adapter, a LAN WebSocket implementation, a persistent native signing adapter and host trust store. `createLocalIdentity({crypto,keyPair})` accepts a WebCrypto-compatible native provider; without one, supply `{publicKey, sign, verify, fingerprint}` backed by an established native implementation using the same canonical envelope and ECDSA P-256/SHA-256 wire format. Persist private keys securely; do not regenerate identity silently or use online tokens as local trust.

`createSqliteLocalHistory({namespace,userId,database})` supplies parameterized SQLite history storage. The injected native database bridge must implement asynchronous `execute(sql,parameters)` and `query(sql,parameters)` returning row objects. Initialize it once before constructing the client. Store namespaces separately for tenants/users. Native signing/storage providers are host adapters, not bundled native crypto or SQLite dependencies. No physical React Native offline call or native background offline mode is claimed by this implementation.

## Acceptance procedure

1. Build/install the exact app on two physical devices. Pair in person and record browser/OS/device versions and the LAN/hotspot topology.
2. Disconnect the router WAN; stop the calling API, host token issuer, PostgreSQL, Redis and TURN. Keep only the private LAN relay and locally served/cached app available.
3. Capture network traffic and confirm calling traffic stays between the local devices/relay, with no external DNS, HTTP, STUN, TURN or token requests. Inspect sanitized stats for a host-only route.
4. Verify two-way voice/video, reject, cancel, end, mute/camera and supported screen sharing. Test permission denial, wrong/expired/blocked trust, AP isolation and duplicate/stale invitations.
5. Interrupt media connectivity and restore the LAN within the reconnect budget; verify recovery. Stop only signaling and verify established media can continue, then restore signaling. Test permanent loss for a bounded failure and released capture.
6. Relaunch, inspect local-only history, delete it, and verify no history synchronization occurs without explicit consent. Repeat with a supported hotspot and both mobile adapters as applicable.

Run `npm run test:c5` for local protocol/relay checks and `npm run test:c5:browser` for the standalone Chromium RTP suite. Automated synthetic media and same-host networking do not replace this physical WAN-disconnected acceptance procedure. Wi-Fi Direct remains unavailable until an implementation and compatibility evidence exist.

