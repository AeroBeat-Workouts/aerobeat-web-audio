# Preserve the VR-reuse audio clock on resume

Status: implementing the bounded C4-approved fix relayed by supplier71. Owner: menu Lead session-4672642e-3b18-4eaa-b364-1df9269fb221, Bead aerobeat-web-assembly-zffk.3.58.4. Base is exact0038445dcd6b5c32c2a512eeab08fe492dddf31d in this isolated detached worktree. Canonical branches and the original003 worktree remain unchanged.

## Diagnosis before editing

- **Observed failure:** the untouched003 public playback clock holds123.624 seconds but resumes at123.62399999999998 with unchanged context time5.621333333333333. Parent reproduced the exact strict-equality assertion failure on December5 at11:25 ET. Supplier71 observed the same rollback in actual Mixed R2; the SDK correctly rejected it as audio_clock_rollback.
- **Expected:** starting at the same context time preserves the held position exactly. Real context rollback must remain visible; do not clamp or add an epsilon.
- **Execution path:** seek stores the fractional offset; start stores context time; snapshot calls currentPosition, which evaluates offset + context - start left-to-right before position normalization.
- **Root cause:** the initial addition rounds the offset before subtracting the same context value. The non-associativity of floating-point arithmetic creates a one-bit backward step even though elapsed time is zero. The exact reproduced delta is -1.4210854715202004e-14 seconds.
- **Alternatives:** a real context rollback is contradicted by the unchanged input time. SDK tolerance, pitch, audio format and media are not involved in this pure clock reproduction.
- **Earlier attempts:** none in this worktree. Upstream731e2df already fixes this arithmetic and supplies the regression; it does not preserve this branch's complete VR-reuse tree if taken as a whole-tree replacement.
- **Unknown:** the combined assembly's actual browser result remains untested. Supplier71's different tuple passed its actual R2, but that is not this tuple's acceptance.
- **Minimal reproduction:** create clock duration270.7594375, seek123.624 at context5.621333333333333, capture held position, start at the same context and assert strict equality. Untouched003 fails for the expected values above.
- **Verification:** retain the upstream public regression for exact initial resume, repeated pause/resume, genuine forward motion and genuine rollback. Run the existing audio service suite and relevant package checks. Then verify the coherent owning assembly at its actual affected boundary; no new browser or VR-baseline run is authorized here.
- **Fix:** port only731e2df's arithmetic parenthesization and regression: offset + (context - start). Preserve all003 source-reuse behavior, APIs and guards.

## Execution and documentation

1. Reproduce untouched003: complete, expected assertion failure recorded above.
2. Port the one-line production change and existing upstream regression.
3. Run existing checks, review the complete diff against003, and commit the coherent source and this record.
4. Hand the exact new source revision to assembly58.3. Coordinate normal source-ref publication without overwriting another owner's active branch. Update actual results below.

Screenshot: N/A for pure audio-clock source proof. No installed, physical or overall release acceptance is claimed.

## Debugging record

Problem: fractional held position changes on resume.
Observed symptom:123.624 becomes123.62399999999998 at identical context time.
Root cause: left-associated addition/subtraction rounds before cancelling equal context values.
Evidence: actual untouched003 public clock strict-equality failure and upstream731e2df regression.
Failed approaches: none here; no epsilon or clock clamp attempted.
Corrective action: subtract elapsed context first, then add the stored offset.
Verification test: existing public audio-service fractional-resume regression plus ordinary service suite.
Related files/components: src/playback-clock.js and .testbed/test/audio-service.test.js.
Remaining uncertainty: coherent assembly browser verification pending.

## Normal source publication and required metadata follow-up

The runtime fix fd6fae3c63bfc07ec56649d6350278aaa9f2303a/tree80ddb2b3dd481c4c6834a2b3a9654e6a72a6771d was pushed to the new review/audio-vr-reuse-resume-clock ref and its exact remote SHA read back. Supplier71 advised using the new ref rather than inferring ownership of the old kpb9 ref. Main, the old ref and original003 worktree remain unchanged. Source Bead58.4 normally closed at16:44:58Z, pushed and read back.

At11:50 ET, normal Root dependency resolution exposed SDK972's optional audio peer requirement ^0.1.0, while the preserved003 package metadata still declares0.0.0. Reopen the same owned source slice to align only the private package version to0.1.0. This is normal peer metadata, not a legacy-peer-deps bypass, SDK patch, public npm release or new runtime behavior. All other source, APIs, source-reuse guards and the exact math fix remain unchanged. Rerun the normal package check and44 tests, commit/push the metadata follow-up on the same new review ref, and hand its exact new revision to Root58.3 before ordinary installation.

Metadata follow-up validation at11:54 ET: normal `npm test` again passes all five checks and44/44 units, zero failures/skips,127.524395ms. `git diff --check` passes. The only new runtime-package difference from fd6 is package.json version0.1.0; src and the regression remain byte-identical. No dependency bypass or further install was used.

## Actual source results — December5,11:32 ET

The exact production line and public regression from731e2df are ported. The untouched003 reproduction above failed before the fix; the fixed existing suite passes44/44 with no failures or skips in176.057794ms. `npm run testbed:link-self && npm test` also passes all five normal package checks: types, JSDoc, public imports, component boundaries and console policy. The normal documented self-link was required in this fresh worktree; an earlier `npm test` stopped at missing self-import types before any unit execution. No source fix was made for that setup condition.

Normal dependency installation initially hit the workspace boundary at the existing npm cache. The exact command was retried once through native approval and installed six packages with zero reported vulnerabilities. No alternate cache or permission workaround was used. Dependencies/self-links remain uncommitted. No browser was launched.

Only playback-clock.js changes under src; all003 source-reuse code remains unchanged. This is source-level proof, not the combined assembly's installed acceptance. Next: review and commit the three intended files, hand the new exact revision to assembly58.3 and coordinate normal publication of its source ref.
