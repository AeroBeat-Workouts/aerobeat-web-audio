# Client-side pitch-preserving speed

## Approved scope

Derrick's December 3 requirement, relayed by the Coordinator at 16:42 ET: preserve pitch for every encoded song, including BeatSaver, without server storage or upload. Own this audio repository only. Do not execute a browser or claim hardware. Preserve speed, seek, pause/resume, visibility, media lease, silent tails and generated silence. Commit/push coherent exact files to `accessibility-audio-speed`.

## Decision

Use the browser's private `HTMLMediaElement` with explicit `preservesPitch = true`, playing the original already-fetched/hash-verified bytes from a local Blob URL. Route a single `MediaElementAudioSourceNode` through the existing Music gain bus. No new dependency or third-party code. The alternative official Signalsmith Stretch 1.3.2 package was inspected (registry MIT); it is not installed or incorporated.

During music, actual native media position is authoritative. Silence/tails retain the AudioContext clock. Native buffering/seeking must not let an independent context clock run ahead of the song. Wait for native seek/play readiness; cancel pending operations at lifecycle boundaries. Only schedule the silent tail after real native EOF. Non-1x encoded playback without native pitch support must reject, never fall back to pitch-changing resampling.

## Work and validation

1. Native source adapter and service lifecycle integration: complete. Missing native pitch support fails honestly at non-1x. Rate selection during a pending load remains valid and is enforced once that source is constructed.
2. Focused deterministic lifecycle/rate regressions: complete. Coder child `aa1fb0c8-1d4f-4369-acf4-19e8e12b6aa6`, verified as direct child; changed only `.testbed/test/audio-service.test.js` and reported 50/50 passing source tests. No browser or commit authority.
3. Existing browser recipe: add a real locally encoded 440Hz WAV + analyser test at .75x and 1.25x, real clock ratio, pause and seek. Prepared, not executed. Existing decoded-buffer tail seams explicitly opt out of native media because their input bytes are deliberately not audio.
4. README documents native clock behavior, unsupported fallback, client-only ownership and unmeasured Quest 2 cost. Final independent Lead `npm test` passed: all five repository checks and 50/50 unit tests, zero failures/skips. `git diff --check` passed. This is the coherent source checkpoint for commit/push; parent resumes with actual browser pitch/clock/lifecycle QA, not more source-only proof.

## Evidence limits and resume

No browser/device/pitch spectrum result is claimed. Native timing precision, codec support, autoplay behavior, pitch quality and Quest 2 CPU/latency require actual QA. Cost is estimated native media decode/time-stretch, not JavaScript/WASM DSP. Initial Web Audio validation plus native decoding has transient cost; the validation PCM is not retained as a second song copy. Integration needs CSP permission for `blob:` media. Assembly QA must observe the native media element's rate and real audible spectrum, not require an `AudioBufferSourceNode` for music.

Parent owns integrated acceptance/Beads and the runtime runner. Do not change them from this lane.
