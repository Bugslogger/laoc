# Install the SDK packages

The private integration release is `0.1.0` under the existing `@calling-internal` namespace. Packages are distributed as a matching set of npm tarballs; they are not published to a public registry. Package manifests expose public entry points and declare runtime/peer dependencies. Distribution remains private and `UNLICENSED`; no public licensing or registry publication is implied.

## Choose packages

| Package | Purpose |
|---|---|
| `@calling-internal/protocol` | Shared schemas, events and state names |
| `@calling-internal/sdk-core` | Headless lifecycle, signaling and adapter contracts |
| `@calling-internal/sdk-web` | Browser media adapter and local browser persistence |
| `@calling-internal/sdk-react-native` | React Native media/native lifecycle adapters |
| `@calling-internal/sdk-server` | Backend token/device/webhook helpers; never bundle into a client |
| `@calling-internal/ui-react` | Optional React controls and subscription hook |
| `@calling-internal/ui-react-native` | Optional React Native controls and subscription hook |

Keep protocol/core/adapter versions aligned. The Node engine declaration is `>=22.13 <25`; browser/native support also requires the APIs and peer dependencies in the [platform guide](platforms.md).

## Install supplied tarballs

In a clean host project, install the matching dependency set in one command. For web integration:

```sh
npm install ./artifacts/calling-internal-protocol-0.1.0.tgz ./artifacts/calling-internal-sdk-core-0.1.0.tgz ./artifacts/calling-internal-sdk-web-0.1.0.tgz
```

Install the backend helper in your backend project:

```sh
npm install ./artifacts/calling-internal-sdk-server-0.1.0.tgz
```

For native integration, install protocol/core/native tarballs together and configure the declared native peers yourself. Optional native peers avoid automatically installing a full mobile toolchain into a web/backend host; calling the native adapter still requires those dependencies. Configure and build the native app before claiming runtime support.

Use only public exports:

```js
const {createCallingServerClient, verifyWebhook} = require('@calling-internal/sdk-server');
const backend = createCallingServerClient({apiUrl, apiKey});
// Authenticate your own user before issuing a token.
const session = await backend.issueToken({userId, deviceId, platform: 'web', scopes});
```

Never deep-import service controllers, database models, private source paths or another application's identity logic. Keep application keys in backend secret storage and deliver only scoped user tokens to the client.

## Optional React interface

The headless SDK does not depend on React. Hosts may install the matching UI tarball and React peer to use controls and an unsubscribe-safe state hook:

```jsx
import {useCallingClient, CallingControls} from '@calling-internal/ui-react';

export function CallingPanel({client}) {
  const {connected, calls} = useCallingClient(client);
  return <section>
    <p>{connected ? 'Connected' : 'Disconnected'}</p>
    {calls.map(({call, state}) => <CallingControls
      key={call.id} call={call} state={state}
      incoming={state.initiatorId !== client.identity.userId}
      onError={error => showError(error.message)}
    />)}
  </section>;
}
```

`@calling-internal/ui-react-native` exports the same hook/component names using native controls. The host owns incoming presentation, track rendering, styling, accessibility context and device permission prompts. These controls do not provide push wake-up or complete native platform acceptance.

## Host integration choices

Use the [integration guide](../integration.md) for an authenticated backend token endpoint, web/native setup and direct REST/Socket.IO clients. An API-only host needs no calling SDK on its backend: it can call the documented HTTPS contract using an established HTTP library. Host identity, user authorization and device binding remain its responsibility.

SDK `0.x` versions are an initial private API. Read the packaged changelog, pin exact versions and validate upgrades in your host before rollout. Native build/device, public-network and production acceptance remain separate from package installation.
