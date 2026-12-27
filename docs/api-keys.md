# Server-to-server application API keys

Each application belongs to a tenant. An API key identifies its application and tenant; callers cannot select either identity in an HTTP request. The key is a high-entropy secret, generated once and stored only as a SHA-256 digest. Use it only on an application backend, never in a browser, mobile app, logs, or source control.

## Current scope

Key-protected endpoints include application identity, scoped token exchange, device revocation and application-owned webhook subscriptions/delivery status. Operator credentials separately protect provisioning. Customer login at `/admin/` supports tenant-scoped application/key management with owner/admin/viewer roles and CSRF-protected sessions. Calling-token scopes, Redis rate limits, REST metadata/actions and Socket.IO remain separate from customer login. See [customer authentication](sdk/authentication.md), [webhooks](sdk/webhooks.md) and [C1 setup](c1.md). The local server binds loopback; production requires trusted TLS termination and C7 readiness.

## Local operator setup

1. Use Node 22+ and a dedicated PostgreSQL database. Set `DATABASE_URL` in the process environment and run `npm ci`, then `npm run migrate`.
2. A trusted operator can provision through `POST /api/v1/applications`, or create a customer login with `npm run admin:create -- --email customer@example.com --password-file .local-secrets/customer-password.txt`. Use a private password file containing 16–128 characters; optionally pass `--tenant` and `--role owner|admin|viewer`. The customer signs in at `/admin/` and creates applications/keys. Include that exact console origin in `ALLOWED_ORIGINS`. For database-only setup, the SQL alternative below remains available; `credential_hash` is a legacy non-secret marker, not an authentication secret.
3. For an additional key or a key after database-only setup, set `CALLING_TENANT_ID`, `CALLING_APPLICATION_ID` and `CALLING_KEY_EXPIRES_AT` (an ISO 8601 UTC timestamp in the future), then run `npm run key:issue`. Transfer the `key` securely to the host backend's secret store. The secret is returned only during issuance; don't write secret-bearing responses or command output to logs. Multiple keys can overlap during rotation.
4. Run `npm start`. From a local host backend, request `GET http://127.0.0.1:5100/api/v1/application` with `Authorization: Bearer <key>`; a valid key returns the tenant and application IDs. Missing, expired, invalid, or revoked credentials return 401. These keys do not authenticate end users.
5. To revoke, set `CALLING_KEY_ID` to the issued ID, together with `DATABASE_URL`, `CALLING_TENANT_ID`, and `CALLING_APPLICATION_ID`, then run `npm run key:revoke`. It only revokes a key belonging to that application and tenant.

For step 2, a trusted database operator can run the following in `psql` against the dedicated calling database, replacing the two UUID placeholders with newly generated UUIDs and keeping them for key issuance:

```sql
BEGIN;
INSERT INTO tenants (id, status) VALUES ('<tenant-uuid>', 'active');
INSERT INTO applications (id, tenant_id, credential_hash)
VALUES ('<application-uuid>', '<tenant-uuid>', 'api-key-only');
COMMIT;
```

For an additional application under an existing tenant, execute only the second `INSERT` with a new application UUID. The marker is not a credential and cannot authenticate a request.

For remote integration, use HTTPS and the protected token exchange; never place this key in an SDK running on a user's device. Restore verification, overlapping signing-key rotation, external adapter packaging and production security review remain later release gates. Existing API-key overlap/revocation remains available for application-credential rotation.

Revoking an application API key prevents future host requests using it; it does not revoke already issued calling tokens. Device/session revocation and stopping host refresh issuance are separate actions. See the [SDK/API integration guide](integration.md) for the customer admin-panel model and complete token flow.
