# Supported platforms

Choose a platform based on verified behavior, the required APIs and the features your application needs. Having an adapter or a successful JavaScript build does not establish full device, OS or network support.

## Platform compatibility

| Platform | SDK/API availability | Verification and limits |
|---|---|---|
| Chrome/Chromium desktop on Windows | Web SDK available | Local browser audio/video, screen-video sharing and same-host TURN have been exercised. A minimum supported browser version and a public-network/device matrix are not established |
| Edge, Firefox and Safari | Browser APIs may be compatible | Not verified by the current test evidence; do not treat them as supported without testing the target version |
| Other desktop operating systems and mobile browsers | Web SDK requires compatible browser APIs | No verified OS/device support matrix; validate your target combination |
| Android React Native applications | Native WebRTC adapter available | Current native build/runtime and physical-device compatibility remain unverified; not a verified supported mobile release |
| iOS React Native applications | Native WebRTC adapter available | Requires macOS/Xcode and native setup; current native build and physical-device compatibility remain unverified |
| Node.js host backend | Server SDK available | Package engine range is `>=22.13 <25`; use it only on the backend |
| Other backend languages | HTTPS REST API | No language-specific SDK is provided; implement the documented HTTP contract and host authentication |
| Other native clients | REST/Socket.IO protocol is documented | No dedicated SDK or verified media adapter is provided |

The React Native demo pins React Native `0.89.0` and `react-native-webrtc` `155.0.2` as integration candidates. These dependency selections do not certify native runtime compatibility or establish supported Android/iOS OS versions.

## Browser requirements

The web adapter needs a secure context, WebRTC peer connections, `getUserMedia`, media streams and a secure UUID source. HTTPS is required outside the browser's allowed loopback development contexts. Camera and microphone capture must follow user action and permission approval.

Features are conditional:

| Feature | Requirement |
|---|---|
| Voice/video | Available microphone/camera, user permission and compatible negotiated codecs |
| Screen-video sharing | Browser display-capture API and an explicit sharing gesture; not supported in an audio-only call |
| Audio output selection | A media element supporting `setSinkId` and the selected output device |
| Voice boost | Web Audio support; default microphone gain is unchanged at 1× |
| TURN relay | Reachable authenticated Coturn and server-provided short-lived ICE credentials |
| Local LAN calling | Explicit local-mode client, verified peer keys, persistent storage and reachable private signaling; physical WAN-disconnected acceptance remains open |
| Background calling | No browser background/lock guarantee is provided |

The default screen-capture adapter requests screen video without system audio. Microphone audio remains a separate call track.

## React Native requirements

Install and configure the native dependencies, microphone/camera permissions and platform media UI before integrating. Optional system-call UI helpers are not a replacement for provider push delivery, native execution policy or audio-session handling.

The default native adapter reports screen sharing and native incoming-call capability as unavailable. Native output routing requires an injected platform bridge. Bluetooth, locked/background/terminated behavior and cross-platform call combinations are not verified support claims.

See [React Native integration](react-native.md) for the client contract and native setup boundary.

## Check capabilities at runtime

```js
const capabilities = client.getCapabilities();
if (!capabilities.video) {
  // Offer an audio call instead of displaying an unsupported video action.
}
if (capabilities.screenShare) {
  // Enable a screen-share action only during an appropriate video call.
}
```

Capability flags describe available adapter APIs. They do not prove hardware quality, permission approval, network reachability or complete platform acceptance. Confirm actual speech/video and selected direct/relay paths on your target devices and networks.
