# Agent Instructions

## Workflow

- After code changes to the plugin, run `pnpm check` (`tsc --noEmit`, rebuild `plugin.js` with zero runtime imports, and run `vitest run`) and reload the plugin locally via `buzzodz plugin reload com.iloveitaly.annotate`.
- Preserve Buzz API v1 invariants: zero `host` permissions in `manifest.json`, Buzz `>= 1.0.14` compatibility via runtime feature detection, and no runtime imports in `plugin.js`.
- Always commit and push changes to `origin` once verified.
