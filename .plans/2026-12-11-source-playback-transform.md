# Original-source playback transform

Status: approved C4 slice (December 11 08:45 ET), implementation in progress.
Owner: session-ec4ffc73-da3c-450d-a710-224a75e27533 under Lead467.
Bead: aerobeat-web-assembly-dw2p4, in the existing assembly-menu-integration ledger (audio has no database).
Parent: ../aerobeat-web-assembly-menu-integration/.plans/2026-12-11-shared-screens-release-candidate.md / aerobeat-web-assembly-0ruxr.

## Decision / next check

Add optional immutable source-bound playbackTransform {leadSeconds,gainDb} to the existing public descriptor/load. Gain units come directly from GeneratedAudioEdits: dB, converted with 10 ** (gainDb / 20). Original encoded bytes/hash and actual decoded facts remain unchanged. Chart time starts at zero; music starts after lead. Preserve pause/seek/lease lifecycle, end scheduling and user mix. Add public playback-rate control where needed so clock and music agree.

Next check: existing audio service/clock regressions with native node schedule assertions. No browser/hardware/API/model jobs in this lane. Parent owns built consumer, IWER and real Quest video acceptance. Screenshot N/A for nonvisual source tests.

## Tasks

1. Source baseline complete: public descriptor, native buffer delay/source gain/rate, actual decoded metadata and lifecycle regressions. npm test PASS43/43 plus all static gates. Bounded QA found exact-EOF seek hanging; repaired and covered for music and scoring-tail EOF. Gain cleanup covered for cancellation/failure/end.
2. Complete: original-audio authoring helper published54e0e1776fccf980cc1bd6f8076d4d66f7b036f9. Parent reran existing generated-export and selected-v1 validators: PASS all5 original-byte/hash/selected bindings, frozen transform and zero codec calls.
3. Actual integration gap discovered: Root pins audio3a90cbc (prepared reuse + pitch-preserving native media), not canonical main576ab78. Main-only pin would regress these features. Parent notified; awaiting narrow decision to merge published supplier into current main and port this source transform onto its normal/prepared/native-pitch path. Canonical assembly240a has no prepared path; Root's assembly integration owns that later plumbing.
4. Documentation updated for baseline. Final supplier checks/commit/push/handoff remain pending actual supplier preservation.

Live source acceptance record: session ec4ffc73-da3c-450d-a710-224a75e27533, row keys source-transform, clock-lifecycle, original-five-bindings, prepared-supplier-preservation. Three of four source-only rows pass; prepared-supplier-preservation remains pending. No built/installed claims.

## Scope and gates

No codec/dependency/LGPL removal before parent real Quest proof. No legacy consumer fallback. Keep upload/YouTube offline utilities unless actually obsolete; do not add provenance/refactor layers. Canonical main branches remain unchanged. Protect foreign .beads.gate.lock and all unrelated assembly dirty files.

Goal continuation is owned by the spawning Lead; this ordinary child cannot create a separate human goal. Timer tool unavailable; no polling replacement.
