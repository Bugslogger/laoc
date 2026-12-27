# Current architecture

The standalone control plane uses Node.js, Express, Socket.IO, PostgreSQL through parameterized `pg` queries, and Redis. The SDK uses platform WebRTC for online one-to-one media, directly or through self-hosted Coturn. Express and Socket.IO handle metadata/signaling; they do not forward media frames. Host identity, contact policy and UI remain injected integration boundaries.

PostgreSQL persists scoped sessions, call/participant/event history, durable metadata/push outbox jobs, customer accounts and webhook deliveries. Redis supplies temporary presence/rate/replay state and a renewable lease. A PostgreSQL ownership lock also prevents a second control-plane process from owning the same database; coordinated multi-instance signaling fanout is not implemented. Sequelize was removed and is not the current persistence layer.

Browser and React Native adapters share the headless SDK core. Offline foreground 1:1 calling uses a separate local client, verified peer identities, private LAN signaling, host-only WebRTC and local history; it does not fall back to the online API. Customer administration, signed webhooks, operational tooling and a host-owned provider migration toolkit are separate modules.

The mediasoup room manager and worker/resource helpers are a group-media foundation, not a complete deployed SFU/API/SDK flow. Group calling remains unavailable. Physical native, separate-network/public deployment, group and other acceptance limits are tracked in [implementation status](../IMPLEMENTATION_STATUS.md).

For a folder-by-folder walkthrough, entry points, startup/call diagrams and debugging map, read the [codebase and code-flow guide](codebase-guide.md). The [customer architecture guide](sdk/architecture.md) explains the integration boundary without maintainer internals. See also [C1 setup](c1.md), [C2 scope](c2.md), [deployment](deployment.md) and [operations](operations.md).
