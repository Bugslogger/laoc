# SDK and service architecture

The platform separates your application's identity, the calling control plane and the media connection. Your backend authenticates users, the calling API authorizes call actions, and the SDK manages media using the platform WebRTC implementation.

## Components

| Component | Responsibility |
|---|---|
| Your application backend | Own user login, bind device identities, protect the application API key and request scoped tokens |
| Server SDK or HTTPS client | Make server-to-server token and device-revocation requests |
| Calling REST API | Validate credentials and scopes, authorize participants, persist lifecycle changes and provide history/ICE configuration |
| Customer console | Authenticated tenant-scoped application policy and backend API-key management |
| Webhook worker | Deliver signed lifecycle metadata from durable jobs to the host backend |
| Socket.IO signaling | Deliver authenticated call state and targeted SDP/ICE messages |
| SDK core | Reconcile state, refresh sessions, negotiate calls and clean up resources |
| Web/native adapter | Capture devices, create peer connections and expose platform media handles |
| PostgreSQL | Persist call metadata, participants, events and authentication/session records |
| Redis | Temporary presence, rate limits, replay state and the single-instance signaling lease |
| Coturn | Relay WebRTC media when the selected connection needs TURN |

```mermaid
flowchart TB
    Host[Your application backend] -->|Application API key| API[Calling REST API]
    API -->|Scoped user token| Host
    Host -->|User session| SDK[Web or native SDK]
    SDK <-->|REST and Socket.IO signaling| API
    API --> DB[(PostgreSQL metadata)]
    API --> Redis[(Redis temporary state)]
    API --> Jobs[(Durable webhook jobs)]
    Jobs --> Worker[Webhook worker]
    Worker -->|Signed lifecycle metadata| Host
    SDK <-->|Direct WebRTC media| Peer[Peer SDK]
    SDK <-->|Relayed WebRTC media| TURN[Coturn]
    TURN <-->|Relayed WebRTC media| Peer
```

This diagram shows the online one-to-one path. Group media remains unavailable. [Local LAN calling](local.md) uses a separate local-mode client, private signaling relay, verified peer keys and local history, without this online control plane.

## Authentication and call flow

1. Your application signs in its user using its own authentication.
2. Your backend sends the user ID, bound device UUID, platform and permitted scopes to the token endpoint.
3. The SDK connects to the API and Socket.IO namespace using the returned token.
4. Starting a call creates its metadata through REST; the recipient receives an authenticated invitation.
5. After explicit acceptance and capture permission, the clients exchange SDP/ICE through targeted signaling.
6. WebRTC selects a direct or configured TURN-relayed media path.
7. State changes update call history; ending a call releases capture, peer connections and related resources.

API keys remain on your backend. The SDK receives a user token, not the key. The service derives tenant/application/user/device authorization from authenticated credentials and enforces participant/device ownership on call actions.

## Control plane and media plane

The REST API and Socket.IO carry call metadata and signaling. They do not carry voice, camera frames or screen video. One-to-one media travels through WebRTC directly or through Coturn.

Current signaling deployment supports one active instance for a namespace. Do not assume that adding API replicas provides coordinated signaling fanout. Media reachability also requires correct public/NAT addresses and firewall configuration; a healthy API does not verify a usable media route.

## State, history and recovery

Online call state is authoritative on the server. Clients apply revisioned immutable snapshots and reconcile after reconnecting. Device acceptance is atomic: another device belonging to the same user can receive an answered-elsewhere update and must remove its local call controls.

PostgreSQL history stores identities, call kind/state, timestamps, end reason and lifecycle metadata. Redis is not the durable history store. Voice, camera and screen recordings are not saved by the calling implementation. SDP/ICE candidate addresses are not stored as call history.

Token refresh uses the same user/device identity and can preserve an active peer connection. ICE recovery is bounded; a transient signaling interruption is distinct from media failure. Hosts must display failures and unsupported states rather than implying uninterrupted service.

## Media security boundary

WebRTC uses its standard transport protections. The SDK checks the signaling peer and pins the peer's SHA-256 DTLS fingerprint during the call. This is not an independently reviewed identity guarantee against a compromised signaling service, and no reviewed end-to-end encryption release claim is made.

Use HTTPS/WSS, authorized origins and authenticated TURN. Keep database, Redis, operator and TURN shared secrets out of client applications.
