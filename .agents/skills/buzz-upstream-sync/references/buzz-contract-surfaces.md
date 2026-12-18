# Buzz Upstream Contract Surfaces & Commands

Reference guide for inspecting `block/buzz-app` between two release tags
(`<from-tag>` and `<to-tag>`) for `com.iloveitaly.annotate`.

## 1. Quick Inspection Commands

List recent stable releases:
```sh
gh release list --repo block/buzz-app --limit 30 | grep -v "Pre-release" | head -n 10
```

List commit subjects between tags:
```sh
gh api "repos/block/buzz-app/compare/<from-tag>...<to-tag>" \
  --jq '{total_commits, commits: [.commits[] | {sha: .sha[0:8], msg: (.commit.message | split("\n")[0])}]}'
```

Filter commits touching plugin/conversation/relay/QuickView/shortcut/UI surfaces:
```sh
gh api "repos/block/buzz-app/compare/<from-tag>...<to-tag>" \
  --jq '[.commits[] | {sha: .sha[0:8], msg: (.commit.message | split("\n")[0])}]
    | map(select(.msg | test("plugin|manifest|conversation|composer|accessory|action|toolbar|message|timeline|thread|reply|summary|relay|relayed|edit|delete|mention|channel|solo|shortcut|key|quickview|page|dialog|focus|navigation|pane|clipboard|toast|ui|host"; "i")))'
```

Diff a single contract file cleanly between tags:
```sh
gh api "repos/block/buzz-app/compare/<from-tag>...<to-tag>" -H "Accept: application/vnd.github.diff" \
  | awk '/^diff --git a\/docs\/plugin-authoring-guide\.md /{flag=1} /^diff --git / && !/^diff --git a\/docs\/plugin-authoring-guide\.md /{flag=0} flag'
```

Fetch a file directly at a specific release tag (avoids compare's 300-file cap):
```sh
gh api "repos/block/buzz-app/contents/<path>?ref=<to-tag>" --jq '.content' | base64 -d
```

Inspect a single commit's full message and changed files:
```sh
gh api "repos/block/buzz-app/commits/<sha>" \
  --jq '{msg: .commit.message, files: [.files[] | {filename, status, additions, deletions}]}'
```

## 2. Canonical Upstream Files to Check

| Upstream path in `block/buzz-app` | What to look for | Local counterpart |
| --- | --- | --- |
| `docs/plugin-authoring-guide.md` | Author-facing docs for new services, capability markers, manifest rules, UI controls | `src/buzz-types.ts`, `README.md` |
| `src/plugins/api.ts` | `PluginManifest` fields (`minBuzzVersion`, `discovery`, `updates`, `host` grants) and `PluginModule` | `manifest.json`, `scripts/build.mjs`, `tests/plugin-smoke.test.ts` |
| `src/plugins/author.ts` | Exact type barrel exported to external plugins via `@buzz/author` | `src/buzz-types.ts` |
| `src/features/conversation/contracts.ts` & `service.tsx` | `ComposerTool`, `MessageAction` (`placement`, `group`), `ComposerAccessory` (`summaryAccessories`, `placement: "summary" \| "message" \| "response" \| "composer"`), `ComposerAnnotator`, `ComposerReplacement` | `src/index.ts`, `src/composer-bridge.ts`, `src/buzz-types.ts` |
| `src/features/relay/service.ts`, `messages.ts`, `threads.ts`, & `relayed-from.ts` | `RelaySession` (`read`, `messages.send`, `messages.reply`, `profiles.snapshot`, `channels.list`), NIP-29 kinds (`9`, `40002`, `40003` edits, `5` deletes), `ms` sub-second + code-unit ID order, `buzz:copy-of`, `relayed-from` agent attribution, mention tags | `src/messages.ts`, `src/model.ts`, `tests/messages.test.ts` |
| `src/features/pages/service.ts` | `Pages`, `QuickView`, `registerQuickView`, `openQuickView`, `AppOverlay` | `src/index.ts`, `src/ui.ts`, `src/buzz-types.ts` |
| `src/features/shortcuts/service.ts` & `bindings.ts` | `Shortcuts.register`, `allowInEditable`, `KeyBinding`, and built-in Buzz default bindings (to avoid shortcut collisions on macOS/Windows/Linux) | `src/index.ts`, `README.md` |
| `src/features/navigation/controller.ts` & `targets.ts` | `navigation` and `conversationFocus` snapshots (`FocusedConversation`, `pane: "main" \| "side"`, `channelId`, `threadId`, `scope`) | `src/composer-bridge.ts`, `src/buzz-types.ts` |
| `src/features/plugin-ui/contract.ts` | `PluginUi` controls (`Button`, `toast`, `Badge`, `Dialog`, `Input`, `SearchField`, `KeyboardShortcut`, `Tooltip`) | `src/index.ts`, `src/ui.ts`, `src/buzz-types.ts` |
| `src/features/host/service.ts` | `Host` clipboard helpers (`writeClipboardText`) and `this.bundled(...)` guards | `src/composer-bridge.ts`, `src/buzz-types.ts` |

## 3. Known Bundled-Only & Compatibility Checks

Always re-verify these in the target tag's source in case Buzz changes them:

- **Zero-permission manifest:** `manifest.json` intentionally requests no `host` grants. Optional services (`ui`, `host`, `conversationFocus`, `navigation`) should continue to be accessed defensively via `ctx.reflect.get(...)` rather than adding permission-prompting grants unless explicitly requested.
- **Bundled-only host methods:** Check `src/features/host/service.ts` for `this.bundled(...)` guards (`writeFile`, `copyFile`, `removeFile`, `envFolder`, `managed`, `chosen`) before relying on any `Host` method.
- **Manifest compatibility (`buzzodz` & Buzz `1.0.14`):** Check `strings "$(command -v buzzodz)" | grep -i "<key>"` before adding any newly introduced `manifest.json` field (e.g., `minBuzzVersion` previously broke Buzz `1.0.14` compatibility) so `buzzodz plugin reload com.iloveitaly.annotate` and older hosts never reject the manifest.
