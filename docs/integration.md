# Calling SDK and API integration guide

Integrate online one-to-one calling into your application using your existing backend, user authentication and interface. Read [what the SDK does](sdk/overview.md), [supported platforms](sdk/platforms.md) and [the architecture](sdk/architecture.md) before choosing an adapter.

## 1. Integration model

Your backend keeps the application API key and requests short-lived calling tokens for authenticated users. The SDK uses those tokens for REST and Socket.IO access, then connects media through WebRTC.

```mermaid
sequenceDiagram
    participant User as Your signed-in user
    participant SDK as Client SDK
    participant Host as Your application backend
    participant API as Calling service
    User->>SDK: Open calling interface
    SDK->>Host: Request a calling session using host login
    Host->>API: Exchange identity with application API key
    API-->>Host: Scoped user and device token
    Host-->>SDK: Short-lived token (never the API key)
    SDK->>API: Connect REST and Socket.IO signaling
    User->>SDK: Start or accept a call
    Note over SDK,API: Media uses WebRTC directly or via TURN
```

Your application owns login, contact/block rules and user/device binding. The calling service enforces its server-side authorization policy and derives tenant/application identity from credentials.

## 2. Before you start

1. Use your customer login at `/admin/` to create an application, configure explicit allowed user pairs and generate a backend API key. Copy the key once into backend secret storage. Operator provisioning is also available.
2. Use a configured HTTPS/WSS calling deployment, an allowed application origin and reachable authenticated TURN for remote clients.
3. Implement an authenticated host session endpoint that returns scoped calling tokens for a stable device UUID.
4. Choose the web or native adapter using the [platform compatibility guide](sdk/platforms.md).
5. Enable only features reported by the configured client and handle permission, connection and playback failures in your UI.

The private package release is `0.1.0` under `@calling-internal`. Install the matching [SDK tarballs](sdk/packaging.md); no public registry publication is implied. Current server-side Node packages declare `>=22.13 <25`.

## 3. Credentials and package selection

| Item | Where it belongs | Purpose |
|---|---|---|
| Application API key | Your backend secret store | Identify your tenant/application when issuing user tokens |
| Calling access token | Your authenticated user's SDK session | Scoped call, device, history and signaling access |
| Web SDK | Browser | WebRTC media, call events and browser controls |
| React Native SDK | Native application | Native WebRTC adapter with a separate compatibility/feature boundary |
| Server SDK | Node.js backend | Token exchange and device revocation helpers |
| REST/Socket.IO | Custom integration | Protocol access when no suitable SDK is provided |

End users do not need application API keys. Never embed one in a browser or mobile bundle. See [API key setup](sdk/authentication.md) for scopes, refresh, rotation and logout.


## 4. Host backend: exchange authenticated identity for a token

Use the API origin, without an `/api/v1` suffix, when constructing SDK clients. Production must use HTTPS/WSS. Example domains below are placeholders, not deployed services.

Configure these values only on the customer backend:

```text
CALLING_API_URL=https://calling.example.com
CALLING_API_KEY=<application-key-from-the-panel-or-operator>
```

This Express integration adapter uses the existing server SDK. The three injected host functions are deliberately application-specific: implement real login, CSRF validation and stable user/session device binding before mounting the route.

```js
const {createCallingServerClient} = require('@calling-internal/sdk-server');

function mountCallingSession(app, {
  requireHostLogin,
  requireCsrf,
  getDeviceIdForAuthenticatedSession
}) {
  const calling = createCallingServerClient({
    apiUrl: process.env.CALLING_API_URL,
    apiKey: process.env.CALLING_API_KEY
  });

  app.post('/api/calling/session', requireHostLogin, requireCsrf,
    async (req, res, next) => {
      res.set('cache-control', 'no-store');
      try {
        // requireHostLogin supplies req.user from trusted host authentication.
        const userId = String(req.user.id);
        // Persist one UUID per authenticated user/device session across refreshes.
        const deviceId = await getDeviceIdForAuthenticatedSession(req);
        const session = await calling.issueToken({
          userId,
          deviceId,
          platform: 'web',
          scopes: [
            'calls:read', 'calls:write', 'devices:write',
            'signaling:write', 'ice:read'
          ],
          ttlSeconds: 300
        });
        res.json({data: session});
      } catch (error) {
        next(error); // Host error middleware must sanitize responses and logs.
      }
    });
}
```

The host must never accept a browser-supplied `userId` as authenticated identity or let a browser choose arbitrary scopes. Generate/bind the device UUID through host policy and reuse it when refreshing. If a revoked device logs in again, provision a new UUID: the current implementation does not reactivate revoked device IDs. Other clients may use `android`, `ios` or `other` instead of `web`, after their own authenticated device checks.

The host endpoint `/api/calling/session` is an example to implement in the customer's backend. It is not an existing route on the calling API. 

### Token exchange over REST

Server-to-server request:

```http
POST /api/v1/tokens
Authorization: Bearer <application-api-key>
Content-Type: application/json
```

```json
{
  "userId": "user-42",
  "deviceId": "11111111-1111-4111-8111-111111111111",
  "platform": "web",
  "scopes": ["calls:read", "calls:write", "devices:write", "signaling:write", "ice:read"],
  "ttlSeconds": 300
}
```

Success is HTTP 201 with `{data:{accessToken,tokenType:"Bearer",expiresAt}}`. `ttlSeconds` accepts integers from 30 to 900 and defaults to 300. The token binds user, device, tenant and application; callers cannot supply tenant/application identity in this body. Unknown fields are rejected.

| Calling-token scope | Purpose |
|---|---|
| `calls:read` | Call snapshots, history and resume |
| `calls:write` | Create calls, accept/reject/cancel/end and connectivity state |
| `devices:write` | Device registration and client device revocation |
| `signaling:write` | Socket authentication and peer SDP/ICE signaling |
| `ice:read` | Short-lived TURN configuration |

### Authorize who may call whom

A valid token does not grant permission to call arbitrary peers. The default server policy denies calling unless `tenants.policy.allowedPairs` explicitly permits the pair, for example `{"allowedPairs":[["user-42","user-77"]]}`. Changes to this policy are trusted server/operator operations; there is no client policy-edit endpoint. A host authorization implementation can be injected server-side through runtime configuration. Apply contact, block and permission rules there; do not disable authorization to make a demo work.

## 5. Web SDK usage

Load the web SDK through the workspace/bundler. This browser module assumes your host page has video elements with IDs `local-video` and `remote-video`, a status element `incoming-status`, and real buttons wired to the exported functions. The host token endpoint must return `{data:{accessToken,...}}` as above.

```js
import {createCallingClient} from '@calling-internal/sdk-web';

const localVideo = document.querySelector('#local-video');
const remoteVideo = document.querySelector('#remote-video');
localVideo.muted = true;
localVideo.autoplay = remoteVideo.autoplay = true;
localVideo.playsInline = remoteVideo.playsInline = true;
let currentCall = null;
let incomingCall = null;

const client = createCallingClient({
  apiUrl: 'https://calling.example.com',
  signalingUrl: 'https://calling.example.com',
  iceTransportPolicy: 'all',
  getAccessToken: async () => {
    const response = await fetch('/api/calling/session', {
      method: 'POST',
      credentials: 'same-origin',
      cache: 'no-store'
      // Add your host's CSRF header/token as required by requireCsrf.
    });
    if (!response.ok) throw new Error('Calling session unavailable');
    return (await response.json()).data;
  }
});

function attachMedia() {
  const streams = currentCall?.getTracks();
  if (localVideo.srcObject !== (streams?.local || null)) {
    localVideo.srcObject = streams?.local || null;
  }
  if (remoteVideo.srcObject !== (streams?.remote || null)) {
    remoteVideo.srcObject = streams?.remote || null;
  }
  // Hosts must offer a user-gesture Play audio button if autoplay is blocked.
  if (streams?.remote) remoteVideo.play().catch(() => {});
}

const unsubscribe = [
  client.on('incomingCall', ({call}) => {
    incomingCall = call;
    document.querySelector('#incoming-status').textContent = 'Incoming call';
    // Present Accept/Reject; do not capture or auto-accept here.
  }),
  client.on('trackAdded', attachMedia),
  client.on('trackRemoved', () => queueMicrotask(attachMedia)),
  client.on('ended', () => {
    incomingCall = null;
    attachMedia();
  })
];

export async function connectCalling() { await client.connect(); }
export async function startVideo(peerId) {
  currentCall = await client.startCall({
    peerIds: [peerId], kind: 'video', mode: 'online'
  });
  attachMedia();
}
export async function acceptIncoming() {
  if (!incomingCall) return;
  currentCall = incomingCall;
  await currentCall.accept();
  incomingCall = null;
  attachMedia();
}
export async function rejectIncoming() {
  if (incomingCall) await incomingCall.reject();
  incomingCall = null;
}
export async function endCurrentCall() {
  if (!currentCall) return;
  if (currentCall.getState().state === 'RINGING') await currentCall.cancel();
  else await currentCall.end();
}
export async function disposeCalling() {
  await client.dispose();
  unsubscribe.forEach(remove => remove());
  localVideo.srcObject = remoteVideo.srcObject = null;
}
```

Wire start/accept/screen-share methods to explicit user actions and display caught errors. Do not expose an API key in this module. Refreshing uses the same token provider automatically; it must return a token for the same tenant/application/user/device. Production hosts must also handle answered-elsewhere state by removing losing-device controls. See [Web SDK integration](sdk/web.md) for playback, device controls and cleanup.

### Common SDK operations

| Object | Operations |
|---|---|
| Client connection | `connect()`, `refreshToken()`, `getCapabilities()`, `on()` / `subscribe()` |
| Client call control | `startCall(input, options)`, `accept(id, options)`, `reject(id)`, `cancel(id)`, `end(id)` |
| Client history/session | `getHistory({cursor,limit})`, `getCalls()`, `logout()`, `dispose()` |
| Call lifecycle | `accept()`, `reject()`, `cancel()`, `end()` / `leave()`, `getState()` |
| Call media | `setMicrophoneEnabled(boolean)`, `setCameraEnabled(boolean)`, `switchCamera(deviceId)`, `setAudioInput(deviceId)`, `setAudioOutput(deviceId, element)` |
| Call screen/network | `startScreenShare()`, `stopScreenShare()`, `restartIce()`, `getStats()`, `getDiagnostics()` |

`getHistory()` returns `{calls,nextCursor}`. Call states are `CREATED`, `RINGING`, `CONNECTING`, `ACTIVE`, `RECONNECTING`, then terminal `ENDED`, `REJECTED`, `CANCELED`, `MISSED` or `FAILED`. First accepted device wins atomically. Mute/camera controls need active local capture; camera and display sharing require a video call and the relevant capability.

SDK events are `incomingCall`, `stateChanged`, `participantChanged`, `trackAdded`, `trackRemoved`, `qualityChanged`, `error`, `ended` and `connectionChanged`. Handlers receive objects including `callId` for call events; `incomingCall` includes the call handle. `stateChanged` contains `state`; `qualityChanged` distinguishes local/remote `origin`; `error` contains `error`. Register listeners before connecting or starting calls and retain the returned unsubscribe functions. Snapshots are immutable; media stream/track handles are platform objects. See [Web SDK integration](sdk/web.md) for media attachment and cleanup.

`startCall` and `accept` support an `AbortSignal` in the options object. Once a call handle is returned, use cancel/end. A late permission grant after cancellation/disposal releases its capture. `dispose()` attempts to end/reject owned calls and always cleans up local resources. `logout()` additionally revokes the current device. `dispose({endCalls:false})` is local cleanup, not logout; server deadlines handle an abandoned call.

### Optional browser microphone processing

Inject `createWebMediaAdapter(globalThis,{audioProcessing:true,microphoneGain:2})` as `mediaAdapter` when constructing the client. Voice processing defaults to enabled; microphone gain defaults to 1× and accepts 1–4. Boost above 1× requires Web Audio and can increase background noise. It affects outgoing capture, not receiver/system volume, and is not a native gain API. The demo configures it before connection and offers an explicit local microphone check without recording/upload. See [Web SDK integration](sdk/web.md) for microphone processing.

## 6. REST endpoint reference

All paths below include `/api/v1` except operational endpoints. JSON successes use `{data:...}`. HTTP errors use `{error:{code,message,requestId,retryable}}`.

| Method/path | Authentication | Behavior |
|---|---|---|
| `GET /api/v1/application` | Application API key | Return authenticated tenant/application/key identifiers |
| `POST /api/v1/tokens` | Application API key | Exchange host-verified user/device identity for a token |
| `POST /api/v1/devices/revoke` | Application API key | Revoke `{userId,deviceId}` in the authenticated tenant |
| `POST /api/v1/devices` | Token: `devices:write` | Update the token-bound device with `{platform}` |
| `DELETE /api/v1/devices/:id` | Token: `devices:write` | Revoke a device belonging to the authenticated user |
| `POST /api/v1/calls` | Token: `calls:write` | Create one-to-one call; UUID `Idempotency-Key` required |
| `GET /api/v1/calls/:id` | Token: `calls:read` | Authorized call snapshot |
| `GET /api/v1/calls?limit=20&cursor=...` | Token: `calls:read` | User-participating history, newest first; limit 1–100 |
| `POST /api/v1/calls/:id/actions` | Token: `calls:write` | Action with UUID `Idempotency-Key` |
| `GET /api/v1/ice-servers` | Token: `ice:read` | ICE servers with ephemeral TURN credentials when configured |
| `POST /api/v1/webhooks/subscriptions` | Application API key | Create a public HTTPS subscription; signing secret returned once |
| `GET /api/v1/webhooks/subscriptions` | Application API key | List own application subscriptions without secrets |
| `DELETE /api/v1/webhooks/subscriptions/:id` | Application API key | Disable an owned subscription |
| `POST /api/v1/webhooks/subscriptions/:id/rotate-secret` | Application API key | Rotate signing secret and reveal replacement once |
| `GET /api/v1/webhooks/deliveries` | Application API key | Last 100 own application delivery statuses |
| `GET /health/live` | No token | Process liveness |
| `GET /health/ready` | No token | Required migration, PostgreSQL and Redis readiness |

Create-call body:

```json
{"peerIds":["user-77"],"kind":"video","mode":"online"}
```

Action body example:

```json
{"action":"accept"}
```

Supported one-to-one actions are accept, reject, cancel, end and leave, subject to membership, selected device, state and deadline checks. `invite` is reserved and returns 501. Use exactly one peer for call creation. Do not submit `tenantId`, `applicationId`, caller identity or an online state override in a client call body.

For a logical mutation retry, retain the same idempotency UUID and body. A different action requires a different UUID. The SDK handles its internal mutation retries; API-only hosts must implement these rules. Do not blindly create a new call after an uncertain network response; reconcile against history/snapshots first. Detailed schemas: [OpenAPI](openapi.yaml).

Idempotency records have a seven-day retention window and may be removed afterward; reconcile old operations rather than relying on indefinite request-key retention. `SERVER_DRAINING` is a retryable service-maintenance response. Production deployments can keep dependency readiness and operational metrics private even when public liveness remains available.

## 7. WebSocket signaling for API-only integrations

The service uses **Socket.IO**, with the underlying WebSocket transport and namespace `/calls`. A raw `new WebSocket(...)` client is not protocol-compatible. The normal Engine.IO HTTP upgrade path is `/socket.io/`; `/calls` is the Socket.IO namespace. Production proxies must forward upgrades and configured origins.

```js
import {io} from 'socket.io-client';

// accessToken comes from your authenticated host backend, never an API key.
const socket = io('https://calling.example.com/calls', {
  transports: ['websocket'],
  autoConnect: false,
  auth: {token: accessToken}
});
let session = null;
let sequence = 0;
socket.on('session', value => { session = value; sequence = 0; });
socket.on('event', envelope => {
  // Apply current authoritative revisions; handle SDP/ICE in your media adapter.
});
socket.connect();

export function sendCommand(callId, type, payload, requestId = crypto.randomUUID()) {
  if (!socket.connected || !session) throw new Error('Signaling unavailable');
  const command = {
    v: 1,
    eventId: crypto.randomUUID(),
    requestId,
    callId,
    deviceId: session.deviceId,
    epoch: session.epoch,
    seq: sequence++,
    type,
    payload
  };
  return new Promise((resolve, reject) => {
    socket.timeout(8000).emit('command', command, (error, ack) => {
      if (error) return reject(error);
      if (!ack?.ok) return reject(new Error(ack?.error?.message || 'Command failed'));
      resolve(ack);
    });
  });
}
```

This is an envelope example, not a complete alternative media SDK. API-only clients still need WebRTC capture, SDP offer/answer, ICE buffering/restarts, peer fingerprint checks, token refresh, resource cleanup and snapshot reconciliation. The SDK already provides those paths for supported clients.

`session` supplies `{epoch,userId,deviceId,expiresAt}`. Sequence numbers must increase within that connection epoch. On reconnect use the new epoch/reset sequence and fetch authoritative history/snapshots rather than replaying old connection envelopes. Use a fresh `eventId` and increasing sequence for a retry while retaining its logical `requestId` and payload. Successful command acknowledgements include `{ok:true,eventId,revision}`; failures include `{ok:false,eventId,error}`.

To refresh without replacing the peer connection, request another host token for the same identity and emit `session:refresh` with `{token:newAccessToken}` and an acknowledgement callback. Handle failure/expiry; this example does not automate refresh. API-only integrations must require `calls:read` as well as `signaling:write` to receive durable call-state delivery.

| Direction | Events |
|---|---|
| Client `command` | `call:accept`, `call:reject`, `call:cancel`, `call:end`, `call:leave`, `call:resume`, `call:state` |
| Targeted peer commands | `rtc:offer`, `rtc:answer`, `rtc:ice`, `rtc:restart`, `call:quality` |
| Server `event` envelopes | Call invite/state/participant/reject/cancel/end updates and targeted peer messages |
| Reserved/unavailable | Group invite is unsupported; `sfu:*` names exist but are not accepted as implemented client commands |

`call:state` client payload is `{state:"ACTIVE"}` or `{state:"RECONNECTING"}`, not an arbitrary call snapshot. SDP/ICE commands target an accepted `targetDeviceId`; the SDK includes a UUID `negotiationId` on offer/answer/ICE. Never broadcast SDP/ICE or log raw candidate addresses. Only the initiator offers, and candidate buffering is required until the relevant remote description exists. See [AsyncAPI](asyncapi.yaml).

## 8. History and data

PostgreSQL stores call metadata, participants and revisioned lifecycle events. History is restricted to the authenticated tenant/application and participating user, ordered newest first. It can include active calls as well as completed ones. Redis is temporary state, not durable history.

Metadata includes call kind, state, timestamps and end reason. Voice, camera and screen recordings are not saved by the calling implementation. SDP/ICE candidate addresses are not stored as history. Diagnostic exports expose aggregate measurements without credentials or candidate addresses.

Retention is controlled by the service operator; this release has no history-deletion API. See [architecture](sdk/architecture.md) for the control/media split and storage boundary.

## 9. Native applications

Use the same backend token-exchange pattern with the React Native adapter. Native streams use platform rendering rather than browser DOM elements. Read [React Native integration](sdk/react-native.md) and [supported platforms](sdk/platforms.md) before enabling device-specific actions.

Native screen sharing, push wake, locked/background/terminated behavior and Bluetooth routing are not verified support claims. Optional lifecycle helpers do not supply the missing provider/native setup automatically.

## 10. Troubleshooting

| Symptom/code | Check |
|---|---|
| `UNAUTHORIZED` / HTTP 401 | Correct credential type, expiry, tenant status and session/device revocation; refresh through host authentication |
| `SCOPE_REQUIRED` | Server-authorized token scopes; do not ask the browser to grant itself privileges |
| `FORBIDDEN` on call creation/acceptance | Server-side allowed-pair/contact/block policy |
| `DEVICE_FORBIDDEN` | Stable UUID belongs to a different user or has been revoked |
| `ANSWERED_ELSEWHERE` | Another device owns acceptance; remove losing-device controls without ending its call |
| `CALL_EXISTS` / `BUSY` | Reconcile existing call state before starting another capture/call |
| `TURN_UNAVAILABLE` | Configure TURN; explicit `directOnly:true` is a diagnostic, not an internet/offline fallback |
| `PERMISSION_DENIED` | Browser/OS microphone/camera permission; retry only after explicit user action |
| Video works, speech is silent/noisy | Check microphone signal, local mic test, selected output, playback, tab/system mute and volume |
| Relay candidate but no usable media | Verify selected path and increasing RTP; public reachability and relay firewall ranges still need testing |
| Group unavailable | Group paths remain incomplete; reserved endpoints do not establish support |
| Webhook receiver rejects retries | Verify [exact raw bytes, timestamp, scope, secret overlap and durable replay handling](sdk/webhooks.md) |
| Offline calling | Use the separate [local LAN SDK path](sdk/local.md); online endpoints do not create offline sessions |

For TURN checks, configure `iceTransportPolicy:'relay'` with `directOnly` disabled. Confirm that both clients select relay and continue receiving audio/video. A reachable API, connected socket or generated relay candidate alone does not establish working media. For ordinary use, `'all'` permits direct media with configured TURN fallback.

If microphone input is quiet or noisy, check the selected input and its signal, local microphone behavior, output device, playback permission and system volume. Optional gain raises both speech and background noise. Validate actual speech on the devices and networks you intend to support.

