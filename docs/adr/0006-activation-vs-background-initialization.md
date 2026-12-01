# ADR 0006 — Extension activation separate from background initialization

- Status: Accepted (2026-11-30)

## Decision

- **Activation events**: only the Koda sidebar view and Koda commands. No `*`, no
  `onStartupFinished`. Koda costs nothing until the user opens it.
- **`activate()`** only registers the webview view provider, commands and the output channel.
  No file system scanning, no project analysis, no background work.
- **Background initialization** (project indexing from Phase 2) starts only after the sidebar
  reports it is ready, runs asynchronously and is cancellable on deactivation.

## Measurement

All marks use `performance.now()` inside the extension host:

| Measurement | Start | End |
|---|---|---|
| Module evaluation | esbuild `banner` (first statement of the bundle) | esbuild `footer` (last statement) |
| Host gap | bundle footer | first line of `activate()` — time spent by VS Code between loading and activating; reported, not attributed to Koda |
| `activate()` | first line of `activate()` | just before `activate()` returns |
| Sidebar ready | `resolveWebviewView()` called | webview posts `ready` after its script ran |
| Background init | init starts (after sidebar ready) | init finishes |

VS Code's own extension discovery and file loading happen before the first mark; the value shown in
*Developer: Show Running Extensions* is used as a manual cross-check.

**Bundle size**: bytes of `packages/extension/dist/extension.js` from the production build
(minified, external source map not counted), with gzip size reported alongside. Webview `media/`
assets are reported separately.

## Targets

- `activate()` < 50 ms and bundle < 150 KB are **initial goals**, reported but not enforced until
  measured baselines justify turning them into budgets.
- Enforced now: background initialization never starts during `activate()` (integration test checks
  mark ordering).
