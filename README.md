# aerobeat-web-audio

Per-game Web Audio playback, authoritative clock, and lifecycle service for AeroBeat Web.

## Responsibility

This package owns browser audio resources for one connected game instance:

- encoded audio fetch, byte intake, optional SHA-256 verification, and browser decode;
- pitch-preserving native media playback through Web Audio, with a 1x-only decoded-buffer fallback;
- service-owned Music and reserved future-SFX gain buses with strict bounded mix control;
- authoritative song snapshots from actual native media position during music, and `AudioContext.currentTime` during silence;
- autoplay/suspended-context capability and failure truth;
- hidden-document pause/resume while retaining decoded buffers;
- media-lease participation hooks for assembly-controlled instance transfer;
- generation-safe cancellation of late fetch, decode, and resume completion;
- complete teardown of owned contexts, nodes, object URLs, abort controllers, and listeners.

It does not own gameplay judgement, chart/content policy, CV, rendering, UI, cross-instance lease arbitration, iframe policy, or third-party audio acquisition. Assembly decides which game owns the lease; gameplay consumes clock snapshots without becoming audio authority.

## Public API

`src/index.js` exports:

- `aeroAudioServiceId`;
- `createAeroWebAudioService(options)`;
- `createAudioSourceDescriptor(input)` and `audioSourceKinds`;
- `createPlaybackClock()`, `createSongTimeline()`, `secondsToBeat()`, and `beatToSeconds()`;
- strict JSDoc shapes for service options, statuses, capabilities, errors, mix values, source metadata, adapters, and timeline snapshots.

`createAeroWebAudioService()` exposes exact `getMixSnapshot()` and `setMix({ musicVolume, sfxVolume })` methods. Both values default to `0.5`, accept only finite numbers from `0` through `1`, and apply immediately without restarting playback or changing clock authority. Music sources route through the Music gain bus; the connected SFX bus is reserved for future sources. Contexts without `createGain()` retain the same private scalar API and existing direct-playback fallback while reporting `gainBuses: false` through capabilities. Mix values never enter general service status or capability telemetry; only the direct mix methods return them.

The service supports `url`, `object-url`, `blob`, `array-buffer`, and deterministic `generated-silence` sources. Loaded source metadata never exposes encoded `ArrayBuffer` or `Blob` payloads.

### Source loading

URL and object-URL inputs use CORS-mode fetch through an injectable adapter. Blob and ArrayBuffer inputs decode directly. An optional expected SHA-256 digest verifies encoded bytes before decode. The default adapter uses `@aerobeat/web-hash` in automatic native/fallback mode, including genuine non-loopback insecure HTTP where `crypto.subtle` is absent; an injected adapter still replaces it, and explicit `hashBytes: null` still disables verification. Stable failures distinguish fetch/CORS, HTTP, genuinely unavailable or failed hashing, hash mismatch, unsupported decode, decode failure, autoplay rejection, inactive lease, hidden document, cancellation, and destroyed lifecycle.

A file extension is provenance metadata, not a codec contract. In particular, `.egg` bytes are passed to `decodeAudioData`; unsupported encoding is reported as a decode failure rather than guessed from the extension.

### Clock authority

`getClockSnapshot()` is the public timing authority. During native music it reads the media element's actual `currentTime`, so a decoder/seek/buffering stall cannot advance gameplay independently of the song; `playing` is false while native media is waiting/seeking. It also returns the current `AudioContext.currentTime` as `contextTimeSeconds`. Generated silence, native post-music tails and the 1x-only decoded fallback use explicit clock offsets and `AudioContext.currentTime`. Playback freezes before owned context suspension and continues from its frozen position after visibility or lease resumption. Native media position precision and startup latency are browser-dependent, not a sample-accuracy guarantee. By default its duration is decoded audio duration. For encoded audio only, `load(source, { minimumDurationSeconds })` accepts an optional finite number from 0 through 86400: the effective clock/status duration is the greater of decoded duration and the caller's minimum. `getSource().durationSeconds` remains decoded music duration; no encoded bytes, digest or actual music node are extended. A one-frame, unconnected looped silent source scheduled on the AudioContext keeps the clock playing after music ends, then stops it at the effective duration. For native playback that tail starts only at actual media EOF, never before a possible native buffering stall. Seeking, pausing, visibility and lease transitions recreate or retire that source; without the option playback remains unchanged. The caller must calculate any required scoring clearance—the audio service does not infer chart timing. Contexts unable to create a silent buffer reject the option before replacing a loaded source. After decoding, `ensureMinimumDurationSeconds(seconds)` accepts the same bounded number and synchronously returns the current status. It extends but never shortens the effective duration, without re-decoding, restarting the music node or changing position/playing intent; while playing, only the old silent tail is retired and rescheduled. It also works while ready or paused (including visibility/lease pauses), and after stop/rewind. It rejects an unloaded, generated-silence, failed, destroyed or naturally ended source; an already-ended clock cannot be revived by declaring a longer score deadline. Assembly can call it after selecting each variant and must do so before an earlier natural end. Wall time is not gameplay timing authority.

### Playback speed

`getPlaybackRate()` returns the per-service speed, initially `1`. Synchronous `setPlaybackRate(rate)` returns the applied number. It accepts only finite numbers from `0.5` through `1.5` (inclusive), rejects nonnumbers/nonfinite values with `TypeError` and out-of-range numbers with `RangeError`, and rejects updates after destruction. Rejected values leave playback unchanged.

Every encoded source, including BeatSaver songs, uses the same original fetched/hash-verified bytes in a private local Blob URL. An `HTMLMediaElement` with explicit `preservesPitch = true` performs native time-stretching; a `MediaElementAudioSourceNode` routes it through the existing Music bus and lease. No song is uploaded, converted on a server, or stored by a backend, and there is no new DSP dependency. Browsers must permit local `blob:` media playback under their Content Security Policy.

Speed changes the native media element's `playbackRate` without restarting music or changing pitch. Pause/resume, seek, hidden-document and lease transitions retain the speed; stop rewinds without resetting it, and loading another source retains it. A new service resets to `1`. Positions, durations, beat conversion and chart timestamps remain in original song seconds. Silent scoring tails are rescheduled to the same rate-adjusted deadline; generated silence retains its rate-aware, node-free clock and duration clamp. Without native media/pitch-preservation support, non-1x encoded playback rejects with `audio_pitch_preservation_unavailable`, rather than silently playing at the wrong pitch. The decoded-buffer fallback is 1x-only.

Native seek/play readiness is awaited and cancelable by pause, stop, load, destroy, visibility or lease changes. `mediaElementFactory` is the optional deterministic-test adapter. The initial Web Audio decode still validates the source and duration; when native playback is available the full decoded PCM is then released rather than retained as a second song copy.

Quest 2 cost is an estimate, not measured evidence: codec/time-stretch work runs in the browser's native media pipeline rather than JavaScript/WASM, with one encoded Blob and native decode buffers. Initial Web Audio validation plus native decoding has transient memory/CPU cost. Device CPU, startup latency, alignment and audible quality still need actual browser/device verification. The browser regression recipe measures a genuine 440Hz WAV through an analyser at .75x/1.25x; adding that recipe does not claim it was run.

Assembly owns Pro entitlement and speed selection. This package adds no tier store, UI or chart retiming. Consumers must use `getClockSnapshot()` rather than apply speed a second time.

### Visibility and leases

- `setDocumentHidden(true|false)` pauses and conditionally resumes the prior playing intent without discarding the decoded buffer.
- `pauseForLease()` freezes playback while another game instance takes ownership.
- `activateLease()` reacquires the lease and resumes preserved intent when visible.
- `releaseLease()` pauses and clears automatic-resume intent; a naturally ended source remains truthfully `stopped` at duration while its lease is released.

The service does not discover other instances or choose the active owner.

### Ownership and reconnect

An injected `audioContext` remains caller-owned and is never closed by this package. A context created by `audioContextFactory` or the browser default is service-owned and closed by idempotent `destroy()`. Destroyed services are terminal; a reconnecting `aero-game` creates a fresh per-game service and generation.

## Adjacent Repositories

- `aerobeat-web-content` validates and resolves song/chart packages and hash expectations.
- `aerobeat-web-gameplay` consumes immutable audio-clock snapshots for deterministic judgement.
- `aerobeat-web-renderer` consumes snapshots for presentation timing.
- `aerobeat-web-ui` renders status and emits playback intent.
- `aerobeat-web-assembly` creates one audio service per game and owns cross-instance lease arbitration.

Runtime code must not import gameplay, renderer, content-authoring, UI, assembly, testbed, or sibling private source paths.

## Testing and Injection

The service accepts injected AudioContext, fetch, SHA-256, visibility, and object-URL adapters. Unit tests use deterministic fakes for load/play/pause/seek, visibility, lease transfer, autoplay rejection, CORS/HTTP/decode/hash failures, generation races, reconnect teardown, and clock continuity. Browser validation runs the package as native ESM in headless Chromium and fails on console warnings/errors.

Browser coverage runs the real default encoded-byte verifier on secure localhost and genuine non-loopback Tailscale HTTP, first requiring `crypto.subtle` to be absent in the insecure row. It verifies an exact nonzero-offset byte view, one-byte mismatch failure, explicit-null disable behavior, injected-adapter replacement semantics, and teardown without console noise.

Tests and scenes may import the package through the generated `.testbed/node_modules/@aerobeat/web-audio` self-link:

```bash
npm run testbed:link-self
```

Do not commit installed `node_modules`, generated testbed links, decoded buffers, downloaded audio, or object URLs.

## Validation

```bash
npm run check
npm test
npm run test:browser
```

`check` performs JavaScript type checking, strict JSDoc/no-escape validation, public import checks, named-component posture, and browser console-policy checks.

## Decisions

Repo-local lifecycle rationale is recorded in `docs/decisions/per-game-audio-lifecycle.md`. Public contributor documentation belongs in `aerobeat-web-docs` after integration acceptance.

## License

The code is [MIT](LICENSE), Copyright (c) 2026 Gambit Games LLC.

AeroBeat, the AeroBeat logo and AeroBeat art are trademarks of Gambit Games LLC. The open-source license covers the code only and grants no right to use the AeroBeat name or branding; forks must use a different name.
