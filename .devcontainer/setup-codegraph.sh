#!/usr/bin/env bash
# Sets up CodeGraph (code knowledge graph + MCP server) in the devcontainer, so every
# Claude Code agent can explore the codebase with the codegraph_explore MCP tool.
# Idempotent: safe to run on every container start. Never fails the container start.
set -uo pipefail

VERSION="1.6.7"
PKG="@colbymchenry/codegraph@${VERSION}"
REPO_ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"

log() { echo "[codegraph] $*"; }

# 1. CLI: npm when available, Bun otherwise (Bun-only images).
if ! command -v codegraph >/dev/null 2>&1; then
  if command -v npm >/dev/null 2>&1; then
    log "Installing ${PKG} with npm..."
    npm install -g "$PKG" >/dev/null 2>&1 || { log "npm install failed; skipping."; exit 0; }
  elif command -v bun >/dev/null 2>&1; then
    log "Installing ${PKG} with bun..."
    bun add -g "$PKG" >/dev/null 2>&1 || { log "bun install failed; skipping."; exit 0; }
    export PATH="$HOME/.bun/bin:$PATH"
  else
    log "Neither npm nor bun found; skipping."; exit 0
  fi
fi
CG="$(command -v codegraph || true)"
[[ -z "$CG" && -x "$HOME/.bun/bin/codegraph" ]] && CG="$HOME/.bun/bin/codegraph"
[[ -z "$CG" ]] && { log "codegraph not on PATH after install; skipping."; exit 0; }

# 2. Put it on every shell's PATH (MCP clients launch "codegraph" by name).
#    Claude Desktop's SSH sessions run with PATH=/usr/local/bin:/usr/bin:/bin, so
#    ~/.local/bin alone isn't enough: also link into /usr/local/bin when sudo works.
CG="$(readlink -f "$CG")"
mkdir -p "$HOME/.local/bin"
ln -sfn "$CG" "$HOME/.local/bin/codegraph"
if [[ -w /usr/local/bin ]]; then
  ln -sfn "$CG" /usr/local/bin/codegraph
elif sudo -n true >/dev/null 2>&1; then
  sudo ln -sfn "$CG" /usr/local/bin/codegraph
else
  log "Can't write /usr/local/bin; sessions with a minimal PATH won't find codegraph."
fi

# 3. Index: build it the first time, sync it afterwards.
cd "$REPO_ROOT" || exit 0
if [[ -f .codegraph/codegraph.db ]]; then
  "$CG" sync >/dev/null 2>&1 && log "Index synced." || log "Sync failed; run 'codegraph index' manually."
else
  "$CG" init -y >/dev/null 2>&1 && log "Index built." || log "Init failed; run 'codegraph init' manually."
fi

# 4. Git hooks: sync the index in the background after pull/merge, branch switch and rebase.
#    core.hooksPath lives in the shared .git/config, so worktrees get it too.
if [[ -z "$(git config --local core.hooksPath 2>/dev/null)" ]]; then
  git config --local core.hooksPath scripts/git-hooks && log "Git hooks enabled (scripts/git-hooks)."
fi

# 5. MCP server: use the repo's .mcp.json if it registers codegraph; otherwise register it for this user.
if grep -q '"codegraph"' .mcp.json 2>/dev/null; then
  log "MCP server registered by the repo's .mcp.json."
elif command -v claude >/dev/null 2>&1; then
  if ! claude mcp get codegraph >/dev/null 2>&1; then
    claude mcp add -s user codegraph -- "$HOME/.local/bin/codegraph" serve --mcp >/dev/null 2>&1 \
      && log "Registered MCP server with Claude Code (user scope)." \
      || log "Could not register MCP server with Claude Code."
  fi
fi

exit 0
