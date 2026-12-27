# Signed webhook integration

Webhooks deliver online call lifecycle metadata to your application's backend. They do not contain media, SDP, ICE candidates or user access tokens. Local-only call history is never uploaded through this channel automatically.

## Create a subscription

Your backend uses its application API key. Create a public HTTPS endpoint on port 443; private/link-local/loopback/reserved addresses, mixed private/public DNS answers and credentials in URLs are rejected. Redirects are not followed. DNS is revalidated on every attempt and the validated destination is pinned for the connection.

```js
const {createCallingServerClient} = require('@calling-internal/sdk-server');
const calling = createCallingServerClient({apiUrl, apiKey});
const subscription = await calling.createWebhook({
  url: 'https://your-backend.example/calling/webhook',
  events: ['call:invite', 'call:state', 'call:participant', 'call:reject', 'call:cancel', 'call:end']
});
// Save subscription.secret in backend secret storage immediately.
// Listing subscriptions never returns the secret again.
```

The service operator must configure its separate 32-byte binary webhook encryption key. An unconfigured service returns `503 WEBHOOKS_UNCONFIGURED`. Signing secrets are encrypted at rest; application API keys and webhook signing secrets serve different purposes.

## Verify raw bytes before processing

Requests include `Calling-Event-Id`, `Calling-Delivery-Id`, `Calling-Timestamp` and `Calling-Signature`. The signature is `v1=` plus the HMAC-SHA-256 hex digest of `timestamp + '.' + eventId + '.' + rawBody`, keyed by the subscription secret. Timestamp is Unix seconds. Default verification tolerance is five minutes.

```js
const {verifyWebhook} = require('@calling-internal/sdk-server');
const event = await verifyWebhook({
  body: rawRequestBody,
  headers: request.headers,
  secret: webhookSecret,
  applicationId: expectedApplicationId,
  tenantId: expectedTenantId,
  claimEvent: async ({eventId, applicationId, expiresAt}) => {
    // Atomically insert a durable, unique applicationId/eventId inbox row.
    // Persist the authenticated event before acknowledging the request.
    // Return false if that event was already received.
    return inbox.insertIfAbsent({applicationId, eventId, expiresAt, rawRequestBody});
  }
});
```

Do not parse and reserialize JSON before verification. Give the SDK the exact original bytes, with a 64 KiB receiver limit. Signature/timestamp/scope validation happens before the atomic replay callback. A duplicate throws `WEBHOOK_REPLAY`; if your durable inbox already contains it, acknowledge with a successful response so retries can stop. A failed database write must not return success. Process the inbox with your own idempotent worker after durable receipt; claiming an ID and then losing the unpersisted work can lose events.

The body is `{v:1,eventId,type,tenantId,applicationId,occurredAt,call}`. `call` is a revisioned metadata snapshot. Deliveries are at least once and may arrive out of revision order. Deduplicate event IDs and apply newer call revisions; webhooks do not authorize users or replace the calling API's current state.

## Retry, rotation and status

The service stores delivery jobs transactionally with call events. It makes up to eight attempts, using increasing retry delays, and expires undelivered jobs after seven days. Each retry keeps the event ID and body, refreshes its timestamp/signature, and revalidates the destination. After the attempt/age limit, the delivery is marked failed. Keep durable replay IDs for at least seven days; the SDK's `expiresAt` hint defaults to seven days and is separate from the five-minute signature tolerance. Disabled subscriptions stop queued delivery. Operational recovery for failed jobs should use the host's current authorized call state; do not replay old events as new invitations.

```js
const {subscriptions} = await calling.listWebhooks();
const {deliveries} = await calling.listWebhookDeliveries();
const replacement = await calling.rotateWebhookSecret(subscriptionId);
await calling.disableWebhook(subscriptionId);
```

Rotation returns a new secret once. Configure your receiver promptly; temporary failures retry durably. During a brief overlap, pass `secrets:[newSecret, previousSecret]` instead of `secret` to verify requests already in flight. Remove the previous secret after the overlap window. Retain the encryption key used by the service to decrypt stored secrets; changing that file without re-encrypting stored data is not a signing-secret rotation.

The same operations are available through the [REST schema](../openapi.yaml). Subscription and delivery access is scoped to the authenticated application, including other applications in the same tenant. There is a limit of ten active subscriptions per application. Local test receivers cannot be registered as production destinations; use a public trusted HTTPS receiver for deployment validation.
