# Authentication

PocketBase owns the auth lifecycle for the current platform foundation and the Piggybudget workspace.

## Built-in flows

- Login and logout.
- Registration, controlled by `PIGGYBUDGET_REGISTRATION_ENABLED` (`SLOPSTACK_REGISTRATION_ENABLED` remains a deprecated alias).
- Password reset.
- Email verification.
- Persistent auth tokens.
- Auth record access through `pb.authStore`.

## Frontend pattern

```ts
await pb.collection('users').authWithPassword(email, password);
const user = pb.authStore.record;
pb.authStore.clear();
```

Current routes are `/auth/login`, `/auth/register`, and `/settings`. App routes require a valid PocketBase auth record. Logout clears `pb.authStore` and returns to `/auth/login`.

The `/admin/sso` page is superuser-only and configures the custom `oidc2` provider on the `users` auth collection. It supports OIDC discovery or explicit HTTPS authorization/token endpoints; enabled OIDC requires HTTPS issuer and JWKS URLs. Slopstack reads claims from the signed ID token and leaves the user-info endpoint unset so PocketBase validates issuer and signature. PocketBase's OAuth client flow supplies state and PKCE; its native OIDC implementation does not add a nonce. The callback is based on the frontend PocketBase URL (`VITE_API_URL`, or the page origin when unset). The client secret is never loaded into the page; leave its input blank to keep the saved secret. The UI and server prevent deleting the last linked identity. Configure the callback as `{origin}/api/oauth2-redirect`.

## Backend pattern

Protected routes must reject missing `event.Auth` and apply `Authorize` for permission checks. Frontend navigation, sample-data fallback, and conditional rendering are not security controls. Finance records must use the authenticated owner boundary when persistence is wired.

## SSO policy and account access

Set `PIGGYBUDGET_SSO_ONLY=true` to block password sign-in while at least one OAuth provider is enabled. Password sign-in stays available if no provider is configured, to avoid locking out all users. Provider credentials remain in PocketBase settings; this policy does not change them.

`PIGGYBUDGET_REGISTRATION_ENABLED=false` (or the existing `PIGGYBUDGET_REGISTRATION_MODE=disabled`) blocks public password and first-time OAuth registration. Approval and OTP registration still keep new accounts disabled until the current administrator approval or activation flow completes. Set `PIGGYBUDGET_REQUIRE_VERIFIED_EMAIL=true` to reject unverified accounts at sign-in. Disabled users are also rejected on token refresh and each authenticated request, including requests with an older token.

User emails are stored in lowercase and checked case-insensitively to stop duplicate accounts that differ only by letter case. Users cannot change their own admin, disabled, or registration status fields. OAuth identities cannot be attached to another user's account. Linking an identity from Settings requires the current password and a short-lived one-time server intent; the UI keeps at least one linked provider.

An OAuth sign-in can use an identity already linked to that account. PiggyBudget rejects PocketBase's implicit email-match association, so a user must sign in and explicitly link a new identity from Settings. When verified email is required, a new OAuth account is rejected if the provider returns no email. Users without a password can request password recovery from Settings to set one before linking another identity. Password recovery remains available in SSO-only mode so account linking does not lock out OAuth-only users.

## MCP OAuth 2.1 Server

Piggybudget exposes a Streamable HTTP MCP server at `POST /mcp` protected by a built-in OAuth 2.1 authorization server:

- **Discovery**: `/.well-known/oauth-protected-resource`, `/.well-known/oauth-protected-resource/mcp`, and `/.well-known/oauth-authorization-server`.
- **Dynamic Client Registration**: `POST /api/oauth/register` (supports `none` and `client_secret_post`, rejects unsafe/wildcard redirect URIs).
- **Consent Screen**: `/oauth/authorize` lets signed-in users choose permission checkbox rows (`read`, `write`, `delete`) and specific bank accounts before approving.
- **Tokens & Revocation**: `POST /api/oauth/token` (PKCE `S256` authorization code + rotating refresh token), `POST /api/oauth/revoke`, plus `GET /api/oauth/tokens` and `DELETE /api/oauth/tokens/{id}` for Settings management.
- **Enforcement**: Every `/mcp` tool call checks both the token's `can_read` / `can_write` / `can_delete` flags and its `account_ids` allowlist. Unauthenticated requests return `401` with a `WWW-Authenticate` `resource_metadata` header.

Tokens and authorization codes are stored as SHA-256 hashes in locked PocketBase collections (`mcp_oauth_clients`, `mcp_oauth_codes`, `mcp_oauth_tokens`).
