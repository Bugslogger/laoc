# @bugslogger/laoc

Calling SDK for applications using a self-hosted calling API, Socket.IO signaling and WebRTC. The package contains platform-specific entry points; it does not host the API, database or TURN service.

This source package is prepared for npm publication but has not been published by this project. Install the generated local tarball until an owner publishes it. The SDK is MIT licensed; see [LICENSE](LICENSE). Copyright (c) 2026 laoc contributors. Third-party dependencies retain their own licenses. This SDK license does not apply to the separate calling API/server application.

```sh
npm install ./bugslogger-laoc-0.1.0.tgz
```

After publication by an authorized owner, the intended registry installation is `npm install @bugslogger/laoc`. Registry availability and ownership must be checked at publication time.

The original unscoped `laoc` name was rejected by npm's naming policy. The distribution is now `@bugslogger/laoc`; the repository folder remains `packages/laoc`. From the repository root, preview with `npm publish --workspace "@bugslogger/laoc" --access public --dry-run`, then use the same command without `--dry-run` only when ready to publish and complete npm authentication.

## Entry points

| Import | Purpose |
|---|---|
| `@bugslogger/laoc` or `@bugslogger/laoc/web` | Browser calling client and media adapter |
| `@bugslogger/laoc/react-native` | React Native calling/media/system-UI adapters |
| `@bugslogger/laoc/server` | Backend token/API client, webhook verification and migration toolkit |
| `@bugslogger/laoc/core` | Headless client, local calling and shared lifecycle helpers |
| `@bugslogger/laoc/protocol` | Shared states, events and runtime schemas |
| `@bugslogger/laoc/ui/react` | Optional React controls/hooks |
| `@bugslogger/laoc/ui/react-native` | Optional React Native controls/hooks |
| `@bugslogger/laoc/lan-signaling` | Node-only standalone LAN relay |

Only import backend modules from a trusted backend. API keys and operator/TURN/signing credentials do not belong in browser/native apps. The root export selects the native adapter when the resolver supports the `react-native` condition; explicit platform subpaths avoid ambiguity.

## Browser

Use a bundler supporting CommonJS dependencies and a secure browser context:

```js
import {createCallingClient} from '@bugslogger/laoc';

const client = createCallingClient({
  apiUrl: 'https://your-calling-api.example',
  signalingUrl: 'https://your-calling-api.example',
  getAccessToken: async () => {
    // Your backend authenticates the current user/device and protects its API key.
    const response = await fetch('/api/calling/session', {
      method: 'POST', credentials: 'same-origin', cache: 'no-store'
      // Include your host's CSRF protection as required.
    });
    if (!response.ok) throw new Error('Calling session unavailable');
    return (await response.json()).data;
  }
});

await client.connect();
// Invoke from an explicit user gesture after the host checks capabilities:
// const call = await client.startCall({peerIds: ['peer-id'], kind: 'audio'});
// await call.end();
// await client.dispose();
```

The host supplies its UI and local/remote media elements, handles browser playback restrictions and authorizes contacts on the server. The SDK does not implement host login. TURN must be configured for normal online operation; direct-only mode is an explicit lab option.

## React Native

```js
import {createCallingClient, createCallKeepAdapter} from '@bugslogger/laoc/react-native';
```

Install and configure the declared native peer dependencies in the host app. Optional peers are not installed just for browser/backend users. The native SDK requires compatible React Native/WebRTC/random-values integration; CallKeep and audio-route integration require host setup. React is required when using the optional UI subpaths. Declared version ranges are dependency constraints, not physical-device support certification.

## Backend

```js
const {createCallingServerClient} = require('@bugslogger/laoc/server');
const calling = createCallingServerClient({
  apiUrl: process.env.CALLING_API_URL,
  apiKey: process.env.CALLING_API_KEY
});
// After authenticating the host user and binding their device, call issueToken().
```

`@bugslogger/laoc/server` also exports signed-webhook verification, durable provider migration helpers and a Node SQLite reference migration store. SQLite is loaded only when that store is constructed. These exports are not browser/native modules. The migration toolkit does not integrate or remove an existing application's provider on its own.

## Current boundaries

Online 1:1 and separate local/LAN paths are implemented with local automated evidence. Group calling remains unavailable. Physical Android/iOS, background/push, separate-network and production acceptance remain separate verification tasks. No reviewed E2EE, production SLA or universal platform compatibility is claimed.

## Repository maintenance

`packages/laoc` is the distribution package. Source remains in the existing protocol/SDK/UI/LAN workspace folders. `npm run sdk:build:laoc` copies only the explicitly selected JavaScript source and rewrites internal workspace imports to relative package-local imports. It adds no dependency on unpublished workspace names. Generated `dist/` is ignored by Git.

Run `npm run sdk:pack:laoc` from the repository root to produce `.verification/laoc-package/bugslogger-laoc-0.1.0.tgz`. `npm run test:laoc:package` installs it into a clean unrelated host, checks exports/browser bundling and exercises the real token/socket/invite/reject/history path using dedicated test PostgreSQL/Redis. Packing/testing does not publish anything. Native imports are checked without claiming a native build/runtime result.
