# Local LAN calling

Use local mode for foreground one-to-one voice/video between verified devices on a reachable private LAN or hotspot. It has a separate signaling and identity path from online calling. There is no automatic internet fallback, group calling, cloud push or Wi-Fi Direct support.

## Architecture

```mermaid
flowchart LR
    A[Device A SDK and local trust] <-->|Signed local signaling| R[Private LAN relay]
    R <-->|Signed local signaling| B[Device B SDK and local trust]
    A <-->|Host-only WebRTC media| B
    A --> HA[(Local metadata history)]
    B --> HB[(Local metadata history)]
```

The calling API, host authentication server, PostgreSQL, Redis, STUN and TURN are not dependencies of local sessions. The relay routes signaling to the verified application/user/device/key and never carries media. Manual private-address configuration or your application's local-discovery adapter supplies the relay address. Signed presence discovers verified peers at that address.

## Pair before calling

Create a persistent local signing identity on each device. Exchange its application namespace, user ID, device ID and full SHA-256 public-key fingerprint through a trusted channel or in person. Compare fingerprints before explicitly storing a verified, unblocked, expiring trust record on **both** devices. A signing-key fingerprint is distinct from an ephemeral WebRTC DTLS fingerprint.

The identity adapter signs invitations, state, SDP and ICE using WebCrypto ECDSA P-256/SHA-256. Recipient session challenges, timestamps and replay tracking reject stale messages. Signed SDP binds the media certificate fingerprint to the verified identity; the media adapter also pins the certificate for the call. No independently reviewed E2EE claim is made. Use trusted HTTPS/WSS to protect signaling confidentiality on the LAN.

## Browser integration

```js
import {
  createCallingClient, createBrowserLocalStore,
  createLanSignalingAdapter
} from '@calling-internal/sdk-web';

const namespace = 'tenant-application';
const userId = 'local-alice';
const store = await createBrowserLocalStore({namespace, userId});
// Explicitly verify each other's pairing card through store.trustStore.verifyPeer
// before connecting. Preserve keys; changing keys requires new verification.
const client = createCallingClient({
  mode: 'local', namespace,
  identity: {userId, deviceId: store.deviceId},
  localIdentity: store.identity,
  localTrustStore: store.trustStore,
  localHistory: store.history,
  localSignalingAdapter: createLanSignalingAdapter({
    url: 'wss://192.168.1.20:5103/local'
  })
});
client.on('incomingCall', ({call}) => showIncomingCall(call));
client.on('peersChanged', ({peers}) => showReachablePeers(peers));
await client.connect();
const call = await client.startCall({
  peerIds: ['local-bob'], kind: 'video', mode: 'local'
});
await call.end();
await client.dispose();
store.close();
```

`store.identity.publicKey`, `store.deviceId` and `await store.identity.fingerprint(store.identity.publicKey)` provide the pairing-card values. After explicit comparison, call `store.trustStore.verifyPeer({peerId,deviceId,fingerprint,expiresAt})`; the browser helper accepts expiry within 30 days. `blockPeer(peerId)` revokes local trust. The client rechecks trust on signaling/actions and periodically during an active session.

The usual accept/reject/cancel/end, track events, mute/camera controls, platform-supported screen sharing, stats and bounded ICE restart remain available. Local configuration forces no ICE servers and permits only private/link-local or mDNS host candidates. A healthy online API cannot make isolated LAN peers reachable.

## Storage and recovery

Browser IndexedDB stores non-extractable signing keys, scoped trust and up to 500 metadata history records. It does not record media or store SDP/ICE in history. `getHistory()` reads local records; `clearHistory()` deletes them. `exportLocalHistory({consent:true})` exports metadata only after explicit consent and does not upload it. Any host synchronization is a separate operation and must not replay records as invitations.

The initiator coordinates revisioned local state. Ring/setup/reconnect deadlines and bounded media retries release capture on failure. Established media can continue during relay loss; reconnect uses the same private relay and authenticated local snapshots. Interrupted history after an app restart is marked failed rather than presented as a new invitation.

## Platform requirements

The browser requires a secure context, IndexedDB, WebCrypto, WebSocket and the [Web SDK media APIs](web.md). Loopback HTTP is a development exception; capture at a private LAN IP requires trusted HTTPS, with WSS signaling. Local-network permissions, AP isolation and hotspot routing can prevent reachability. Physical WAN-disconnected/browser/hotspot compatibility is not yet verified.

React Native can use the same core local client with the native media adapter and injected persistent signing/trust adapters. The signer interface is `{publicKey,sign,verify,fingerprint}` using the same ECDSA wire format; use an established native cryptographic provider. `createLocalIdentity({crypto,keyPair})` accepts a WebCrypto-compatible provider. `createSqliteLocalHistory({namespace,userId,database})` supplies parameterized SQLite metadata storage; inject `execute(sql,parameters)` and `query(sql,parameters)` returning row objects. Native cryptography and database bridges are host dependencies, and physical native offline behavior remains unverified. Configure an allowed Origin header for native LAN WebSocket clients through the injected WebSocket implementation.

See [supported platforms](platforms.md) for the broader verification boundary. Online clients continue to report `localCalling:false`; create a separate local-mode client with the explicit local dependencies.
