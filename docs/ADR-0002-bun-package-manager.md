# ADR-0002: Bun replaces npm as package manager

Status: Accepted (2026-12-07) · Branch: `chore/bun-migration`

## Context
We work in many git worktrees at once (`.claude/worktrees/`). With npm, every worktree downloaded and installed its own full `node_modules`. We want installs that share one store and finish in seconds.

## Decision
1. **Bun 1.4.5 is the package manager and script runner** (`bun install`, `bun run <script>`, `bunx <bin>`). **Node stays the runtime** for Jest, the Angular CLI, ionic and Capacitor: tools are never run with `--bun`. `package.json` pins `"packageManager": "bun@1.4.5"`.
2. **Lockfile:** `cartayaPos/bun.lock` (text). `package-lock.json` is deleted. Never mix npm and bun installs.
3. **`cartayaPos/bunfig.toml`:** `[install] linker = "isolated"` and `globalStore = true`.
   - Bun reads `bunfig.toml` only from the directory it runs in, so always run bun from `cartayaPos/`.
   - `globalStore` requires the isolated linker. `node_modules/.bun/<pkg>@<ver>` symlinks into `~/.bun/install/cache/links/`.
   - In the spike about 1,018 packages were shared. About 400 were still copied into each worktree, including `@angular/core` and anything patched. The cause is unconfirmed; the likeliest one is peer-dependency resolution per project. A second worktree installed in about 2 s, with about 280 MB of local `node_modules`.
4. **Patches:** keep `patch-package` (root `postinstall`). Patched packages are copied into each worktree, so a patch never modifies the shared store. We are not moving to `bun patch`.
5. **`trustedDependencies`:** none. Bun blocks the postinstalls of `@sentry/cli` and `@parcel/watcher`, and neither is needed: `sentry-cli` uses its platform optional dependency.
6. **Jest** (`jest.config.js`) needs three adjustments for the isolated layout:
   - `transformIgnorePatterns` allows an optional `.bun/<pkg>@<ver>/node_modules/` prefix. Otherwise ESM from `@ionic/core` and `@stencil/core` isn't transformed.
   - `modulePaths: ['<rootDir>/node_modules']`, because packages that resolve into the global store (`~/.bun/install/cache/links/...`) can't otherwise find dependencies such as `tslib`.
   - The `ionicons` `moduleNameMapper` finds the copy next to `@ionic/angular`, which needs ionicons 8 while the top-level copy is 7, instead of a hard-coded npm path.
7. **Capacitor native files:** `cap sync` writes `node_modules/.bun/<pkg>@<ver>+<hash>/...` paths into `android/capacitor.settings.gradle` and `ios/App/CapApp-SPM/Package.swift`. They are committed. Expect them to change whenever dependencies change: re-run `bunx cap sync` after every `bun install` that changes dependencies.
8. **CI (Jenkins):**
   - Install a pinned bun if the agent doesn't have one.
   - Install with `bun install --frozen-lockfile`, keyed on `bun.lock`.
   - Cache bun's package cache rather than copying `node_modules`, because `cp -r` follows symlinks and breaks the isolated layout.
   - Publish Release is unchanged.
9. **Devcontainer:** bun is installed at container creation. The global npm tools (agent-browser, codegraph) stay on npm.

## Consequences
- A new worktree needs `cd cartayaPos && bun install` (fast, from the shared store), then `codegraph init -i`.
- If `linker = "isolated"` ever breaks a tool, the fallback is `linker = "hoisted"`, which keeps the npm-style layout but loses `globalStore`.
- The Gradle build and the Jenkins changes can't be checked in the devcontainer (no Android SDK, no Jenkins). The first CI run is their real test.
