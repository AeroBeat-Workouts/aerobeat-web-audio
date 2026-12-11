# Original-source playback transform

Status: approved C4 slice (December 11 08:45 ET), source SDK ready for parent integration.
Owner: session-ec4ffc73-da3c-450d-a710-224a75e27533 under Lead467.
Bead: aerobeat-web-assembly-dw2p4, in the existing assembly-menu-integration ledger (audio has no database).
Parent: ../aerobeat-web-assembly-menu-integration/.plans/2026-12-11-shared-screens-release-candidate.md / aerobeat-web-assembly-0ruxr.

## Decision / next check

Add optional immutable source-bound playbackTransform {leadSeconds,gainDb} to the existing public descriptor/load. Gain units come directly from GeneratedAudioEdits: dB, converted with 10 ** (gainDb / 20). Original encoded bytes/hash and actual decoded facts remain unchanged. Chart time starts at zero; music starts after lead. Preserve pause/seek/lease lifecycle, end scheduling and user mix. Add public playback-rate control where needed so clock and music agree.

Next check: existing audio service/clock regressions with native node schedule assertions. No browser/hardware/API/model jobs in this lane. Parent owns built consumer, IWER and real Quest video acceptance. Screenshot N/A for nonvisual source tests.

## Tasks

1. Source baseline complete: public descriptor, native buffer delay/source gain/rate, actual decoded metadata and lifecycle regressions. npm test PASS43/43 plus all static gates. Bounded QA found exact-EOF seek hanging; repaired and covered for music and scoring-tail EOF. Gain cleanup covered for cancellation/failure/end.
2. Complete: original-audio authoring helper published54e0e1776fccf980cc1bd6f8076d4d66f7b036f9. Parent reran existing generated-export and selected-v1 validators: PASS all5 original-byte/hash/selected bindings, frozen transform and zero codec calls.
3. Actual supplier preserved: Root pins audio3a90cbc (prepared reuse + pitch-preserving native media), not canonical main576ab78. Main-only pin would regress those features. After notifying Parent, merged the already-consumed published supplier into current main without switching branch, as the smallest feature-preserving supplier intake; no Root files/pins changed. Ported transform onto both normal/prepared paths, bound transform in prepared matching, retained compact actual decoded facts without retaining native PCM. Existing pitch-preserving 0.5–1.5 API/unsupported-rate failures retained instead of broadening rates. Native media uses a disconnected native lead countdown then actual media position plus lead; start event dispatch is not a sample-exact promise. Canonical assembly240a has no prepared path; Root's later assembly integration owns that plumbing.
4. Complete: documentation updated for exact public call/units/lifecycle and native scheduler limits. Final full merged-supplier npm test PASS71/71, all type/JSDoc/public-import/component/console gates PASS, npm pack --dry-run PASS normal exports, git diff --check PASS. Bounded final QA against actual supplier3a found no remaining actionable in-scope defect. Source ESM package has no build script; actual consumer build/device run remains Parent's check.

Live source acceptance record: session ec4ffc73-da3c-450d-a710-224a75e27533, row keys source-transform, clock-lifecycle, original-five-bindings, prepared-supplier-preservation. All four source-only rows pass on final supplier. No built/installed claims.

## Handoff / next executable check

Normal authoring call: prepareGeneratedSong({bundle,audio}) yields original song and frozen playbackTransform. Existing exportConvertedPackages({bundle,song}) preserves original audio/hash and all5 bindings. Pass playbackTransform on the original AudioSourceDescriptorInput to ordinary load and existing private preparation/consumption; both enforce the same source-bound transform. The original verified bytes and expectedHash remain original.

The owning Root integration helper songAudioSource in assembly-menu-integration/src/index.js currently constructs descriptors for both ordinary and prepared loads. Its owner must forward the returned transform there, keep it associated with that exact original source through memory/persistence selection, remove the BeatSaver consumer render/decode/edit/encode call, and intake the published suppliers normally. No canonical assembly source was edited: its240a version has no current prepared-family API, while Parent owns the actual integrated helper. Do not replace Parent's current assembly with canonical240a.

Residuals: helper preparation requires SHA256 manifests (duration-only offline imports remain the existing offline API); no library/consumer fallback is added. Live gain is scalar, not the old offline limiter. Native media lead starts on the native scheduler's event dispatch, not sample-exact media-element scheduling. Parent must exercise actual built 5E original Ogg/decoded9146560frames at44100stereo plus playback/seek/rate/pauses on real Quest and record video before codec/dependency/LGPL removal. No browser, hardware, API, model, codec/dependency/license removal or publication was performed in this lane.

## Scope and gates

No codec/dependency/LGPL removal before parent real Quest proof. No legacy consumer fallback. Keep upload/YouTube offline utilities unless actually obsolete; do not add provenance/refactor layers. Canonical main branches remain unchanged. Protect foreign .beads.gate.lock and all unrelated assembly dirty files.

Goal continuation is owned by the spawning Lead; this ordinary child cannot create a separate human goal. Timer tool unavailable; no polling replacement.
