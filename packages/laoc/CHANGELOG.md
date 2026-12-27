# Changelog

## 0.1.0 — prepared local distribution

- Distribution renamed to `@bugslogger/laoc` after npm rejected the unscoped name. Package-local imports and platform APIs remain the same; consumers use the scoped name in imports.

- MIT license for the SDK distribution and its shared implementation workspaces; LICENSE included in package artifacts. The separate API/server application is outside this license change.

- Single npm package name `@bugslogger/laoc`, with web/native/backend/core/protocol/UI/LAN subpaths.
- Reuses the existing workspace source with package-local imports; no unpublished workspace runtime dependencies.
- Optional platform peer dependencies and explicit browser/backend boundaries.
- No registry publication or new platform/production acceptance implied.
