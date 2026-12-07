# Task List: Desktop Live Editor-Buffer Projection & Stale Last-Valid Retention (M3 T06–T08)

Plan: [live-buffer-projection-plan.md](live-buffer-projection-plan.md)  
Spec: [SPEC-live-buffer-projection.md](../spec/SPEC-live-buffer-projection.md)

## Task 1: Electron Main Broker Validation (`projectEphemeralSnapshot`)
- [x] Add `'projectEphemeralSnapshot'` to `CloudForgeServiceMethod` and `cloudForgeMethods`.
- [x] Add strict param validation in `validateCloudForgeServiceParams` (opaque IDs, 64-hex revisions, POSIX relative paths, `.tfvars` redaction, 1.9 MiB cap).
- [x] Add unit tests in `src/vs/code/test/electron-main/cloudForgeServiceChannel.test.ts`.

## Task 2: Extension Host Live Projection Adapter & Wiring (T06)
- [x] Write RED → GREEN TDD tests in `extensions/cloudforge/test/liveProjection.test.ts` and implement `extensions/cloudforge/src/canvas/liveProjection.ts`.
- [x] Add `liveProjection` message contract to `extensions/cloudforge/src/canvas/protocol.ts` and `isOpen` + `postLiveProjection` to `canvasPanel.ts`.
- [x] Wire `BufferSnapshotCoordinator` in `extensions/cloudforge/src/extension.ts` (250 ms debounce, Canvas-open guard, `STALE_SOURCE` recovery, clean-buffer reset).

## Task 3: Studio Freshness Provenance & Stale Last-Valid Retention (T07–T08)
- [x] Write RED → GREEN TDD tests in `extensions/cloudforge/studio/src/liveProjectionState.test.ts` and implement `studio/src/liveProjectionState.ts`.
- [x] Add `'provisional-buffer'` freshness to `studio/src/graphProvenance.ts` + `graphProvenance.test.ts`.
- [x] Wire `webviewBridge.ts`, `VisualTopbar.tsx`, `TechnicalGraph.tsx`, `App.tsx`, `styles.css`, and `studio/package.json`.

## Task 4: Verification, Handoff & Commit
- [x] Full Extension checks (`tsc --noEmit`, `esbuild.mts`, 41-file test suite) pass cleanly.
- [x] Full Studio checks (`check`, `build:webview`, 42-file test suite) pass cleanly.
- [x] Electron-main typecheck and `git diff --check` pass cleanly.
- [x] Update `GATE-A-DECISIONS.md` and `HANDOFF.md`, commit cleanly on `fXrazor/m3-live-buffer-projection`.
