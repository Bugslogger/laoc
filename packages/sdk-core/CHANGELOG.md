# Changelog

## Unreleased private source additions

- Optional UUID `idempotencyKey` in online `startCall(input, options)` for host-reserved migration routes. Validation precedes capture, and HTTP retries retain the key. Rebuild private tarballs after updating source.

## 0.1.0

Initial private tarball integration release. Public package exports and explicit runtime/peer dependencies. No production, native runtime or group calling acceptance is implied.
