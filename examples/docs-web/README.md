# Calling documentation website

Standalone React/Vite customer documentation for SDK purpose, supported platforms, architecture and integration. It reads an explicit public-content list and the API schemas. It does not connect to the calling API or require PostgreSQL, Redis, TURN, a customer login or an API key.

## Run locally

From the repository root, install the workspaces if needed, then start the documentation server:

```text
npm install
npm run docs:web
```

Open **http://127.0.0.1:5175**. A clean checkout can use `npm ci` with the committed lockfile. Stop other dev processes before a clean root install on Windows because active native modules can be locked. The docs server uses its own workspace/port and has no calling-service proxy.

## Build and preview

```text
npm run docs:build
npm run docs:preview
```

The static output is `examples/docs-web/dist/`. Upload that directory's contents to a static web server. No Node application server is required for the built site. Routing uses query strings such as `?page=integration#5-web-sdk-usage`, so direct links, reload and browser back work without SPA rewrite rules. Assets use a relative base by default, supporting a folder deployment.

To use an explicit base path, set `DOCS_BASE_PATH` during the build. PowerShell example:

```powershell
$env:DOCS_BASE_PATH = '/docs/'
npm run docs:build
Remove-Item Env:DOCS_BASE_PATH
```

Serve the resulting output at `/docs/`. `DOCS_PORT` changes the default local port; CLI overrides also work, for example `npm run docs:web -- --port 5180`. Preview is for checking the build, not the calling API's production deployment.

## Edit content

- Update `docs/integration.md` and the customer-facing pages under `docs/sdk/`. Source documents are imported at build time; there is no second database of documentation.
- `src/pages.js` defines navigation groups, page IDs and the explicit list of published pages. There is no broad Markdown glob: internal milestones, implementation status, reviews, specifications and site-maintainer instructions are not imported into the public bundle. Keep new pages focused on SDK use and integration.
- `src/style/index.css` controls the dark, responsive layout. No external fonts or analytics are loaded.
- `src/utils/content.js` owns heading anchors, section search and internal links. Relative documentation links become site navigation; known specification renames have aliases. Repository code references are labeled as source references and are not fetched or published as application files.
- Markdown raw HTML is disabled. Mermaid diagrams load on demand and use strict rendering. Code examples have copy buttons; Markdown and the original API schemas can be downloaded.

Platform and feature availability are described where integrators need them, without milestone dashboards or internal review/test reports. It is documentation, not the customer admin panel. Internal project records remain in the repository.

## Verify

```text
npm run lint
npm run docs:build
npm run docs:test
```

Tests cover heading/link/search behavior, code copying, Mermaid rendering, static deep links/reload/back, exact schema downloads, absence of calling API requests, mobile overflow/navigation, unknown-page recovery, platform guidance and exclusion of internal content from published assets. Browser tests preview the existing build on loopback port 5176; build before testing after content/source edits.
