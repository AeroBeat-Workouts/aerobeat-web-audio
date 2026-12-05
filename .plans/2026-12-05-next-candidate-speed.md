# Local next-candidate original-pitch audio speed

Status: COMPLETE as a local source slice; ready for Parent integration review, not release or installed acceptance. Bead: aerobeat-web-assembly-zffk.3.58.6 (Root ledger, claimed normally).

## Decision and next check
Port accepted e4bae8537bee85d85c212e0c881171aea3e067a3 onto detached ef1522139f4628f3c2067f33de19f4f38ec3afd8 without replacing the EF tree. Keep encoded/prepared-token reuse, exact731 arithmetic/regression, and private 0.1.0 metadata. Public build40 remains the 0.1.3 candidate; no release selection, push, publication, Root supplier changes, browser or fleet work.

## Tasks
1. Inspect donor and base; normal npm install (passed: 6 packages added, zero vulnerabilities).
2. Integrate rate API and native original-byte playback; preserve reuse and default1x; exercise both together.
3. Run normal npm test (five checks, all44 inherited cases plus speed regressions), package/source checks, update README and this plan, commit only coherent owned files locally.

## Execution notes
- Test-only ordinary coder d6e4fb96-efdc-4680-ab5e-541548ef2284 launched and verified running; owns only the existing audio test file. Parent owns source integration and final validation.
- Applied only the donor production hunks (including ec0940d rate prerequisite), not whole source trees. Resolved the clock conflict by retaining offset + (context delta) before rate multiplication, preserving exact731 evaluation at1x.
- Native preparation consumes the same verified original byte slot and shares duration metadata for later ready/stopped reuse, without retaining a second full PCM song.
- Initial check required the repository's declared self-link; normal `npm run testbed:link-self` succeeded. Browser fake adapter gains only the required playbackRate parameter; no browser run occurred.
- `npm pack --dry-run` was denied on the normal npm cache (EROFS). The exact compound command and CWD were reported once to Parent; prompts disabled, no retry or workaround. Normal npm install had already succeeded.

## Final results
- Parent's final `npm test` passed all five unchanged policy/type checks and62/62 tests in132.613804ms, zero failures/skips/cancellations:44 inherited EF cases,15 donor speed/lifecycle cases, one direct rate-clock case, two combined native/prepared-reuse cases. Test diff is additions-only, including the required fake-node playbackRate field; inherited assertions are unchanged.
- Both combined paths verify exactly one hash/decode across consume plus ready/stopped sibling loads, genuine original Blob bytes and caller-mutation isolation, default1x/non1x, Music-only played-node routing, media-time/stall authority, no BufferSource music fallback, duration changes, token single use, teardown and URL revocation. The intentionally unplayed original is explicitly unconnected and retired.
- Worker independently passed `npm run test:unit` (62/62), `npm run check:types` and owned diff check. Parent also passed unstaged/staged `git diff --check` and `node --check` for all three changed implementation modules.
- Native tracker rows: `accepted-native-speed`, `ef-combined-reuse`, source-only evidence; screenshots N/A. No browser or installed result is inferred.
- README documents the API, source/clock authority and normal install/self-link setup. Own lockfile changed only package-root version0.0.0→0.1.0 and MIT metadata from normal install; package.json stays byte-identical to EF (private0.1.0).
- Remaining gap: Parent's combined Root/native-browser acceptance is unrun by explicit scope, and optional `npm pack --dry-run` requires Parent's original native cache approval after the reported EROFS denial. No alternate cache or bootstrap used. No push/publication, release decision, supplier pin or unrelated Root source change.
- Commit: one local detached commit immediately following EF; resolve this plan's containing commit for its exact ID/tree. Existing branches and other worktrees remain untouched.

## First combined-test diagnosis
- Exact observed failure: first full `npm test` passed all five checks and60/62 cases; both new combined cases failed `every reused native source routes only through Music` at test line342.
- Expected behavior: each played native source routes through Music; a ready source must not play or connect merely because it was loaded.
- Execution path: prepare → consume creates native source → ready sibling load disposes that never-played source → play connects only the sibling → stop/reload/play connects the next sibling. The assertion incorrectly required a connection on every created node, including the first never-played one.
- Most likely cause: test inventory conflated created nodes with played nodes. Production connects in startPlaybackNode, not loadInternal. This is consistent with all accepted route and lifecycle tests passing.
- Alternatives: a played node missing its route would be a product defect; distinguish it by asserting nonempty Music-only connections on each played sibling, and empty/disconnected on the never-played original.
- Previous fixes: none; this was the first combined run, not a recurring product failure.
- Unknown: actual browser codec/pitch behavior remains unrun by scope.
- Minimal reproduction: consume prepared source, reselect while ready without playing it, then inspect all created media nodes.
- Proposed verification/fix: classify the known never-played original separately, retain the Music-only assertion on every connection and require nonempty connections for every played sibling. No product or inherited-test change is needed. Test worker owns that targeted correction, then rerun normal npm test.

Problem: new combined route oracle includes an intentionally unplayed node. Observed symptom: two route assertions fail. Root cause: created-versus-played inventory mismatch. Evidence: load creates native media but start connects it. Failed approaches: none. Corrective action: assert the two legitimate node states explicitly. Verification: combined default1x and speed cases plus full npm test. Related: existing audio test/native source. Remaining uncertainty: browser acceptance only.

Nonvisual source/package evidence only: screenshots not applicable. Actual browser/native codec and combined Root acceptance remain Parent-owned gaps, not acceptance inferred from fakes. No validator weakening or clock epsilon/clamp is allowed.
