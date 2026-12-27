# Changelog

## Unreleased private source additions

- Durable tenant/application provider migration coordinator, immutable user/device mappings, reviewed rollout gates, pinned retries/actions and drain/retirement checks.
- Independent 1:1 REST provider adapter and verified client-created call binding.
- Dry-run, idempotent terminal history archive imports and conflict-safe rollback.
- Node SQLite reference persistence. Rebuild private tarballs to include these exports. No actual messaging integration or parity acceptance is implied.

## 0.1.0

Initial private tarball integration release. Public package exports and explicit runtime/peer dependencies. No production, native runtime or group calling acceptance is implied.
