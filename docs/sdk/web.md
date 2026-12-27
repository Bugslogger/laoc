# Web SDK integration

Use `@calling-internal/sdk-web` in a compatible secure browser. The SDK is headless: you provide controls and media elements, while it handles call state, signaling and WebRTC.

Check [supported platforms](platforms.md) and package availability first. Current packages are private repository workspaces, not public registry releases.

For an application replacing an existing calling provider, see [provider migration](migration.md). Online `startCall(input, {idempotencyKey})` accepts a host-reserved UUID and retains it across HTTP retries. Each new intended call needs its own key; reuse a key only to reconcile the identical call request.

## Configure the client

```js
import {createCallingClient} from '@calling-internal/sdk-web';

const client = createCallingClient({
  apiUrl: 'https://calling.example.com',
  signalingUrl: 'https://calling.example.com',
  iceTransportPolicy: 'all',
  getAccessToken: async () => {
    // Your authenticated backend returns a scoped user/device token.
    const response = await fetch('/api/calling/session', {
      method: 'POST', credentials: 'same-origin', cache: 'no-store'
      // Include your host's CSRF token/header when required.
    });
    if (!response.ok) throw new Error('Calling session unavailable');
    return (await response.json()).data;
  }
});
```

The URLs are API origins, without an `/api/v1` suffix. The backend route is an example you implement using your existing authentication; it is not a built-in calling-service login endpoint. Never pass an application API key to this client.

## Build your call interface

Register listeners before calling `connect()`. Show incoming calls without starting capture automatically. Start/accept and screen-sharing actions must be triggered by the user.

- `incomingCall` provides a call handle to accept or reject.
- `stateChanged` supplies authoritative call metadata.
- `trackAdded` / `trackRemoved` let you attach or clear local/remote streams.
- `qualityChanged` provides aggregate media statistics.
- `error` and `connectionChanged` support failure/recovery UI.
- `ended` allows the host to clear controls and refresh history.

Use `call.getTracks()` for `{local,remote}` streams. Keep the local preview muted. Assign `srcObject` only when the stream changes; offer a user-gesture playback action if remote autoplay is blocked. When another device wins acceptance, remove controls for the losing device without ending the selected device's call.

The [complete integration example](../integration.md#5-web-sdk-usage) shows incoming/outgoing control and media attachment.

## Media and device controls

Use `setMicrophoneEnabled`, `setCameraEnabled`, `setAudioInput`, `switchCamera` and supported `setAudioOutput`. Check `getCapabilities()` before presenting optional actions. Device replacement preserves sender ownership; the SDK releases replaced capture resources.

Browser display sharing is screen video only in the default adapter. It replaces the video sender in a video call; stopping sharing restores camera video. No system-audio capture is requested by that adapter.

For an optional microphone boost, inject a browser adapter configured before connection:

```js
import {createWebMediaAdapter} from '@calling-internal/sdk-web';

const mediaAdapter = createWebMediaAdapter(globalThis, {
  audioProcessing: true,
  microphoneGain: 2
});
// Pass mediaAdapter alongside apiUrl, signalingUrl and getAccessToken
// when constructing createCallingClient().
```

Gain defaults to 1× and accepts 1–4. Values above 1× require Web Audio and amplify background noise as well as speech. They affect outgoing microphone audio, not receiver or system volume. Normal voice processing remains enabled by default. Hardware audibility and quality must be checked on your target setup.

## Network and cleanup

`iceTransportPolicy:'all'` permits direct media with configured TURN fallback. `'relay'` forces TURN. `directOnly:true` explicitly disables external ICE servers for a direct diagnostic, but still uses online signaling; it is not offline mode.

For calling without the online API, create a separate [local LAN client](local.md) with verified peer keys, local signaling and local history.

## Operational diagnostics and privacy

Online clients periodically send bounded RTT, jitter, packet-loss and candidate-path (`direct`, `relay`, `unknown`) samples through authenticated call signaling. They contain no SDP, candidate addresses, media or access tokens and are aggregated without user/call labels. These are client-reported diagnostics, not a verified network/capacity or security claim. Configure `telemetry:false` on the client to disable the reports. Local mode does not contact the online service for telemetry.

During an operator drain, creating calls can return retryable `SERVER_DRAINING`; existing terminal actions and session refresh remain available during the grace window. Reconcile state after reconnect and show a clear retry state. Metadata retention/deletion is controlled by the service operator; do not treat history as permanent storage. Detailed metrics and operations are on a private authenticated listener, not a browser SDK endpoint.

The SDK refreshes tokens and reconciles state during recovery. `restartIce()` supports an explicit media reconnect action. Show the actual selected route and errors; connected signaling alone does not prove that audio/video is flowing.

`getHistory()` returns call metadata; `getDiagnostics()` returns aggregate call/media information without credentials or candidate addresses. Use `dispose()` when leaving the host session, or `logout()` when device revocation is intended. Remove event listeners using their unsubscribe functions.
