# Preserve the exact held audio position on resume

Approved by C4 pico/session-43415b9f-d800-4133-977e-393b093a76a8 at10:58ET. Owner Lead71. Bead aerobeat-web-assembly-vzbl.19.1 in existing assembly ledger; this audio repo has no Beads database. Initial mainc74fcb0 clean/pushed; no other active audio owner. Do not edit any frozen consumer directly.

## Diagnosis

- Problem: normal pause/resume can make the authoritative audio clock move backward by one floating-point bit.
- Observed symptom: actual R2/ac4/SDK972 normal VR case20261205T155304Z-3566068 passes all12bearings/11cue-cut cycles, then cue12resume reports123.624s followed by123.62399999999998s. The unchanged SDK correctly pauses with audio_clock_rollback. Actual local result4897 contains that trace. No package or decoded-audio change caused it.
- Expected: resume at the same AudioContext time must exactly preserve the held offset; advancing context must advance it. Genuine context rollback must remain visible.
- Execution path: normal transport seek/play -> audio service -> createPlaybackClock.currentPosition88 -> public clock snapshot -> strict gameplay monotonic guard705.
- Root cause: offsetSeconds + safeContextTime - startedAtContextTimeSeconds is left-associated. Adding a large held offset before subtracting the same small context time loses precision. Calculate elapsed context first, then add it to the held offset.
- Alternatives: assembly already seeks gameplay to the actual audio snapshot. Retiming R2, selecting easier sample times, adding SDK epsilon, clamping fabricated clock samples or weakening rollback would hide the source defect. All are out of scope.
- Previous attempts: no audio code patch yet. Earlier native stops were two separately diagnosed test-observer shape/Euler faults; current failure is real clock output.
- Remaining unknown: complete24cues/natural playback/transport needs the corrected built consumer; source checks alone are not installed proof.

## Minimal execution plan

1. Add one public createPlaybackClock regression using actual123.624s/context5.621333333333333, exact resume equality, forward progress and visible genuine rollback. Observe RED before the source change.
2. Change only offset + context - start to offset + (context - start). Preserve all normalization, durations, playback, rate and SDK policies.
3. Run existing audio unit/type/JSDoc/import/component checks. No unrelated browser fixture pass: genuine affected-browser proof is the rebuilt .19 normal VR case.
4. Record results here; commit/push current main. Send exact fix/pin to Integration467 so normal players receive it too.
5. Repin ONLY audio in the separate .19 consumer (SDK972 and all other pins retained), rebuild, rerun actual R2 normal chooser/VR24cues/natural timeline/transport/cleanup. Keep actual R2 package/audio bytes unchanged. Close the bug only with relevant results; no installed/physical comfort claim.

## Results

11:03ET: focused public-clock regression reproduced EXACT actual native123.62399999999998 versus123.624 failure before the source change. After adding only the arithmetic parentheses, all36existing/new audio units PASS,0fail/0skip; type/JSDoc/public-import/component checks and gitdiff--check PASS (job1014collected). Genuine backward context remains observable; no epsilon or fabricated clamp was added. Broader console fixture not rerun because the actual rebuilt .19 browser is the relevant next boundary.

Completed11:15ET: source fix731e2df88adfa302e757d87d3c8e1bc260032c68/tree2b4a2df6b936529c3845ab692a81556f03a7fe53 pushed/clean and handed to Integration467. Preserve its audio003 VR-reuse feature when porting math/regression; do not replace that whole supplier blindly. Separate assemblyda010f82/SDK972/audio731 actual frozen build PASS1016. Native R2case1017/20261205T160834Z-3580815 then PASS/exit0/5m37s: normal local file import/VRStart, all24playingGPUcue-cuts/two circuits,7320uninterrupted audio frames, pause/seek/resume including the formerly failing12thcue, Stop/exit/restart and cleanup.0pageerrors/0failedrequests, only4readPixels performance warnings. The SDK rollback guard is unchanged. Original R2/audio bytes and decoded270.7594375s duration are unchanged. Actual result and24PNGs are under `/home/derrick/.dsh/projects/aerobeat/.mixed-independent-authored-review-71/spark-selections-71/20261205T160834Z-3580815/native/`; cleanup shows remaining[]/profileGone/cgroupGone/listeners empty. Source fix and genuine affected browser check are complete; stop re-verification. The frozen tested audio pin remains731; this results-only documentation update does not require a product rebuild. Public prototype publication remains a separate .19 check; no physical, knees or original-six acceptance is claimed here. No live owned native/browser job; standing SparkD claim retained for that next public check.
