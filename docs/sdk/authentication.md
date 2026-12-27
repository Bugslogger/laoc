# API keys and tokens

Your backend uses an application API key to request short-lived tokens for its authenticated users. The web/mobile SDK uses those tokens to connect and control calls.

## Obtain and store your application key

Use your operator-provisioned customer login at the calling service's `/admin/` console. Create an application, explicitly configure allowed user pairs, and generate an API key. The full key is displayed once; copy it into your backend secret store and dismiss it. Owner/admin roles can manage applications and keys; viewers can inspect metadata. Anonymous registration is disabled. Operator provisioning remains available separately.

Keep the complete key in your backend secret store. Do not put it in browser environment variables, mobile bundles, source control, logs or SDK configuration delivered to a user. The API key identifies your application and tenant; users do not need separate API keys.

## Exchange a host login for a calling session

After your own backend authenticates a user:

1. Derive their external user ID from trusted host authentication.
2. Create or retrieve a bound device UUID and retain it across token refreshes.
3. Choose the scopes that user is permitted to use.
4. Call `POST /api/v1/tokens` from your backend with `Authorization: Bearer <application-api-key>`.
5. Return only the short-lived calling session to your frontend.

```json
{
  "userId": "user-42",
  "deviceId": "11111111-1111-4111-8111-111111111111",
  "platform": "web",
  "scopes": ["calls:read", "calls:write", "devices:write", "signaling:write", "ice:read"],
  "ttlSeconds": 300
}
```

The response is `{data:{accessToken,tokenType:"Bearer",expiresAt}}`. Valid platforms are `web`, `android`, `ios` and `other`. Token lifetime accepts 30–900 seconds and defaults to 300.

Your frontend must not be allowed to choose another user's identity or grant itself scopes. The calling service obtains tenant/application identity from the application credential, not from this request body.

## Scopes and call permission

| Scope | Access |
|---|---|
| `calls:read` | Snapshots, history and resume |
| `calls:write` | Call creation, lifecycle actions and connectivity state |
| `devices:write` | Device registration and permitted revocation |
| `signaling:write` | Socket authentication and SDP/ICE signaling |
| `ice:read` | Short-lived ICE/TURN configuration |

A token does not authorize arbitrary peers. Configure the service's server-side allowed-pair/contact/block policy for the users who may call each other. Empty policy denies calling. Do not work around a 403 by bypassing authorization.

Console-created applications have their own default-deny policy. Existing applications without an application policy retain the earlier tenant policy until an application policy is explicitly saved. This preserves existing integrations while keeping new applications isolated.

## Refresh and logout

The SDK requests refreshed tokens through `getAccessToken`. Keep the tenant, application, user and device identity unchanged across refreshes. Your host backend must refuse refresh requests after its login session ends.

`client.dispose()` releases local resources and attempts to finish owned calls. `client.logout()` also revokes the current device. A later login needs a fresh device UUID; the current implementation does not reactivate revoked device IDs.

## Rotate and revoke

Generate another application key in the customer console, update your backend's secret store, verify exchange with it, then revoke the old key. Overlap permits the backend to switch credentials. The console generates 30-day keys; its API accepts 1–90 days, with at most ten active keys per application.

Revoking an API key blocks subsequent host requests with it. It does not automatically invalidate calling tokens that have already been issued. For immediate device logout, stop host refresh issuance and use device revocation.

See the [integration guide](../integration.md#4-host-backend-exchange-authenticated-identity-for-a-token) for a backend route example and the [REST reference](../integration.md#6-rest-endpoint-reference) for request contracts.
