# Private next-source preparation

Approved bounded audio producer slice for parent `kpb9-next-song-prefetch.md`; Bead aerobeat-web-assembly-kpb9 remains OPEN/C19, unchanged here.

## Scope and execution
1. Inspect existing load and lifecycle — complete.
2. Add nonenumerable private Symbol prepare/consume/clear and one owned slot — complete.
3. Exercise actual service with focused Node regressions and existing non-browser static/Node checks — complete.
4. Document private seam and deliver explicit owned-file detached commit to parent — complete with this commit; no push. Parent retains integration and acceptance.

Preparation resolves, verifies and decodes final array-buffer bytes without modifying active playback. Matching uses exact owned encoded bytes and normalized expected SHA-256, not package ID/label. Consumption uses ordinary load commit and then-current minimum. The consumed slot can retain that same decoded buffer for a ready or stopped sibling re-selection only; unrelated loads, abort, replacement, clear and destroy retire it. No public API/type/export change, caller AudioBuffer, general cache, browser/build/hardware work or sibling edit.

Source tests are this lane's evidence; screenshots are not applicable to this nonvisual producer seam. Parent owns real composed runtime/performance/visual acceptance. Documentation is this compact plan plus private implementation comments.

## Handoff and results
The seam is `service[Symbol.for('aerobeat.web-audio.internal-next-source')]`. `prepare(input, {signal})` rejects on failure and returns a frozen opaque token on success. `consume(token, input, loadOptions)` first returns null without touching transport or preparation while PLAYING or PAUSED. At the safe activation boundary it returns null for unavailable/stale/foreign/aborted/mismatched preparation; caller then uses ordinary load. Matching permits sibling IDs/labels to differ, but requires equal normalized expected-hash values (including optional-hash absence) and every encoded byte to match. Normal optional-hash behavior is preserved; no verification is bypassed. Preparation and ordinary loading share the same byte resolver/hash/decode helper; consumption and stopped reuse share the ordinary load commit/reset/minimum-duration path.

After successful consumption, only normal `load` in state `ready` or `stopped`, still using that exact prepared buffer, can reuse the slot. Paused/playing re-loads decode normally and retire it. No explicit stop is required before the first late adaptive sibling selection. Keep the preparation signal alive through the late ready/stopped sibling re-selection: abort/clear/replacement invalidates reuse even after consumption, without discarding the now-active buffer. No caller buffer or multi-source cache exists. Original encoded bytes are copied before hash/decode and cannot be changed through the input.

Validation: `node --test .testbed/test/*.test.js` passes 43/43, zero skipped (8 new actual-service regressions). `npm run check:types`, `npm run check:jsdoc`, `npm run check:imports`, `npm run check:components`, `node --check src/audio-service.js`, and `git diff --check` pass. Coverage includes unchanged active state/node/clock/lease while warming, one-use/no-second-decode/current minimum, exact final bytes with real default SHA-256, hash/decode failure, mismatched hash/bytes, stale/foreign/clear/abort, replacement and destroy during pending decode, and stopped sibling buffer identity versus ordinary running re-load. No browser, console-browser check, build, remote or hardware work ran.

The checkout initially lacked local dependencies (`tsc: not found`). An ignored checkout-local `node_modules` symlink reuses the existing canonical audio dependency directory; the standard self-link script creates only the ignored testbed package link here. No install, dependency metadata or sibling checkout change. Detached HEAD and explicit owned paths only; parent handles named branch/push and Bead state.

10:30 parent clarification: adaptive sibling selection immediately after consume runs in READY, before first playback. Permit READY or STOPPED reuse, not an artificial consumer stop. Follow-up changes only that state guard and focused ready→sibling plus paused-no-reuse coverage. All checks above reran successfully at 43/43; running/paused loads still invalidate reuse.

10:32 review: consume now refuses PLAYING/PAUSED before inspecting the token/input/signal, preserving the active transport and prepared slot. Regression attempts consume during N with an already-aborted consumption signal, checks unchanged status/source/node/clock, then repeats while paused and finally consumes the same token successfully after stop. Exact-byte comparison already uses an indexed for loop (included in initial producer commit), not Uint8Array.every. READY-or-STOPPED normal-load reuse remains intact. Full 43-test Node suite and all listed non-browser static checks pass again.
