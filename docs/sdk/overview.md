# What is the Calling SDK?

The Calling SDK adds online one-to-one voice and video calling to your application. It connects your authenticated users, manages call signaling and WebRTC media, and exposes call state and media handles so you can build your own interface.

Your application keeps its existing user accounts, backend and contact rules. The calling service is standalone and does not require a messaging platform or a shared user database.

## What you can integrate

- Online one-to-one audio and video calls.
- Incoming invitations, accept/reject, cancel and end controls.
- Microphone mute, camera controls and device selection where the platform supports them.
- Browser screen-video sharing in a video call, where available.
- Connection recovery, token refresh and aggregate network/audio diagnostics.
- Call metadata and history through the API.
- Direct WebRTC media with authenticated TURN relay when configured.

Group calls remain unavailable. [Signed webhooks](webhooks.md) deliver online lifecycle metadata to host backends. [Local LAN calling](local.md) has a separate explicit local-mode SDK path with verified peer identities and local storage; physical WAN-disconnected acceptance remains open. Install the [private SDK tarballs](packaging.md) and check [supported platforms](platforms.md) before choosing a client.

## Choose the right package

| Package | Runs in | Purpose |
|---|---|---|
| `@calling-internal/sdk-web` | Browser | Capture devices, connect WebRTC media and control calls from JavaScript |
| `@calling-internal/sdk-react-native` | React Native application | Native WebRTC adapter using the shared calling client contract; platform verification is still required |
| `@calling-internal/sdk-server` | Your Node.js backend | Exchange your authenticated user's identity for a scoped token and revoke devices |
| `@calling-internal/sdk-core` | Platform adapter | Shared lifecycle, signaling and immutable call state; custom hosts must provide compatible adapters |

The web client does not require React. Its media streams and events can be used with your own browser UI. Applications using another backend language can use the [REST API](../integration.md#6-rest-endpoint-reference) for token exchange and call metadata.

## How authentication works

1. Obtain an application API key from the calling-service administrator.
2. Store it only on your backend.
3. Authenticate your user through your existing login system.
4. Your backend exchanges that identity for a short-lived calling token.
5. Pass the calling token to the SDK through its token-provider function.

End users do not need application API keys. Your backend decides which user identity and scopes may be issued; the calling service enforces its server-side call authorization policy.

## Package availability

The private SDK/UI release is `0.1.0` under `@calling-internal`, distributed as a matching tarball set. See [package installation](packaging.md). Packages are not published to a public registry; distribution and licensing remain private.

Use a configured calling deployment with HTTPS/WSS and reachable TURN for real remote users. The documentation examples use placeholder domains and do not provision that deployment.

## Start integrating

- [Integration guide](../integration.md): backend session endpoint and complete web example.
- [API keys and tokens](authentication.md): credential ownership, scopes, refresh and logout.
- [Supported platforms](platforms.md): available adapters and verified compatibility limits.
- [Architecture](architecture.md): control plane, media paths and data storage.
