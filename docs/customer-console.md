# Customer developer console

The console is served by the standalone calling API at `/admin/`. It is independent of the messaging application and of the static customer documentation site.

## Operator setup

1. Install locked dependencies and run `npm run migrate`. Migration `004_integration.sql` adds application policy/name metadata, customer accounts/sessions, encrypted webhook configuration and durable deliveries. Startup/readiness require this migration. Apply migrations before restarting the API.
2. Run `npm run setup:local` for local secret-file defaults. It creates a separate 32-byte binary webhook encryption key and preserves existing non-empty environment configuration. Ensure `WEBHOOK_ENCRYPTION_KEY_PATH` points to that file. Configure `ADMIN_ALLOWED_ORIGINS` with the exact console origins, for example `http://127.0.0.1:5100` locally. Application frontend origins do not authorize console mutations. Production console access requires explicit HTTPS admin origins; it is denied when that list is absent. HTTPS/WSS and trusted proxy configuration remain required.
3. Create a private password file inside ignored `.local-secrets/` using your own password of 16–128 characters. Do not use a command-line password argument. Run:

```sh
node server/script/create-customer-admin.js --email customer@example.com --password-file .local-secrets/customer-password.txt
```

This creates a new tenant and owner login. To add another account to an existing tenant, supply `--tenant <tenant-uuid>` and optionally `--role admin` or `--role viewer`. The operator controls enrollment; there is no public signup. The command prints account/tenant identifiers but no password/key. Delete or secure your password enrollment file according to your operator policy.

## Customer workflow

Log in with the provisioned email/password, create an application, generate a backend key, copy it once into your own secret store and dismiss it. The console never saves API keys in local/session storage. Key lists expose IDs, expiry and revocation metadata, not the key or digest. New applications deny calling until explicit allowed user pairs are saved. Existing applications without an application policy retain their earlier tenant policy; the console displays that effective policy, and saving writes an application-specific policy.

Use the backend key to issue scoped calling tokens after your application authenticates each user. Customer cookies do not authorize SDK calling sessions. Generate an overlapping replacement key, switch your backend and revoke the old key. Key revocation blocks future exchanges; already issued user sessions need separate device/session revocation.

Owner/admin accounts may create applications, manage policy and issue/revoke keys. Viewers have read-only access. Tenant identity comes from the authenticated customer session, not request bodies. Customer login uses password hashing, rate limits, random hashed sessions, HttpOnly SameSite=Strict cookies and CSRF tokens on writes; cookies also use Secure in production. A new login replaces the account's previous session. Operator enrollment/password recovery and production account governance remain operator responsibilities.

## API and operational boundary

`/api/v1/admin/login`, `/session`, `/logout`, `/applications`, application `/policy` and `/keys` routes are documented in OpenAPI. Browser mutations require an allowed Origin and `X-CSRF-Token`; CLI clients should use operator/application credentials for their intended endpoints rather than impersonating the console.

The panel has local browser/integration acceptance. Public deployment, backup/restore, independent security review, enterprise identity/SSO, MFA, email verification and account-recovery automation are not claimed by this basic customer onboarding implementation. See the C7 readiness gate for production acceptance.
