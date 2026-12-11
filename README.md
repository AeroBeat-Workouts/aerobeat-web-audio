# aerobeat-web-audio

Per-game Web Audio playback, authoritative clock, and lifecycle service for AeroBeat Web.

## Responsibility

This package owns browser audio resources for one connected game instance:

- encoded audio fetch, byte intake, optional SHA-256 verification, and browser decode;
- private native media playback of verified original bytes with pitch-preserving speed, plus a 1x decoded-buffer fallback;
- service-owned Music and reserved future-SFX gain buses with strict bounded mix control;
- deterministic gameplay-clock snapshots based on `AudioContext.currentTime`;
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

### Playback speed

`getPlaybackRate()` defaults to `1`. `setPlaybackRate(rate)` accepts finite numbers from `0.5` through `1.5`, without coercion, preserving position and transport intent. Encoded playback uses a private Blob URL made from the original verified bytes and native media with explicit `preservesPitch = true`, routed through the Music bus. No upload, server processing, re-encoding or DSP dependency is involved. Native media `currentTime` is authoritative, including buffering and seeking stalls. Unsupported non-1x playback refuses with `audio_pitch_preservation_unavailable` before changing playback; decoded-buffer fallback is 1x only. Generated silence uses the same bounded rate-aware clock.

Private prepared-token consumption and ready/stopped exact-byte sibling re-selection retain verified encoded bytes and decoded duration without repeating fetch, verification or decode. Native playback does not retain the prepared PCM song beside its native decoder. Tokens and bytes never enter public source metadata.

### Source-bound live lead and gain

`AudioSourceDescriptorInput` accepts optional immutable `playbackTransform: { leadSeconds, gainDb }`. Lead is finite 0–10 seconds of chart time before original audio begins, **not** an audio seek. Gain is finite -30–30 **dB**, converted with `10 ** (gainDb / 20)` on a separate source gain node before the user's Music bus. User Music/SFX preferences are untouched. Nonzero gain requires native gain support. This scalar does not reproduce offline limiting and can produce peaks above full scale.

```js
await audio.load({
  id: "original-song", kind: "array-buffer", label: "Original song",
  arrayBuffer: originalBytes.buffer.slice(originalBytes.byteOffset, originalBytes.byteOffset + originalBytes.byteLength),
  expectedHash: { algorithm: "SHA-256", value: originalSha256 },
  playbackTransform: { leadSeconds: 0.5, gainDb: 3.2 }
});
await audio.play();
audio.setPlaybackRate(1.25); // existing pitch-preserving 0.5–1.5 API
```

The normalized transform is frozen at load and included in `getSource()`. Normal loading and the existing private prepared-source seam use the same descriptor; prepared reuse requires the same exact original bytes, expected hash **and transform**. Package IDs/labels may still differ between difficulties. There is no transform store or new package schema. A caller preparing generated original audio passes the helper's returned transform with that audio source on both preparation and consumption.

`getSource().durationSeconds` stays actual decoded music duration. When the decoder supplies them, `getSource().decodedFacts` holds actual `sampleRate`, `numberOfChannels` and frame `length`, retained even when prepared native playback discards its PCM. No declared container granule or caller duration replaces those facts. Clock/status duration is actual decoded duration plus lead, or the larger scoring minimum. Neither encoded bytes, hash nor decoded frames are padded, scaled or re-encoded.

Decoded-buffer playback uses native scheduled `start(when, offset)`. Pitch-preserving native media uses a disconnected one-frame AudioContext scheduler for its silent lead, then begins the original media at zero. Chart time advances from zero during the lead, freezes at its boundary while native media starts/seeks, then follows actual media time **plus lead**, including real buffering stalls. No wall timer is used. This native-media start is event-dispatched, not a sample-exact media-element start guarantee. `getStatus().nativeStartupPending` identifies only the completed lead's outstanding native metadata/seek/play handoff while the context is running. Consumers may hold gameplay advancement during that phase without changing the frozen clock's `playing: false`. The flag clears on start settlement, cancellation, pause, replacement or error; later media stalls are not startup. The public clock shape is unchanged. Pause, seek, lease/visibility changes, rate changes during the lead and source replacement cancel/recreate owned schedules. Seeking before lead schedules only the remainder; seeking after lead uses `chartTime - leadSeconds` in the original audio. Existing pitch-preserving rate bounds and honest unsupported-rate failures are unchanged.

### Clock authority

`getClockSnapshot()` is the public timing authority. For native encoded music it reads actual media time; for decoded-buffer fallback, generated silence and the silent postlude it derives position from explicit offsets and rate-adjusted `AudioContext.currentTime`. It freezes before context suspension and continues from the exact frozen position after visibility or lease resumption. By default its duration is decoded audio duration plus any source lead. For encoded audio only, `load(source, { minimumDurationSeconds })` accepts an optional finite number from 0 through 86400: the effective clock/status duration is the greater of decoded duration plus lead and the caller's minimum. `getSource().durationSeconds` remains decoded music duration; no encoded bytes, digest or actual music node are extended. A one-frame, unconnected looped silent source scheduled on the AudioContext keeps the clock playing after music ends, then stops it at the effective duration. Native playback schedules this postlude only at actual media EOF, never at an estimated deadline that could overtake a stall; its context-time duration follows the selected speed. Seeking, pausing, visibility and lease transitions recreate or retire that source; without the option playback remains unchanged. The caller must calculate any required scoring clearance—the audio service does not infer chart timing. Contexts unable to create a silent buffer reject the option before replacing a loaded source. After decoding, `ensureMinimumDurationSeconds(seconds)` accepts the same bounded number and synchronously returns the current status. It extends but never shortens the effective duration, without re-decoding, restarting the music node or changing position/playing intent; while playing, only the old silent tail is retired and rescheduled. It also works while ready or paused (including visibility/lease pauses), and after stop/rewind. It rejects an unloaded, generated-silence, failed, destroyed or naturally ended source; an already-ended clock cannot be revived by declaring a longer score deadline. Assembly can call it after selecting each variant and must do so before an earlier natural end. Wall time is not gameplay timing authority.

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
npm install
npm run testbed:link-self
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
