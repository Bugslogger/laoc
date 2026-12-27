# React Native integration

The React Native package provides a native WebRTC adapter for the same headless client and call contract as the web SDK. It is not a verified supported mobile release yet; current Android/iOS binary and physical-device compatibility must be established for your application.

See [supported platforms](platforms.md) before choosing this integration. A JavaScript bundle or an installed npm peer dependency does not establish native interoperability.

## Client contract

```js
import {createCallingClient} from '@calling-internal/sdk-react-native';

export function createMobileCalling({apiUrl,requestAuthenticatedSession}) {
  return createCallingClient({
    apiUrl,
    signalingUrl: apiUrl,
    getAccessToken: requestAuthenticatedSession,
    iceTransportPolicy: 'all'
  });
}
```

Your host-supplied `requestAuthenticatedSession` must authenticate the mobile user through your backend and return a scoped token for a stable device UUID. The application API key remains on the backend. Use the corresponding `android` or `ios` platform when the backend requests the token.

## Native setup responsibilities

Configure `react-native-webrtc`, secure UUID/random support, camera/microphone permissions and native project linking. The current demo selects React Native `0.89.0` and WebRTC `155.0.2`; these are integration candidates rather than a certified device/OS support list.

Native streams exposed by `getTracks()` can be rendered with `RTCView` using the stream's `toURL()` handle. They are not browser DOM video elements. Follow the same explicit accept/start, selected-device ownership and listener-cleanup rules as the web client.

## Optional native lifecycle

CallKeep lifecycle helpers are optional. They do not independently provide APNs/FCM delivery, PushKit receipt, background execution or audio-session policy. Locked/background/terminated behavior and Bluetooth routing must be validated on real target devices.

The default adapter does not provide native screen sharing or a guaranteed native incoming-call capability. Native output routing needs an injected platform bridge. Check runtime capabilities and present only the actions your configured adapter supports.

Do not use the web microphone-gain option as a native gain API. Request and verify platform-specific behavior explicitly rather than inferring it from web support.
