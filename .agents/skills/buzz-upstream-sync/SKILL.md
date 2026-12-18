---
name: buzz-upstream-sync
description: >-
  Audit upstream Block Buzz Desktop releases (block/buzz-app) against this Buzz
  plugin and implement relevant API upgrades, bug fixes, and UI alignments. Use
  whenever the user says Buzz was updated to a new version, asks "anything
  between 1.0.X-1.0.Y?", asks to check the Buzz changelog or release notes for
  new plugin features, or wants to sync structural Buzz types, PluginUi
  controls, Conversation/Relay/Pages/Shortcuts/Navigation hooks, or manifest
  capabilities with a newer Buzz Desktop release.
---

# Buzz Upstream Sync

Systematically inspect upstream `block/buzz-app` changes between this plugin's
current target Buzz version and a newer Buzz Desktop release, filter for
capabilities external zero-permission plugins can actually use, immediately
adopt beneficial and version-keeping updates, verify, reload, and commit the plugin changes, and
report the full 3-bucket summary.

For the exact upstream contract file map, `gh api` commands, and known
bundled-only traps, read
[references/buzz-contract-surfaces.md](./references/buzz-contract-surfaces.md).

---

## Workflow

### 1. Establish the True Baseline and Target Version

Never rely on memory or stale notes for what the plugin already supports.

1. Inspect recent history (`git log -n 5 --oneline`) alongside
   `src/buzz-types.ts`, `README.md`, and `manifest.json` to confirm the last
   Buzz Desktop release already synced and minimum supported baseline (`>= 1.0.14`).
2. Resolve the target stable tag on `block/buzz-app`:
   ```sh
   gh release list --repo block/buzz-app --limit 30 | grep -v "Pre-release" | head -n 10
   ```
   Buzz's GitHub release bodies contain build metadata rather than curated
   changelogs; treat the git commit log and file diffs between `<from-tag>` and
   `<to-tag>` as the authoritative changelog.

### 2. Inspect Upstream Changes Across Both Commits and Contract Files

1. Fetch the commit list between `<from-tag>...<to-tag>` using GitHub's compare
   API to spot feature additions, relay/message semantics changes, bug fixes,
   and deprecations.
2. **Do not rely solely on compare's `files` array for large jumps** — GitHub
   caps it at 300 files. Always inspect the diff of `docs/plugin-authoring-guide.md`
   and check the canonical contract files directly at `?ref=<to-tag>` (see
   [references/buzz-contract-surfaces.md](./references/buzz-contract-surfaces.md)):
   - `src/plugins/api.ts` and `src/plugins/author.ts`
   - `src/features/conversation/contracts.ts` and `src/features/conversation/service.tsx`
   - `src/features/relay/service.ts`, `messages.ts`, `threads.ts`, and `relayed-from.ts`
   - `src/features/pages/service.ts`
   - `src/features/shortcuts/service.ts` and `bindings.ts`
   - `src/features/navigation/controller.ts` and `targets.ts`
   - `src/features/plugin-ui/contract.ts`
   - `src/features/host/service.ts`

### 3. Filter External-Safe APIs from Bundled-Only and CLI Traps

Before adopting any new capability, verify three boundaries:

1. **External vs. bundled plugin access:** Several methods on `Host`,
   `Conversation`, and `PluginManifest` are restricted to bundled plugins at
   runtime. Always verify in Buzz's TypeScript services (`this.bundled(...)`)
   and Rust backend (`src-tauri/src/` checks like `revision != "bundled"` or
   private Tauri `invoke(...)` commands) that an external plugin can actually
   use the full end-to-end flow.
2. **Zero-host-permission invariant:** `com.iloveitaly.annotate` intentionally
   declares no `host` permissions in `manifest.json`. Prefer built-in services
   (`react`, `relay`, `conversation`, `shortcuts`, `pages`) and optional
   `ctx.reflect.get(...)` lookups (`conversationFocus`, `navigation`, `ui`,
   `host` clipboard fallback) rather than adding manifest permission prompts.
3. **Local `buzzodz` & Buzz `1.0.14` manifest compatibility:** Before adding a
   new key to `manifest.json` (such as `minBuzzVersion`), verify that both older
   Buzz `1.0.14` hosts and the user's installed `buzzodz` binary recognize it:
   ```sh
   strings "$(command -v buzzodz)" | grep -i "<fieldName>"
   ```
   If the local `buzzodz` CLI or baseline Buzz host predates the field, adding
   it to `manifest.json` will break install or `buzzodz plugin reload`. Prefer
   runtime feature-detection in code (`ctx.conversation.summaryAccessories === true`,
   `typeof ctx.conversation.registerMessageAction === "function"`,
   `ctx.reflect.get("ui")?.toast?.(...)`, `ctx.reflect.get("ui")?.Button`) so
   the plugin upgrades gracefully on newer Buzz builds without breaking older
   hosts or `buzzodz`.

### 4. Triage Findings and Adopt Beneficial Updates Immediately

Categorize findings into three clear buckets:

1. **Adopted in This Plugin** — Concrete API upgrades, structural type updates
   in `src/buzz-types.ts`, relay/message parity fixes (event ordering, edits,
   deletions, thread attribution), UI alignments, or new entry points that
   clearly benefit annotation workflows.
2. **Free Improvements Inherited Automatically** — Host, QuickView, composer,
   shortcut, or relay fixes that improve this plugin with zero code changes.
3. **Not Applicable or Bundled-Only** — Explicitly list tempting upstream
   features that are bundled-only (with the exact reason) or unrelated to
   message/thread annotation, so the user knows they were evaluated and
   intentionally skipped.

Unless the user asks for an audit-only report or an update involves a major
behavioral/product tradeoff (such as changing default keybindings or adding
manifest `host` permissions), **implement the beneficial and version-keeping
updates from bucket 1 immediately** (Steps 5–6) and present the 3-bucket
summary once verified and reloaded. Only pause for confirmation on optional or
product-tradeoff items.

### 5. Implement Beneficial & Version-Keeping Changes

When implementing (default behavior unless the user asked for an audit only):

1. **Sync structural types first:** Update `src/buzz-types.ts` (including
   version comments for newly adopted Buzz Desktop APIs) to match upstream
   contracts at `<to-tag>`. Never introduce runtime imports of `@buzz/author` or
   `react`.
2. **Feature-detect new host/service APIs:** Guard optional `ctx.conversation`,
   `ctx.pages`, `ctx.shortcuts`, and `ctx.reflect.get(...)` capabilities with
   runtime checks and keep clean fallbacks for Buzz `>= 1.0.14` hosts and
   minimal test contexts.
3. **Preserve manifest & bundle invariants:** Keep `manifest.json` compliant
   with Buzz API v1 (no `version` field, unsupported keys, or unnecessary `host`
   grants) and keep `plugin.js` a single self-contained ES module with zero
   runtime imports (enforced by `scripts/build.mjs`).
4. **Update tests:** Extend `tests/plugin-smoke.test.ts`, `tests/messages.test.ts`,
   `tests/ui.test.ts`, or `tests/model.test.ts` with focused coverage for both
   the new Buzz behavior and older-host fallbacks.
5. **Update `README.md`:** Document any new user-facing entry points, shortcuts,
   or version-gated capabilities in `README.md`.

### 6. Verify, Rebuild, Reload, and Commit

Run the full verification and reload sequence:

```sh
pnpm check
buzzodz plugin reload com.iloveitaly.annotate
```

- Confirm `pnpm check` (`typecheck` + `build` + `vitest run`) passes and
  `plugin.js` is freshly rebuilt with zero runtime imports.
- Confirm `buzzodz plugin reload com.iloveitaly.annotate` succeeds cleanly.
- Once verification and reload succeed, stage the modified plugin files (including rebuilt `plugin.js`) and automatically create a concise git commit (matching the repo's conventional commit style, e.g., `feat: sync Buzz 1.0.X ...`). Leave `git push` to the user unless they explicitly ask to push.
