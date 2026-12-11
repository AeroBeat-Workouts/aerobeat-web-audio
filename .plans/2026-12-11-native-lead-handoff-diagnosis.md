# Native lead handoff diagnosis

Status: minimal status-only producer/Root correction approved and implemented; source validation passing, actual playback pending.

## Current correction (approved after diagnosis)

Parent approved public `getStatus().nativeStartupPending` and an extension of Root's existing `awaitingAudioStart` barrier. No Gameplay clock shape or validator change is necessary. The flag is true only when lifecycle is playing, context is running, the clock is not advancing and the owned lead countdown has exhausted or its metadata/seek/play handoff remains pending. Existing source-operation ownership clears it on pause/cancel/replacement/error; start settlement ends it. Later buffering is not startup. Root skips judgement/history advancement only under that exact status; scene rendering, input, pause checks and audio synchronization remain live. Original audio bytes/decoded facts/rates/prepared reuse and mix are untouched.

Audio tests pass73/73 plus type/JSDoc/import/component/console-policy checks. Root actual display-method regression and webcam pause batch pass17/17; Root JSDoc/import/component/source-console-policy checks, syntax and whitespace checks pass. Browser console execution is explicitly skipped by its existing unauthorized-runner guard. An adjacent authored-XR calibration test fails at line376 expecting changed wrist bounds; no audio assertion fails, and Parent was informed for the calibration owner. Actual browser/hardware playback remains Parent-owned and unverified.

Fresh diagnosis-only review c38bb240 returned GO. Fresh runtime-fix reviewer b8db3ba0 is pending; no serial review gate added. This current section supersedes historical recommendations below.
Owner: audio lane a6f7a0b1-3ccf-455d-b9d9-f500a15383fe. Parent: session-4672642e-3b18-4eaa-b364-1df9269fb221. Bead: aerobeat-web-assembly-eff17 (integration ledger; audio has no initialized database).
Umbrella plan: ../aerobeat-web-assembly-menu-integration/.plans/2026-12-11-shared-screens-release-candidate.md.
Source baseline: audio 042439028074c27e1fe9ad88dd4e55e10e20c26a, clean main. Consumer worktree has foreign dirty work and remains read-only.

## Exact observed failure

Actual native-original-rc2 Daily63ea reaches silent lead 1.3 seconds then gameplay becomes paused_manual with audio_clock_not_playing. The synchronous observer at nativeMs40309.4 shows audio state STILL playing, clockPlaying false, seconds1.3; at40332.3 audio is paused. Evidence: consumer .tmp/integration-e2e/public-20261211-155914/workout-entitlements-guest-vr-today-2026-12-11.json lines990–1038. The subsequent suspended context is not evidence of initial autoplay or XR failure.

## Expected behavior

Native startup must freeze the chart clock at lead while actual media starts. Do not claim advancement/playing when the native clock is not advancing. Original bytes, actual decode facts, independent gain/mix, pitch-preserving rates and safety must remain intact.

## Execution path

1. Audio startPlaybackNode schedules an inaudible one-frame loop for the lead (audio-service.js1111–1142).
2. clockSnapshot clamps time at lead and reports playing:false as soon as position reaches lead, even before the scheduler end callback (394–402).
3. The callback clears leadNode, seeks lead, sets pendingNativeLeadStart and asynchronously calls pitchSource.start (1117–1139).
4. pitchSource.start waits for metadata and seek completion then native media.play; advancing stays false until real playing event (pitch-preserving-source.js74–96,99–119).
5. Root runDisplayFrame passes the public audio clock to gameplay.advance (consumer src/index.js3546,3591).
6. Gameplay session-coordinator.js708–724 treats EVERY non-ended playing:false snapshot during play as paused_manual/audio_clock_not_playing.
7. Root syncAudioForGameplay sees gameplay no longer playing and calls pauseAudioForGameplay→audio.pause (3312–3333).
8. Audio pauseInternal samples/fixes clock, cancels pending source and suspends context (audio-service.js752–768). Thus a normal startup wait becomes an irreversible manual pause before media can become ready.

## Most likely root cause

Confirmed source-level contract mismatch: truthful native startup nonadvancement is treated as a manual stop by gameplay, and Root then cancels startup. The actual observer independently proves gameplay pause precedes audio pause. The exact initial false snapshot could be the lead clamp before end-event delivery, pending native start, or the subsequent media waiting interval; available runtime evidence cannot distinguish those three. All enter the same documented gate.

## Alternatives, ranked

- Real prolonged native decoder/buffering stall: possible; same gate would pause immediately, before duration can be measured. Need passive native event timing to distinguish normal startup from an actual stall.
- Autoplay rejection: less likely; observed autoplay allowed and no terminal audio error. A later native play rejection remains possible but unobserved.
- Visibility/lease/XR or user pause: contradicted by visible active XR/lease and observer's untouched latches; audio still playing at gameplay transition.

## Why earlier fixes did not resolve this

Original-byte/transform/prepared/hash repairs address acquisition and identity, not gameplay's interpretation of native startup. Existing source lifecycle tests explicitly expect playing:false while native lead start is pending, but do not consume that snapshot through gameplay's gate. The earlier asynchronous poll issue is superseded by the synchronous transition evidence.

## Unknowns

Need passive event/callsite evidence to identify which startup subphase produced the first false snapshot and whether native playback would progress without cancellation. Need owning gameplay/Root decision for a public nonadvancing-startup contract while preserving real-stall safety. No installed fix acceptance exists.

## Minimal reproduction and verification

Use genuine injectable AudioBuffer scheduler and HTMLMedia lifecycle fixture: lead1.3; sample at exact boundary before onended; dispatch onended; defer metadata/seek/play and sample again; observe frozen position1.3 and playing:false, while service state remains playing. Feed that public snapshot to the actual gameplay coordinator and confirm audio_clock_not_playing; then Root transport reconciliation calls pause. Verify any agreed fix allows only explicit startup waiting with frozen judgement, keeps real stalls/errors/visibility/lease pauses safe, and resumes on real native time. Actual IWER/Quest playback remains Parent-owned.

## Recommended fix boundary

Do NOT change producer playing to true or advance from context time during native startup. Smallest existing consumer gate needing coordination: gameplay src/session-coordinator.js advance(), lines708–724; Root src/index.js runDisplayFrame()/syncAudioForGameplay() supplies and reconciles the clock. A distinguishable public startup phase may be necessary; existing boolean alone cannot separate startup waiting from a real stall. Do not shim private audio fields or silently relax safety. No product changes made pending owning-source coordination.

## Debugging record

Problem: native lead handoff manually pauses workout.
Observed symptom: frozen1.3 clock, gameplay audio_clock_not_playing before audio pause/context suspend.
Root cause: consumer treats truthful native startup playing:false as manual stop and cancels startup.
Evidence: actual synchronous observer990–1038; producer clock394–408/start1117–1139; gameplay708–724; Root3312–3333.
Failed approaches: source identity/prepared fixes did not change clock-state consumption.
Corrective action: coordinate explicit public startup semantics at owning gameplay/Root gate; preserve truthful clock and safety.
Verification test: lead-boundary/native-lifecycle regression, then actual Parent IWER/Quest natural playback.
Related files/components: audio-service.js, pitch-preserving-source.js, gameplay session-coordinator.js, Root index.js.
Remaining uncertainty: exact native startup subphase and whether a separate genuine stall exists.

## Work record

- Read both READMEs, active parent plan, Git status and actual observation JSON before edits.
- Read-only consumer trace child 1b1fc9b2-d6bb-4735-8eda-e7f2700c2dbe launched and verified running; no consumer edits authorized.
- Consumer trace child independently confirmed source and runtime ordering. Additional constraint: Gameplay44 normalizeClock2685–2699 rejects any extra clock field, so a producer-only additive clock phase is not compatible without coherent consumer intake. Root awaitingAudioStart3557 only guards pending play with lifecycle not playing, not this handoff.
- Added one focused regression using existing native AudioBuffer-source/HTMLMedia mocks: exact1.3 boundary before ended dispatch; metadata, seek and play waits; real native advancement; later buffering stall; explicit pause suspension. No product runtime change.
- Baseline npm test:71/71. Updated npm test:72/72, all type/JSDoc/import/component/console-policy checks pass. git diff --check passes. This is source-only mock lifecycle evidence, not actual installed playback acceptance. Browser/hardware/server/API actions were prohibited and not run.
- Fresh reviewer c38bb240-91b9-4fe1-8db6-ca8836d41ab6 launched and verified running on diagnosis/test artifact and actual existing transition JSON. Review pending.
- Producer runtime source tree remains exactly bd8100eac9fcd54f519322b01aa2e794293bff92 (0424390:src). Commit/push only the coherent diagnosis and regression; no supplier pin update is needed for these non-runtime files. Fresh review remains pending before final diagnostic handoff.
- Product fix remains awaiting Parent coordination of gameplay/public transport semantics. Source testing cannot close the actual Daily4+5E playback gap. Goal continuation remains owned by spawning Lead; timer tool unavailable and no polling substitute used.
