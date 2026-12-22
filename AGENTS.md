# Agent Instructions (Cartaya POS)

This repo contains an Ionic + Angular (standalone) app under `cartayaPos/`.
Most day-to-day work (build/lint/test) should be run from `cartayaPos/`.

## Quick Start

- Package manager: Bun 1.4.5 (package manager and script runner only; Node still runs Jest, the Angular CLI, ionic and Capacitor). See `docs/ADR-0002-bun-package-manager.md`. Never mix npm and bun installs.
- Install deps: `cd cartayaPos && bun install --frozen-lockfile`
- Run dev server: `cd cartayaPos && bun run start` (uses `ionic serve --external`)
- Tailscale URL (dev server on port 8100, served from the devcontainer): `https://cartaya-pos-dev.tailbc95f3.ts.net`
  - `http://localhost:8100` is a host-side address and is not reachable from inside the container.
  - To inspect it in a browser, use Orca's built-in browser (see "Browser checks" below).
- Local backend API (Tailscale): `https://cartaya-api-dev.tailbc95f3.ts.net`
  - `cartayaPos/src/environments/environment.ts` (`apiUrl`) points to it for local development.
  - `environment.prod.ts` is unchanged and keeps pointing to production.

## Build / Lint / Test

Run these from `cartayaPos/` unless stated otherwise.

### Build

- Production build: `bun run build` (runs `ng build`; outputs to `cartayaPos/www/`)
- Dev watch build: `bun run watch` (`ng build --watch --configuration development`)

### Lint

- Lint (TS + templates): `bun run lint` (runs `ng lint`)

Notes:
- Lint patterns are configured in `cartayaPos/angular.json` under `architect.lint.options.lintFilePatterns`.

### Unit tests (Jest)

Jest runs on Node + jsdom (jest-preset-angular); no browser is needed.
Config: `cartayaPos/jest.config.js`. Setup: `cartayaPos/src/setup-jest.ts` (zone.js, fake-indexeddb, DOM mocks).

- **WARNING:** use `bun run test`, never `bun test`. `bun test` starts Bun's own test runner, not Jest.
- Run all tests: `bun run test` (runs `jest`)
- Run all tests (CI-style): `bun run test:ci` (runs `jest --ci`)
- `tsconfig.spec.json` targets es2016 on purpose: native async/await isn't zone-aware, so `fakeAsync`/`tick` can't flush it. Don't raise the target.
- `setup-jest.ts` must import `zone.js` and `zone.js/testing` before the TestBed is initialized.
- jsdom has no IndexedDB, `structuredClone` or `fetch`; `setup-jest.ts` provides `fake-indexeddb` and a `structuredClone` polyfill.

#### Run a single spec file

- Single spec file:
  - `bunx jest src/app/core/services/auth.service.spec.ts`
- Match by pattern:
  - `bunx jest language.service`

The repo already includes an example script:
- `bun run test:i18n` (runs `jest language.service`)

#### Run a single test (focused)

Prefer `-t` when you truly need one test:
- `bunx jest -t 'test name'`
- Or temporarily change `describe(...)` → `describe.only(...)` or `it(...)` → `it.only(...)`

Rules of thumb:
- Don’t commit focused specs (`describe.only`/`it.only`). Revert before finalizing.
- Prefer a file path or `-t` over `.only` when possible.

### E2E tests

No e2e runner is configured in this repo (no Cypress/Playwright config detected).

### Browser checks (Orca)

Agents use only Orca's built-in browser (run `orca skills get orca-cli` for the full command reference). Always open the Tailscale URL, never `localhost`:

- Open a tab: `orca tab create --url https://cartaya-pos-dev.tailbc95f3.ts.net --json` (note the `browserPageId`)
- Inspect: `orca snapshot --page <id> --interactive`, `orca console --page <id>`, `orca network --page <id>`
- Act: `orca click --page <id> --element <ref>`, `orca fill --page <id> --element <ref> --value <text>`
- Capture: `orca screenshot --page <id>`
- Close your tab when done (`orca tab close`).
- Call each `orca browser ...` / `orca tab|snapshot|click|fill|eval|screenshot|network|console ...` as its own command: no `$ORCA_CLI_COMMAND` expansion, no `&&`, `;` or pipes, no `VAR=...;` prefix. `.claude/settings.json` allows exactly these forms without approval; chained or expanded commands won't match and will prompt.

Cross-part dev connections (POS, webapp, API) use only full Tailscale MagicDNS URLs: api `https://cartaya-api-dev.tailbc95f3.ts.net`, pos `https://cartaya-pos-dev.tailbc95f3.ts.net`, webapp `https://cartaya-webapp-dev.tailbc95f3.ts.net`.

## Project Layout

- App source: `cartayaPos/src/`
- Angular app code: `cartayaPos/src/app/`
- Native shells:
  - Android: `cartayaPos/android/`
  - iOS: `cartayaPos/ios/`

## Code Style (TypeScript / Angular)

Follow the existing code and the enforced ESLint/TS settings.

### Formatting

- Indentation: 2 spaces (see `cartayaPos/.editorconfig`).
- Strings: prefer single quotes in TS (see `cartayaPos/.editorconfig`).
- Trailing whitespace: trimmed, final newline required.

This repo does not define Prettier; rely on ESLint + existing formatting.

### TypeScript strictness

TypeScript is strict (see `cartayaPos/tsconfig.json`):
- `strict: true`
- `noImplicitReturns: true`
- `noFallthroughCasesInSwitch: true`
- `noPropertyAccessFromIndexSignature: true`
- `noImplicitOverride: true`

Guidelines:
- Avoid `any`; it is allowed but warned (`@typescript-eslint/no-explicit-any: warn`).
- Prefer `unknown` for untyped external data and narrow it.
- Keep public APIs well-typed (services, models, component inputs/outputs).

### Imports

Observed conventions in `cartayaPos/src/app/`:
- Group imports roughly as:
  1) Angular/framework (`@angular/*`, `@ionic/*`)
  2) Third-party (`rxjs`, `@ngx-translate/*`, other libs)
  3) App-local relative imports (`./...`, `../...`)
- Prefer `import type { ... }` for type-only imports when useful (see `cartayaPos/capacitor.config.ts`).
- Prefer direct named imports rather than namespace imports.

RxJS specifics:
- Favor pipeable operators (`pipe(catchError(...), map(...))`).
- Imports can be from `rxjs` or `rxjs/operators`; match the local file’s style.

### Angular patterns

- Standalone routing/components are used (see `cartayaPos/src/app/app.routes.ts`).
- Prefer DI via `inject(...)` over constructor injection.
  - ESLint encourages it: `@angular-eslint/prefer-inject: warn`.
- Use Angular Signals where already established for state:
  - `signal`, `computed`, and `WritableSignal` are used in services.

Selectors enforced by ESLint (`cartayaPos/.eslintrc.json`):
- Components: selector `app-*` (kebab-case) and class suffix `Page` or `Component`.
- Directives: selector `[appFoo]` (camelCase) and prefix `app`.

### Naming

- Files: kebab-case (Angular/Ionic default): `auth.service.ts`, `order-queue.page.ts`.
- Classes: `PascalCase`.
- Services: `XxxService`.
- Components/pages: `XxxComponent` / `XxxPage`.
- Interceptors:
  - Use functional interceptors (`HttpInterceptorFn`) and name as `xxxInterceptor`.

### Error handling & logging

Follow existing approach:
- Prefer explicit error branches with meaningful messages (`throw new Error('...')`).
- For RxJS/HTTP flows:
  - Use `catchError` to translate errors, restore UI state (e.g., loading signals), and rethrow with `throwError(() => error)` when appropriate.
- For async storage or platform operations:
  - Wrap with `try/catch` and log errors (see token load in `AuthService`).

Logging:
- `console.warn` / `console.error` are used, especially in non-production logic.
- Avoid noisy logs in production paths; if you add logs, gate them behind `!environment.production`.

### State management

- Prefer keeping state in dedicated services (signals) rather than in many components.
- Keep signals `readonly` where possible and mutate via service methods.

### Testing style (Jest)

- Tests are written with Jest + TestBed.
- Use `createSpyObj<T>()` from `cartayaPos/src/testing/spy-obj.ts` for service mocks (type: `SpyObj<T>` = `jest.Mocked<T>`; see `*.spec.ts`).
- After HTTP tests, verify with `httpMock.verify()`.
- Use `TestBed.runInInjectionContext(...)` for testing functional guards/interceptors.

## Mobile (Capacitor)

Capacitor config lives in `cartayaPos/capacitor.config.ts`.
Native projects are in `cartayaPos/android/` and `cartayaPos/ios/`.

Common tasks (if you need them):
- Sync web build to native: `bunx cap sync`
- Open native IDEs: `bunx cap open ios` / `bunx cap open android`
- Re-run `bunx cap sync` after every dependency change: the native files (`android/capacitor.settings.gradle`, `ios/App/CapApp-SPM/Package.swift`) reference `node_modules/.bun/...` paths.

## Worktrees

- Run bun from `cartayaPos/`: `bunfig.toml` is only read from the working directory.
- In a new worktree run `cd cartayaPos && bun install` (fast, from the shared global store), then `codegraph init -y`.

## CodeGraph

- Index lives in `.codegraph/` (git-ignored); the MCP server `codegraph` is registered for Claude by `.devcontainer/setup-codegraph.sh`.
- Init: `codegraph init -y`. Full re-index: `codegraph index`. Incremental update: `codegraph sync`. Check: `codegraph status`.
- Git hooks in `scripts/git-hooks/` (`core.hooksPath`, set by the setup script; otherwise run `git config core.hooksPath scripts/git-hooks`) run `codegraph sync` in the background after pull/merge, branch switch and rebase. They never block or fail git.

## API contract

- `cartayaPos/contract/openapi.json` is cartaya-api's OpenAPI spec pinned at the sha in `contract/contract.lock.json`; `contract/pos-endpoints.json` lists the endpoints pos calls.
- After an api contract change run `cd cartayaPos && bun run contract:update -- <api-sha-or-main>` (needs `gh` or `GITHUB_TOKEN`), commit the result, then fix `pos-endpoints.json`/the app if `contract:check` fails.
- `bun run contract:check` (offline; Jenkins stage "Contract Check") fails if the spec doesn't match the lock, pos calls an endpoint missing from the spec, or the code calls an undeclared path. `knownGaps` lists calls the api doesn't have yet.

## Agent Notes

- No Cursor rules found (`.cursorrules` or `.cursor/rules/`).
- No Copilot instructions found (`.github/copilot-instructions.md`).

If you add such rules later, update this file to reflect them.
