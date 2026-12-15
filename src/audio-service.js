// @ts-check

import { sha256Hex } from "@aerobeat/web-hash";
import { createAudioSourceDescriptor } from "./audio-source.js";
import { createPitchPreservingSource, createBrowserMediaElement } from "./pitch-preserving-source.js";
/** @typedef {import('./pitch-preserving-source.js').AudioMediaElementAdapter} AudioMediaElementAdapter */
/** @typedef {import('./pitch-preserving-source.js').AudioMediaSourceNodeAdapter} AudioMediaSourceNodeAdapter */
/** @typedef {import('./pitch-preserving-source.js').PitchPreservingSource} PitchPreservingSource */
import { createPlaybackClock, normalizePosition, validatePlaybackRate } from "./playback-clock.js";

/** @typedef {import("./audio-source.js").AudioSourceDescriptorInput} AudioSourceDescriptorInput */
/** @typedef {import("./audio-source.js").AudioSourceDescriptor} AudioSourceDescriptor */
/** @typedef {import("./playback-clock.js").PlaybackClockSnapshot} PlaybackClockSnapshot */
/** @typedef {import("./playback-clock.js").PlaybackClock} PlaybackClock */

/** @typedef {"idle" | "unsupported" | "loading" | "ready" | "playing" | "paused" | "stopped" | "error" | "destroyed"} AudioServiceState */
/** @typedef {"unknown" | "allowed" | "blocked" | "unavailable"} AudioAutoplayState */
/** @typedef {"visible" | "hidden"} AudioVisibilityState */
/** @typedef {"active" | "inactive" | "released"} AudioLeaseState */
/** @typedef {"audio_fetch_failed" | "audio_fetch_http_error" | "audio_hash_unavailable" | "audio_hash_mismatch" | "audio_decode_unsupported" | "audio_decode_failed" | "audio_autoplay_blocked" | "audio_context_failed" | "audio_source_missing" | "audio_lease_inactive" | "audio_document_hidden" | "audio_operation_aborted" | "audio_destroyed" | "audio_pitch_preservation_unavailable"} AudioErrorCode */

/**
 * Bounded global mix values. SFX is reserved for future sources.
 *
 * @typedef {Object} AudioMixSnapshot
 * @property {number} musicVolume Music bus gain from zero through one.
 * @property {number} sfxVolume Future-SFX bus gain from zero through one.
 */

/**
 * @typedef {Object} AudioServiceError
 * @property {AudioErrorCode} code Stable machine-readable error code.
 * @property {string} message Human-readable diagnostic.
 */

/**
 * @typedef {Object} AudioServiceStatus
 * @property {AudioServiceState} state Current lifecycle state.
 * @property {boolean} supported Whether a Web Audio context is available.
 * @property {number} generation Current source/lifecycle generation.
 * @property {string | undefined} sourceId Loaded audio source ID.
 * @property {number} positionSeconds Current playback position.
 * @property {number | undefined} durationSeconds Loaded source duration, when known.
 * @property {string} contextState Current browser audio-context state.
 * @property {boolean} nativeStartupPending Whether a completed silent lead is awaiting its native metadata/seek/play handoff; not a later media stall.
 * @property {AudioAutoplayState} autoplayState Current autoplay/resume capability truth.
 * @property {AudioVisibilityState} visibilityState Current document visibility truth.
 * @property {AudioLeaseState} leaseState Current assembly-controlled lease state.
 * @property {AudioErrorCode | undefined} errorCode Last stable error code.
 * @property {string | undefined} errorMessage Last error diagnostic.
 */

/**
 * @typedef {Object} AudioServiceCapabilities
 * @property {boolean} webAudio Web Audio context availability.
 * @property {boolean} encodedAudioDecode Encoded byte decoding availability.
 * @property {boolean} bufferPlayback AudioBufferSource playback availability.
 * @property {boolean} urlLoading URL fetch availability.
 * @property {boolean} blobLoading Blob loading support.
 * @property {boolean} arrayBufferLoading ArrayBuffer loading support.
 * @property {boolean} hashVerification SHA-256 verification availability.
 * @property {boolean} visibilityLifecycle Visibility pause/resume support.
 * @property {boolean} leaseLifecycle Media-lease participation support.
 * @property {boolean} gainBuses Service-owned Music and future-SFX gain-bus support.
 */

/**
 * @typedef {Object} AudioOperationResult
 * @property {AudioServiceStatus} status Service status after the operation.
 * @property {AudioServiceStatus} previousStatus Service status before the operation.
 * @property {boolean} stale Whether a newer generation superseded this operation.
 */

/**
 * @typedef {Object} AudioBufferAdapter
 * @property {number} duration Decoded duration in seconds.
 * @property {number} [sampleRate] Actual decoded sample rate.
 * @property {number} [numberOfChannels] Actual decoded channel count.
 * @property {number} [length] Actual decoded frame count.
 */

/**
 * @typedef {Object} AudioBufferSourceNodeAdapter
 * @property {AudioBufferAdapter | null} buffer Decoded buffer.
 * @property {AudioParamAdapter} playbackRate Buffer playback speed.
 * @property {boolean} [loop] Whether a silent scheduling buffer loops for its explicitly bounded duration.
 * @property {(() => void) | null} onended End callback.
 * @property {(destination: unknown) => void} connect Connects to a destination.
 * @property {(when?: number, offset?: number, duration?: number) => void | Promise<void>} start Starts playback; native media may await seek/play readiness.
 * @property {((cause: unknown) => void) | null} [onerror] Native playback failure callback.
 * @property {() => void} stop Stops buffer playback.
 * @property {() => void} disconnect Disconnects the node.
 */

/**
 * @typedef {Object} AudioParamAdapter
 * @property {number} value Immediate scalar parameter value.
 */

/**
 * @typedef {Object} AudioGainNodeAdapter
 * @property {AudioParamAdapter} gain Gain scalar parameter.
 * @property {(destination: unknown) => void} connect Connects to a destination.
 * @property {() => void} disconnect Disconnects the node.
 */

/**
 * Minimal Web Audio context surface used by the service and deterministic tests.
 *
 * @typedef {Object} AudioContextAdapter
 * @property {number} currentTime Audio context time in seconds.
 * @property {string} state Browser audio context state.
 * @property {unknown} [destination] Audio destination node.
 * @property {() => Promise<void>} resume Resumes the audio context.
 * @property {() => Promise<void>} suspend Suspends the audio context.
 * @property {() => Promise<void>} close Closes the audio context.
 * @property {(bytes: ArrayBuffer) => Promise<AudioBufferAdapter>} [decodeAudioData] Decodes encoded audio bytes.
 * @property {() => AudioBufferSourceNodeAdapter} [createBufferSource] Creates a one-shot decoded-buffer source.
 * @property {(media: AudioMediaElementAdapter) => AudioMediaSourceNodeAdapter} [createMediaElementSource] Routes native pitch-preserving audio through Web Audio.
 * @property {(channels: number, length: number, sampleRate: number) => AudioBufferAdapter} [createBuffer] Creates a tiny silent tail buffer.
 * @property {number} [sampleRate] Audio context sample rate for the silent tail.
 * @property {() => AudioGainNodeAdapter} [createGain] Creates a service-owned gain bus.
 */

/**
 * @typedef {Object} AudioVisibilityTarget
 * @property {boolean} hidden Current hidden state.
 * @property {(type: "visibilitychange", listener: () => void) => void} addEventListener Registers a visibility listener.
 * @property {(type: "visibilitychange", listener: () => void) => void} removeEventListener Removes a visibility listener.
 */

/**
 * @callback AudioFetch
 * @param {string} url
 * @param {{ signal: AbortSignal, mode: "cors" }} init
 * @returns {Promise<Response>}
 */

/**
 * @callback AudioHashBytes
 * @param {ArrayBuffer} bytes
 * @param {"SHA-256"} algorithm
 * @returns {Promise<string>}
 */

/**
 * @typedef {Object} AudioLoadOptions
 * @property {AbortSignal | undefined} [signal] Optional caller cancellation signal.
 * @property {number | undefined} [minimumDurationSeconds] Optional caller-owned scoring clock minimum, finite and within 0–86400 seconds. Encoded sources only; music metadata and bytes remain unchanged.
 */

/**
 * @typedef {Object} AeroWebAudioServiceOptions
 * @property {AudioContextAdapter | undefined} [audioContext] Injected context; the service does not close externally owned contexts.
 * @property {(() => AudioContextAdapter | undefined) | undefined} [audioContextFactory] Optional owned-context factory.
 * @property {(() => AudioMediaElementAdapter | undefined) | undefined} [mediaElementFactory] Optional native media factory for deterministic tests; defaults to a private Audio element.
 * @property {AudioFetch | null | undefined} [fetch] Injected CORS fetch adapter; null explicitly disables URL loading.
 * @property {AudioHashBytes | null | undefined} [hashBytes] Injected SHA-256 adapter; null explicitly disables verification.
 * @property {AudioVisibilityTarget | undefined} [visibilityTarget] Injected document visibility target.
 * @property {((url: string) => void) | undefined} [revokeObjectURL] Injected object-URL revoker.
 * @property {boolean | undefined} [initialLeaseActive] Whether this instance initially owns the media lease.
 */

/**
 * @typedef {Object} AeroWebAudioService
 * @property {"aero.audio.clock"} serviceId Stable service ID.
 * @property {() => AudioServiceStatus} getStatus Reads current lifecycle state.
 * @property {() => AudioServiceCapabilities} getCapabilities Reads immutable capability truth.
 * @property {() => AudioSourceDescriptor | undefined} getSource Reads loaded source metadata without encoded bytes.
 * @property {() => AudioMixSnapshot} getMixSnapshot Reads immutable bounded Music/future-SFX gain values.
 * @property {(mix: AudioMixSnapshot) => AudioMixSnapshot} setMix Applies an exact bounded Music/future-SFX mix without restarting playback.
 * @property {() => number} getPlaybackRate Reads playback speed (default one).
 * @property {(rate: number) => number} setPlaybackRate Applies a finite speed from 0.5 through 1.5, preserving song position.
 * @property {(source: AudioSourceDescriptorInput, options?: AudioLoadOptions) => Promise<AudioOperationResult>} load Loads and decodes a source.
 * @property {(seconds: number) => AudioServiceStatus} ensureMinimumDurationSeconds Extends an already-decoded encoded source's clock duration, preserving transport intent and music playback.
 * @property {() => Promise<AudioOperationResult>} play Starts or resumes playback.
 * @property {() => Promise<AudioOperationResult>} pause Pauses playback.
 * @property {() => Promise<AudioOperationResult>} stop Stops playback and rewinds to zero.
 * @property {(positionSeconds: number) => Promise<AudioOperationResult>} seek Moves playback to a timeline position.
 * @property {(hidden: boolean) => Promise<AudioOperationResult>} setDocumentHidden Applies visibility pause/resume policy.
 * @property {() => Promise<AudioOperationResult>} activateLease Activates or reacquires this instance's media lease.
 * @property {() => Promise<AudioOperationResult>} pauseForLease Pauses while another game instance takes the lease.
 * @property {() => Promise<AudioOperationResult>} releaseLease Releases the lease and clears automatic-resume intent.
 * @property {() => PlaybackClockSnapshot} getClockSnapshot Reads authoritative clock state.
 * @property {() => Promise<AudioOperationResult>} destroy Idempotently tears down owned resources.
 */

/**
 * Creates a reconnectable per-game Web Audio service. Destroyed services are
 * terminal; reconnecting an `aero-game` creates a fresh service generation.
 *
 * @param {AeroWebAudioServiceOptions} [options]
 * @returns {AeroWebAudioService}
 */
export function createAeroWebAudioService(options = {}) {
  const injectedContext = options.audioContext;
  const contextFactory = options.audioContextFactory ?? createBrowserAudioContext;
  const audioContext = injectedContext ?? contextFactory();
  const ownsAudioContext = !injectedContext && Boolean(audioContext);
  const fetchAudio = options.fetch === undefined ? createBrowserFetch() : options.fetch;
  const hashBytes = options.hashBytes === undefined ? createBrowserHashBytes() : options.hashBytes;
  const visibilityTarget = options.visibilityTarget ?? createBrowserVisibilityTarget();
  const revokeObjectURL = options.revokeObjectURL ?? createBrowserObjectUrlRevoker();

  /** @type {AudioSourceDescriptor | undefined} */
  let source;
  /** @type {AudioBufferAdapter | undefined} */
  let decodedBuffer;
  /** @type {AudioBufferSourceNodeAdapter | undefined} */
  let playbackNode;
  /** @type {PitchPreservingSource | undefined} */
  let pitchSource;
  /** @type {AudioBufferSourceNodeAdapter | undefined} */
  let tailNode;
  /** @type {number | undefined} */
  let minimumDurationSeconds;
  /** @type {number | undefined} */
  let playbackDurationSeconds;
  /** @type {PlaybackClock} */
  let clock = createPlaybackClock();
  /** @type {AudioServiceState} */
  let state = audioContext ? "idle" : "unsupported";
  /** @type {AudioAutoplayState} */
  let autoplayState = audioContext ? "unknown" : "unavailable";
  /** @type {AudioVisibilityState} */
  let visibilityState = visibilityTarget?.hidden ? "hidden" : "visible";
  /** @type {AudioLeaseState} */
  let leaseState = options.initialLeaseActive === false ? "inactive" : "active";
  /** @type {AudioServiceError | undefined} */
  let error = audioContext ? undefined : createError("audio_context_failed", "Web Audio API unavailable in this browser context");
  let generation = 0;
  let operationId = 0;
  let destroyed = false;
  let resumeAfterVisibility = false;
  let resumeAfterLease = false;
  /** @type {AbortController | undefined} */
  let loadController;
  /** @type {string | undefined} */
  let ownedObjectUrl;
  let playbackRate = 1;
  /** @type {AudioGainNodeAdapter | undefined} */
  let sourceGainNode;
  /** @type {AudioBufferSourceNodeAdapter | undefined} */
  let leadNode;
  let pendingNativeLeadStart = false;
  let musicVolume = 0.5;
  let sfxVolume = 0.5;
  /** @type {AudioGainNodeAdapter | undefined} */
  let musicGainNode;
  /** @type {AudioGainNodeAdapter | undefined} */
  let sfxGainNode;
  const gainBusesReady = initializeGainBuses();
  // One next-source slot, retained after consumption only for ready/stopped sibling
  // re-selection. Neither tokens nor decoded buffers enter the public contract.
  /** @type {{ token: object, descriptor: AudioSourceDescriptor, bytes: ArrayBuffer | undefined, buffer: AudioBufferAdapter | undefined, controller: AbortController, cleanup: () => void, consumed: boolean } | undefined} */
  let nextSource;

  const visibilityListener = () => {
    void setDocumentHidden(Boolean(visibilityTarget?.hidden));
  };
  visibilityTarget?.addEventListener("visibilitychange", visibilityListener);

  const capabilities = Object.freeze({
    webAudio: Boolean(audioContext),
    encodedAudioDecode: Boolean(audioContext?.decodeAudioData),
    bufferPlayback: Boolean(audioContext?.createBufferSource),
    urlLoading: Boolean(fetchAudio),
    blobLoading: typeof Blob !== "undefined",
    arrayBufferLoading: typeof ArrayBuffer !== "undefined",
    hashVerification: Boolean(hashBytes),
    visibilityLifecycle: true,
    leaseLifecycle: true,
    gainBuses: gainBusesReady
  });

  const service = {
    serviceId: /** @type {const} */ ("aero.audio.clock"),
    getStatus,
    getCapabilities() {
      return capabilities;
    },
    getSource() {
      return source ? cloneSourceDescriptor(source) : undefined;
    },
    getMixSnapshot,
    setMix,
    getPlaybackRate() {
      return playbackRate;
    },
    setPlaybackRate,
    load,
    ensureMinimumDurationSeconds,
    play,
    pause,
    stop,
    seek,
    setDocumentHidden,
    activateLease,
    pauseForLease,
    releaseLease,
    getClockSnapshot() {
      return clockSnapshot();
    },
    destroy
  };
  Object.defineProperty(service, Symbol.for("aerobeat.web-audio.internal-next-source"), {
    value: Object.freeze({ prepare: prepareNextSource, consume: consumeNextSource, clear: clearNextSource }),
    enumerable: false
  });
  return Object.freeze(service);

  function clearNextSource() {
    const previous = nextSource;
    nextSource = undefined;
    previous?.controller.abort();
    previous?.cleanup();
  }

  /**
   * @param {AudioSourceDescriptorInput} input
   * @param {{ signal?: AbortSignal }} [prepareOptions]
   * @returns {Promise<object>}
   */
  async function prepareNextSource(input, prepareOptions = {}) {
    clearNextSource();
    if (destroyed || !audioContext) throw createAudioFailure(destroyed ? "audio_destroyed" : "audio_context_failed", "Audio preparation unavailable");
    const descriptor = createAudioSourceDescriptor(input);
    if (descriptor.kind !== "array-buffer") throw new TypeError("Next-source preparation requires final encoded array-buffer bytes");
    const linked = createLinkedAbortController(prepareOptions.signal);
    const slot = { token: Object.freeze({}), descriptor, bytes: /** @type {ArrayBuffer | undefined} */ (undefined), buffer: /** @type {AudioBufferAdapter | undefined} */ (undefined), controller: linked.controller, cleanup: linked.cleanup, consumed: false };
    nextSource = slot;
    const invalidate = () => { if (nextSource === slot) clearNextSource(); };
    linked.controller.signal.addEventListener("abort", invalidate, { once: true });
    slot.cleanup = () => {
      linked.controller.signal.removeEventListener("abort", invalidate);
      linked.cleanup();
    };
    try {
      slot.bytes = await resolveEncodedBytes(input, descriptor, linked.controller.signal);
      slot.buffer = await decodeEncodedBytes(slot.bytes, descriptor, linked.controller.signal);
      throwIfAborted(linked.controller.signal);
      if (nextSource !== slot) throw createAbortFailure();
      return slot.token;
    } catch (cause) {
      if (nextSource === slot) clearNextSource();
      throw cause;
    }
  }

  /**
   * IDs and labels belong to validated packages, not encoded-audio identity.
   * Exact bytes AND the normalized hash expectation must match the owned slot.
   * @param {AudioSourceDescriptorInput} input
   * @param {AudioSourceDescriptor} descriptor
   * @returns {boolean}
   */
  function matchesNextSource(input, descriptor) {
    const slot = nextSource;
    if (!slot?.bytes || !slot.buffer || slot.controller.signal.aborted || descriptor.kind !== "array-buffer" || !input.arrayBuffer) return false;
    if (descriptor.expectedHash?.value !== slot.descriptor.expectedHash?.value) return false;
    if (descriptor.playbackTransform?.leadSeconds !== slot.descriptor.playbackTransform?.leadSeconds
      || descriptor.playbackTransform?.gainDb !== slot.descriptor.playbackTransform?.gainDb) return false;
    const bytes = new Uint8Array(input.arrayBuffer);
    const owned = new Uint8Array(slot.bytes);
    if (bytes.length !== owned.length) return false;
    for (let index = 0; index < bytes.length; index += 1) {
      if (bytes[index] !== owned[index]) return false;
    }
    return true;
  }

  /**
   * @param {unknown} token
   * @param {AudioSourceDescriptorInput} input
   * @param {AudioLoadOptions} [loadOptions]
   * @returns {Promise<AudioOperationResult | null>}
   */
  async function consumeNextSource(token, input, loadOptions = {}) {
    // A speculative or premature consumer must not interrupt current playback
    // or retire the next slot. Activation belongs after the transport stops.
    if (state === "playing" || state === "paused") return null;
    const slot = nextSource;
    if (!slot || slot.consumed || slot.token !== token || destroyed) return null;
    if (loadOptions.signal?.aborted) { clearNextSource(); return null; }
    let descriptor;
    try { descriptor = createAudioSourceDescriptor(input); } catch { clearNextSource(); return null; }
    if (!matchesNextSource(input, descriptor)) { clearNextSource(); return null; }
    slot.consumed = true;
    return loadInternal(input, loadOptions, slot.buffer, slot.bytes);
  }

  /** @returns {PlaybackClockSnapshot} */
  function clockSnapshot() {
    const now = contextTime();
    if (leadNode && state === "playing") {
      const position = Math.min(clock.snapshot(now).positionSeconds, source?.playbackTransform?.leadSeconds ?? 0);
      clock.seek(position, now);
      const snapshot = clock.snapshot(now);
      return Object.freeze({ ...snapshot, playing: snapshot.playing && position < (source?.playbackTransform?.leadSeconds ?? 0) });
    }
    if (pendingNativeLeadStart && state === "playing") {
      clock.seek(source?.playbackTransform?.leadSeconds ?? 0, now);
      return Object.freeze({ ...clock.snapshot(now), playing: false });
    }
    if (pitchSource && playbackNode === pitchSource && state === "playing") {
      // The native ended flag can precede its queued event. Settle that same
      // owned end (including any scoring tail) before publishing a stopped clock.
      pitchSource.syncEnded();
      if (playbackNode !== pitchSource) return clock.snapshot(contextTime());
      // Native media owns audible position during decoding/seek/buffering stalls.
      // The media element and decoded buffer can disagree at the last packet.
      // Never advance into the scoring tail before onended hands it the clock.
      const musicPosition = Math.min(pitchSource.positionSeconds, decodedBuffer?.duration ?? Infinity);
      clock.seek(musicPosition + (source?.playbackTransform?.leadSeconds ?? 0), now);
      const snapshot = clock.snapshot(now);
      return Object.freeze({ ...snapshot, playing: snapshot.playing && pitchSource.advancing && audioContext?.state === "running" });
    }
    return clock.snapshot(now);
  }

  /** @returns {AudioServiceStatus} */
  function getStatus() {
    const snapshot = clockSnapshot();
    return Object.freeze({
      state,
      supported: Boolean(audioContext),
      generation,
      sourceId: source?.id,
      positionSeconds: snapshot.positionSeconds,
      durationSeconds: snapshot.durationSeconds,
      contextState: audioContext?.state ?? "unavailable",
      // Transport intent is distinct from clock advancement. Only the owned
      // lead handoff may defer a consumer's stopped-clock guard; never buffering
      // after native start, a suspended context, or an explicit pause.
      nativeStartupPending: state === "playing" && audioContext?.state === "running" && !snapshot.playing
        && (pendingNativeLeadStart || Boolean(leadNode && snapshot.positionSeconds >= (source?.playbackTransform?.leadSeconds ?? 0))),
      autoplayState,
      visibilityState,
      leaseState,
      errorCode: error?.code,
      errorMessage: error?.message
    });
  }

  /** @returns {AudioMixSnapshot} */
  function getMixSnapshot() {
    return Object.freeze({ musicVolume, sfxVolume });
  }

  /**
   * @param {AudioMixSnapshot} mix
   * @returns {AudioMixSnapshot}
   */
  function setMix(mix) {
    const normalized = normalizeAudioMix(mix);
    if (destroyed) {
      throw new Error("Audio service is destroyed");
    }
    musicVolume = normalized.musicVolume;
    sfxVolume = normalized.sfxVolume;
    applyMixToGainBuses();
    return getMixSnapshot();
  }

  /**
   * @param {number} rate
   * @returns {number}
   */
  function setPlaybackRate(rate) {
    const nextRate = validatePlaybackRate(rate);
    if (destroyed) throw new Error("Audio service is destroyed");
    if (nextRate === playbackRate) return playbackRate;
    // Refuse unsupported native speed before touching the clock or transport.
    if (!pitchSource && source && state !== "loading" && source.kind !== "generated-silence" && nextRate !== 1) {
      throw createAudioFailure("audio_pitch_preservation_unavailable", "Native pitch-preserving playback is unavailable");
    }
    if (pitchSource) pitchSource.playbackRate.value = nextRate;
    const now = contextTime();
    const position = clockSnapshot().positionSeconds;
    try {
      if (playbackNode && playbackNode !== pitchSource) playbackNode.playbackRate.value = nextRate;
      clock.setPlaybackRate(nextRate, now);
      playbackRate = nextRate;
      if (state === "playing") {
        if (playbackDurationSeconds !== undefined && position >= playbackDurationSeconds) {
          stopPlaybackNode();
          finishNaturalPlayback(playbackDurationSeconds);
        } else if (leadNode) {
          startPlaybackNode(position, generation);
        } else {
          stopTailNode();
          startTailNode(position, generation);
        }
      }
    } catch (cause) {
      // Never leave an advancing clock behind a failed audio update/schedule.
      clock.pause(now);
      stopPlaybackNode();
      const failure = normalizeFailure(cause, false);
      setTerminalError(failure.code, failure.message);
      throw cause;
    }
    return playbackRate;
  }

  /**
   * @param {AudioSourceDescriptorInput} sourceInput
   * @param {AudioLoadOptions} [loadOptions]
   * @returns {Promise<AudioOperationResult>}
   */
  async function load(sourceInput, loadOptions = {}) {
    // Only a buffer originating in private preparation can survive this exact,
    // ready/stopped re-selection. Playing/paused and unrelated loads remain ordinary.
    if (!audioContext || destroyed) {
      clearNextSource();
      return loadInternal(sourceInput, loadOptions);
    }
    const descriptor = createAudioSourceDescriptor(sourceInput);
    const reusable = (state === "ready" || state === "stopped") && nextSource?.consumed && decodedBuffer === nextSource.buffer && matchesNextSource(sourceInput, descriptor)
      ? nextSource.buffer : undefined;
    if (!reusable) clearNextSource();
    return loadInternal(sourceInput, loadOptions, reusable, reusable ? nextSource?.bytes : undefined);
  }

  /**
   * @param {AudioSourceDescriptorInput} sourceInput
   * @param {AudioLoadOptions} loadOptions
   * @param {AudioBufferAdapter | undefined} [preparedBuffer]
   * @param {ArrayBuffer | undefined} [preparedBytes] Verified original bytes owned by the matched private preparation slot.
   * @returns {Promise<AudioOperationResult>}
   */
  async function loadInternal(sourceInput, loadOptions, preparedBuffer, preparedBytes) {
    const previousStatus = getStatus();
    if (!audioContext || destroyed) {
      setTerminalError(destroyed ? "audio_destroyed" : "audio_context_failed", destroyed ? "Audio service is destroyed" : "Web Audio API unavailable in this browser context");
      return result(previousStatus, false);
    }

    const descriptor = createAudioSourceDescriptor(sourceInput);
    if (descriptor.playbackTransform?.gainDb && !gainBusesReady) {
      throw new TypeError("Source gain requires native AudioContext gain support");
    }
    const requestedMinimum = validateMinimumDuration(loadOptions.minimumDurationSeconds);
    if (requestedMinimum !== undefined && descriptor.kind === "generated-silence") {
      throw new TypeError("minimumDurationSeconds applies only to encoded audio sources");
    }
    if (requestedMinimum !== undefined && (!audioContext.createBuffer || !audioContext.createBufferSource)) {
      throw new TypeError("minimumDurationSeconds requires AudioContext buffer creation and playback");
    }
    const currentGeneration = ++generation;
    ++operationId;
    loadController?.abort();
    const linked = createLinkedAbortController(loadOptions.signal);
    loadController = linked.controller;
    stopPlaybackNode();
    pitchSource?.dispose();
    pitchSource = undefined;
    revokeOwnedObjectUrl();
    decodedBuffer = undefined;
    minimumDurationSeconds = requestedMinimum;
    playbackDurationSeconds = descriptor.durationSeconds;
    source = descriptor;
    ownedObjectUrl = descriptor.kind === "object-url" && descriptor.ownsObjectUrl ? descriptor.url : undefined;
    clock = createPlaybackClock({ durationSeconds: descriptor.durationSeconds, playbackRate });
    state = "loading";
    error = undefined;

    try {
      if (descriptor.kind === "generated-silence") {
        state = "ready";
        return result(previousStatus, false);
      }
      const bytes = preparedBytes ?? await resolveEncodedBytes(sourceInput, descriptor, linked.controller.signal);
      const nextBuffer = preparedBuffer ?? await decodeEncodedBytes(bytes, descriptor, linked.controller.signal);
      if (isGenerationStale(currentGeneration)) {
        return result(previousStatus, true);
      }
      throwIfAborted(linked.controller.signal);
      pitchSource = createPitchPreservingSource(audioContext, bytes, descriptor.contentType, options.mediaElementFactory ?? createBrowserMediaElement);
      if (pitchSource) pitchSource.playbackRate.value = playbackRate;
      else if (playbackRate !== 1) throw createAudioFailure("audio_pitch_preservation_unavailable", "Native pitch-preserving playback is unavailable");
      // Native media owns its decoder. Do not retain a second full PCM song.
      decodedBuffer = pitchSource ? { duration: nextBuffer.duration, sampleRate: nextBuffer.sampleRate, numberOfChannels: nextBuffer.numberOfChannels, length: nextBuffer.length } : nextBuffer;
      // Keep the prepared identity reusable without retaining its full PCM song
      // beside the native decoder. Original verified bytes stay in the slot.
      if (pitchSource && preparedBuffer && nextSource?.buffer === preparedBuffer) {
        nextSource.buffer = decodedBuffer;
      }
      source = Object.freeze({
        ...descriptor,
        durationSeconds: normalizeDecodedDuration(nextBuffer.duration, descriptor.durationSeconds),
        ...(nextBuffer.sampleRate !== undefined && nextBuffer.numberOfChannels !== undefined && nextBuffer.length !== undefined
          ? { decodedFacts: Object.freeze({ sampleRate: nextBuffer.sampleRate, numberOfChannels: nextBuffer.numberOfChannels, length: nextBuffer.length }) } : {})
      });
      playbackDurationSeconds = Math.max((source.durationSeconds ?? 0) + (source.playbackTransform?.leadSeconds ?? 0), minimumDurationSeconds ?? 0);
      clock = createPlaybackClock({ durationSeconds: playbackDurationSeconds, playbackRate });
      state = "ready";
      error = undefined;
      return result(previousStatus, false);
    } catch (cause) {
      if (isGenerationStale(currentGeneration)) {
        return result(previousStatus, true);
      }
      pitchSource?.dispose();
      pitchSource = undefined;
      const failure = normalizeFailure(cause, linked.controller.signal.aborted);
      setTerminalError(failure.code, failure.message);
      return result(previousStatus, false);
    } finally {
      linked.cleanup();
      if (loadController === linked.controller) {
        loadController = undefined;
      }
    }
  }

  /**
   * @param {number} seconds
   * @returns {AudioServiceStatus}
   */
  function ensureMinimumDurationSeconds(seconds) {
    const requestedMinimum = validateMinimumDuration(seconds);
    if (requestedMinimum === undefined) {
      throw new TypeError("minimumDurationSeconds must be supplied");
    }
    if (destroyed || !source || source.kind === "generated-silence" || !decodedBuffer || state === "loading" || state === "error") {
      throw new Error("A decoded encoded audio source must be loaded before extending its clock");
    }
    if (!audioContext?.createBuffer || !audioContext.createBufferSource) {
      throw new TypeError("minimumDurationSeconds requires AudioContext buffer creation and playback");
    }
    if (requestedMinimum <= (playbackDurationSeconds ?? 0)) return getStatus();
    const position = clockSnapshot().positionSeconds;
    if (state === "stopped" && position >= (playbackDurationSeconds ?? 0) && position > 0) {
      throw new Error("Cannot extend a naturally ended audio source; the scoring clock has stopped");
    }
    if (state === "playing") {
      // The old onended must be retired before replacing its schedule; keep the
      // music node and playback clock untouched, including when music has ended.
      stopTailNode();
      minimumDurationSeconds = requestedMinimum;
      playbackDurationSeconds = requestedMinimum;
      clock.extendDuration(requestedMinimum);
      try {
        startTailNode(position, generation);
      } catch (cause) {
        clock.pause(contextTime());
        stopPlaybackNode();
        const failure = normalizeFailure(cause, false);
        setTerminalError(failure.code, failure.message);
      }
    } else {
      minimumDurationSeconds = requestedMinimum;
      playbackDurationSeconds = requestedMinimum;
      clock.extendDuration(requestedMinimum);
    }
    return getStatus();
  }

  /** @returns {Promise<AudioOperationResult>} */
  async function play() {
    const previousStatus = getStatus();
    return playFromIntent(previousStatus);
  }

  /**
   * @param {AudioServiceStatus} previousStatus
   * @returns {Promise<AudioOperationResult>}
   */
  async function playFromIntent(previousStatus) {
    if (!audioContext || destroyed) {
      setTerminalError(destroyed ? "audio_destroyed" : "audio_context_failed", destroyed ? "Audio service is destroyed" : "Web Audio API unavailable in this browser context");
      return result(previousStatus, false);
    }
    if (!source || state === "loading") {
      setTerminalError("audio_source_missing", state === "loading" ? "Audio source is still loading" : "No audio source loaded");
      return result(previousStatus, false);
    }
    if (!hasPlayableSource()) {
      if (state !== "error" || !error) {
        setTerminalError("audio_source_missing", "The audio source has not decoded into a playable buffer");
      }
      return result(previousStatus, false);
    }
    if (leaseState !== "active") {
      setTerminalError("audio_lease_inactive", "This game instance does not own the audio lease");
      return result(previousStatus, false);
    }
    if (visibilityState === "hidden") {
      setTerminalError("audio_document_hidden", "Audio playback is paused while the document is hidden");
      return result(previousStatus, false);
    }

    const currentOperation = ++operationId;
    const currentGeneration = generation;
    try {
      await audioContext.resume();
      if (isStale(currentGeneration, currentOperation)) {
        await suspendAfterStaleResume();
        return result(previousStatus, true);
      }
      if (audioContext.state === "suspended") {
        throw createAudioFailure("audio_autoplay_blocked", "Browser autoplay policy kept the AudioContext suspended");
      }
      autoplayState = "allowed";
      error = undefined;
      let snapshot = clockSnapshot();
      if (playbackDurationSeconds !== undefined && snapshot.positionSeconds >= playbackDurationSeconds) {
        clock.seek(0, contextTime());
        snapshot = clockSnapshot();
      }
      await startPlaybackNode(snapshot.positionSeconds, currentGeneration);
      if (isStale(currentGeneration, currentOperation)) {
        await suspendAfterStaleResume();
        return result(previousStatus, true);
      }
      startTailNode(snapshot.positionSeconds, currentGeneration);
      clock.start(contextTime());
      state = "playing";
      resumeAfterLease = false;
      resumeAfterVisibility = false;
      return result(previousStatus, false);
    } catch (cause) {
      if (isStale(currentGeneration, currentOperation)) {
        return result(previousStatus, true);
      }
      const failure = normalizePlayFailure(cause);
      autoplayState = failure.code === "audio_autoplay_blocked" ? "blocked" : autoplayState;
      clock.pause(contextTime());
      stopPlaybackNode();
      setTerminalError(failure.code, failure.message);
      if (audioContext.state !== "closed" && audioContext.state !== "suspended") {
        try {
          await audioContext.suspend();
        } catch {
          // The original play failure remains the actionable diagnostic.
        }
      }
      if (isStale(currentGeneration, currentOperation)) {
        await restoreAfterStaleSuspend();
        return result(previousStatus, true);
      }
      return result(previousStatus, false);
    }
  }

  /** @returns {boolean} */
  function hasPlayableSource() {
    return Boolean(source && (source.kind === "generated-silence" || decodedBuffer));
  }

  /** @returns {Promise<AudioOperationResult>} */
  async function pause() {
    const previousStatus = getStatus();
    await pauseInternal("paused");
    resumeAfterLease = false;
    resumeAfterVisibility = false;
    return result(previousStatus, false);
  }

  /**
   * @param {AudioServiceState} nextState
   * @returns {Promise<void>}
   */
  async function pauseInternal(nextState) {
    const currentOperation = ++operationId;
    const currentGeneration = generation;
    if (!audioContext || destroyed) {
      return;
    }
    const preserveLoadFailure = state === "error" && !hasPlayableSource();
    clockSnapshot();
    clock.pause(contextTime());
    stopPlaybackNode();
    if (!preserveLoadFailure) {
      state = source ? nextState : "idle";
      error = undefined;
    }
    if (audioContext.state !== "closed") {
      try {
        await audioContext.suspend();
      } catch (cause) {
        if (!isStale(currentGeneration, currentOperation)) {
          setTerminalError("audio_context_failed", `AudioContext suspend failed${diagnosticSuffix(cause)}`);
        }
        return;
      }
    }
    if (isStale(currentGeneration, currentOperation)) {
      await restoreAfterStaleSuspend();
    }
  }

  /** @returns {Promise<AudioOperationResult>} */
  async function stop() {
    const previousStatus = getStatus();
    const currentOperation = ++operationId;
    const currentGeneration = generation;
    const preserveLoadFailure = state === "error" && !hasPlayableSource();
    clock.stop();
    stopPlaybackNode();
    if (!preserveLoadFailure) {
      state = source ? "stopped" : audioContext ? "idle" : "unsupported";
      error = undefined;
    }
    resumeAfterLease = false;
    resumeAfterVisibility = false;
    if (audioContext && !destroyed && audioContext.state !== "closed") {
      try {
        await audioContext.suspend();
      } catch (cause) {
        if (!isStale(currentGeneration, currentOperation)) {
          setTerminalError("audio_context_failed", `AudioContext suspend failed${diagnosticSuffix(cause)}`);
        }
        return result(previousStatus, isStale(currentGeneration, currentOperation));
      }
    }
    if (isStale(currentGeneration, currentOperation)) {
      await restoreAfterStaleSuspend();
      return result(previousStatus, true);
    }
    return result(previousStatus, false);
  }

  /**
   * @param {number} positionSeconds
   * @returns {Promise<AudioOperationResult>}
   */
  async function seek(positionSeconds) {
    const previousStatus = getStatus();
    if (destroyed) {
      setTerminalError("audio_destroyed", "Audio service is destroyed");
      return result(previousStatus, false);
    }
    if (!source || !hasPlayableSource()) {
      if (state !== "error" || !error) {
        setTerminalError("audio_source_missing", source ? "The audio source has not decoded into a seekable buffer" : "No audio source loaded");
      }
      return result(previousStatus, false);
    }
    const wasPlaying = state === "playing";
    const safePosition = normalizePosition(positionSeconds, playbackDurationSeconds);
    const currentOperation = ++operationId;
    const currentGeneration = generation;
    stopPlaybackNode();
    clock.pause(contextTime());
    clock.seek(safePosition, contextTime());
    state = "paused";
    if (wasPlaying && playbackDurationSeconds !== undefined && safePosition >= playbackDurationSeconds) {
      finishNaturalPlayback(playbackDurationSeconds);
      return result(previousStatus, false);
    }
    if (wasPlaying && audioContext) {
      try {
        await startPlaybackNode(safePosition, currentGeneration);
        if (isStale(currentGeneration, currentOperation)) return result(previousStatus, true);
        startTailNode(safePosition, generation);
        clock.start(contextTime());
        state = "playing";
      } catch (cause) {
        if (isStale(currentGeneration, currentOperation)) return result(previousStatus, true);
        stopPlaybackNode();
        const failure = normalizeFailure(cause, false);
        setTerminalError(failure.code, failure.message);
        return result(previousStatus, false);
      }
    } else if (source) {
      state = "paused";
    }
    error = undefined;
    return result(previousStatus, false);
  }

  /**
   * @param {boolean} hidden
   * @returns {Promise<AudioOperationResult>}
   */
  async function setDocumentHidden(hidden) {
    const previousStatus = getStatus();
    const nextVisibility = hidden ? "hidden" : "visible";
    if (visibilityState === nextVisibility || destroyed) {
      return result(previousStatus, false);
    }
    visibilityState = nextVisibility;
    if (hidden) {
      resumeAfterVisibility = state === "playing";
      await pauseInternal(source ? "paused" : "idle");
      return result(previousStatus, false);
    }
    if (resumeAfterVisibility && leaseState === "active") {
      resumeAfterVisibility = false;
      return playFromIntent(previousStatus);
    }
    return result(previousStatus, false);
  }

  /** @returns {Promise<AudioOperationResult>} */
  async function activateLease() {
    const previousStatus = getStatus();
    if (destroyed) {
      setTerminalError("audio_destroyed", "Audio service is destroyed");
      return result(previousStatus, false);
    }
    leaseState = "active";
    if (resumeAfterLease && visibilityState === "visible") {
      resumeAfterLease = false;
      return playFromIntent(previousStatus);
    }
    error = undefined;
    return result(previousStatus, false);
  }

  /** @returns {Promise<AudioOperationResult>} */
  async function pauseForLease() {
    const previousStatus = getStatus();
    if (destroyed) {
      return result(previousStatus, false);
    }
    resumeAfterLease = state === "playing";
    leaseState = "inactive";
    await pauseInternal(state === "stopped" ? "stopped" : source ? "paused" : "idle");
    return result(previousStatus, false);
  }

  /** @returns {Promise<AudioOperationResult>} */
  async function releaseLease() {
    const previousStatus = getStatus();
    if (destroyed) {
      return result(previousStatus, false);
    }
    leaseState = "released";
    resumeAfterLease = false;
    await pauseInternal(state === "stopped" ? "stopped" : source ? "paused" : "idle");
    return result(previousStatus, false);
  }

  /** @returns {Promise<AudioOperationResult>} */
  async function destroy() {
    const previousStatus = getStatus();
    if (destroyed) {
      return result(previousStatus, false);
    }
    destroyed = true;
    clearNextSource();
    ++generation;
    ++operationId;
    loadController?.abort();
    loadController = undefined;
    visibilityTarget?.removeEventListener("visibilitychange", visibilityListener);
    stopPlaybackNode();
    pitchSource?.dispose();
    pitchSource = undefined;
    disconnectGainBuses();
    revokeOwnedObjectUrl();
    decodedBuffer = undefined;
    minimumDurationSeconds = undefined;
    playbackDurationSeconds = undefined;
    source = undefined;
    clock.stop();
    leaseState = "released";
    resumeAfterLease = false;
    resumeAfterVisibility = false;
    state = "destroyed";
    error = undefined;
    if (audioContext && ownsAudioContext && audioContext.state !== "closed") {
      try {
        await audioContext.close();
      } catch (cause) {
        error = createError("audio_context_failed", `Owned AudioContext close failed${diagnosticSuffix(cause)}`);
      }
    }
    return result(previousStatus, false);
  }

  /**
   * @param {AudioSourceDescriptorInput} input
   * @param {AudioSourceDescriptor} descriptor
   * @param {AbortSignal} signal
   * @returns {Promise<ArrayBuffer>}
   */
  async function resolveEncodedBytes(input, descriptor, signal) {
    if (signal.aborted) {
      throw createAbortFailure();
    }
    if (descriptor.kind === "array-buffer" && input.arrayBuffer) {
      return input.arrayBuffer.slice(0);
    }
    if (descriptor.kind === "blob" && input.blob) {
      return input.blob.arrayBuffer();
    }
    if ((descriptor.kind === "url" || descriptor.kind === "object-url") && descriptor.url) {
      if (!fetchAudio) {
        throw createAudioFailure("audio_fetch_failed", "No browser fetch implementation is available for URL audio");
      }
      let response;
      try {
        response = await fetchAudio(descriptor.url, { signal, mode: "cors" });
      } catch (cause) {
        if (signal.aborted) {
          throw createAbortFailure();
        }
        throw createAudioFailure("audio_fetch_failed", `Audio fetch failed; verify HTTPS and CORS access${diagnosticSuffix(cause)}`);
      }
      if (!response.ok) {
        throw createAudioFailure("audio_fetch_http_error", `Audio fetch failed with HTTP ${response.status}`);
      }
      try {
        return await response.arrayBuffer();
      } catch (cause) {
        throw createAudioFailure("audio_fetch_failed", `Audio response bytes could not be read${diagnosticSuffix(cause)}`);
      }
    }
    throw createAudioFailure("audio_source_missing", "Audio source does not contain encoded bytes");
  }

  /**
   * Shared ordinary-load and preparation checks against final encoded bytes.
   * @param {ArrayBuffer} bytes
   * @param {AudioSourceDescriptor} descriptor
   * @param {AbortSignal} signal
   * @returns {Promise<AudioBufferAdapter>}
   */
  async function decodeEncodedBytes(bytes, descriptor, signal) {
    throwIfAborted(signal);
    await verifyExpectedHash(bytes, descriptor);
    throwIfAborted(signal);
    if (!audioContext?.decodeAudioData) {
      throw createAudioFailure("audio_decode_unsupported", "This Web Audio context cannot decode encoded audio bytes");
    }
    let buffer;
    try {
      buffer = await audioContext.decodeAudioData(bytes.slice(0));
    } catch (cause) {
      throw createAudioFailure("audio_decode_failed", `Browser audio decode failed; file extensions such as .egg do not guarantee codec support${diagnosticSuffix(cause)}`);
    }
    throwIfAborted(signal);
    return buffer;
  }

  /**
   * @param {ArrayBuffer} bytes
   * @param {AudioSourceDescriptor} descriptor
   * @returns {Promise<void>}
   */
  async function verifyExpectedHash(bytes, descriptor) {
    if (!descriptor.expectedHash) {
      return;
    }
    if (!hashBytes) {
      throw createAudioFailure("audio_hash_unavailable", "SHA-256 verification is unavailable in this browser context");
    }
    let actual;
    try {
      actual = (await hashBytes(bytes, descriptor.expectedHash.algorithm)).toLowerCase();
    } catch (cause) {
      throw createAudioFailure("audio_hash_unavailable", `SHA-256 verification failed in this browser context${diagnosticSuffix(cause)}`);
    }
    if (actual !== descriptor.expectedHash.value) {
      throw createAudioFailure("audio_hash_mismatch", `Audio SHA-256 mismatch: expected ${descriptor.expectedHash.value}, received ${actual}`);
    }
  }

  /**
   * @param {number} offsetSeconds
   * @param {number} nodeGeneration
   */
  function startPlaybackNode(offsetSeconds, nodeGeneration) {
    stopPlaybackNode();
    const leadSeconds = source?.playbackTransform?.leadSeconds ?? 0;
    const audioOffsetSeconds = Math.max(0, offsetSeconds - leadSeconds);
    const delaySeconds = Math.max(0, leadSeconds - offsetSeconds) / playbackRate;
    if (!decodedBuffer || !audioContext || (!pitchSource && !audioContext.createBufferSource) || audioOffsetSeconds >= decodedBuffer.duration) return;
    const nodeOperation = operationId;
    let node;
    try {
      node = pitchSource ?? audioContext.createBufferSource?.();
      if (!node) throw new Error("Audio source unavailable");
    } catch (cause) {
      throw createAudioFailure("audio_context_failed", `Audio source node could not be created${diagnosticSuffix(cause)}`);
    }
    playbackNode = node;
    if (!pitchSource) node.buffer = decodedBuffer;
    node.onended = () => {
      if (node !== playbackNode || nodeGeneration !== generation || nodeOperation !== operationId || state !== "playing") return;
      playbackNode = undefined;
      node.onended = null;
      disconnectPlaybackNode(node);
      disconnectGainNode(sourceGainNode);
      sourceGainNode = undefined;
      const musicEnd = (decodedBuffer?.duration ?? 0) + leadSeconds;
      if (node === pitchSource) {
        // Only begin the silent postlude after real native EOF, not an estimate
        // made before a possible decoder/buffering stall.
        clock.seek(musicEnd, contextTime());
        try { startTailNode(musicEnd, nodeGeneration); }
        catch (cause) {
          clock.pause(contextTime());
          const failure = normalizeFailure(cause, false);
          setTerminalError(failure.code, failure.message);
          return;
        }
      }
      if (!tailNode) finishNaturalPlayback(musicEnd);
    };
    if (node === pitchSource) node.onerror = () => {
      if (node !== playbackNode || nodeGeneration !== generation || nodeOperation !== operationId) return;
      clockSnapshot();
      clock.pause(contextTime());
      stopPlaybackNode();
      setTerminalError("audio_decode_failed", "Native encoded audio playback failed");
    };
    try {
      if (!pitchSource && playbackRate !== 1) throw createAudioFailure("audio_pitch_preservation_unavailable", "Native pitch-preserving playback is unavailable");
      node.playbackRate.value = playbackRate;
      const playbackDestination = musicGainNode ?? audioContext.destination;
      const gainDb = source?.playbackTransform?.gainDb ?? 0;
      if (gainDb !== 0) {
        if (!audioContext.createGain || playbackDestination === undefined) throw new Error("Native source gain unavailable");
        sourceGainNode = audioContext.createGain();
        sourceGainNode.gain.value = 10 ** (gainDb / 20);
        sourceGainNode.connect(playbackDestination);
        node.connect(sourceGainNode);
      } else if (playbackDestination !== undefined) node.connect(playbackDestination);
      if (node === pitchSource && delaySeconds > 0) {
        if (!audioContext.createBuffer || !audioContext.createBufferSource) throw new Error("Native lead scheduling unavailable");
        const countdown = audioContext.createBufferSource();
        leadNode = countdown;
        countdown.buffer = audioContext.createBuffer(1, 1, audioContext.sampleRate ?? 48000);
        countdown.loop = true;
        countdown.onended = () => {
          if (leadNode !== countdown || node !== playbackNode || nodeGeneration !== generation || nodeOperation !== operationId || state !== "playing") return;
          leadNode = undefined;
          countdown.onended = null;
          disconnectPlaybackNode(countdown);
          clock.seek(leadSeconds, contextTime());
          pendingNativeLeadStart = true;
          // A disconnected native one-frame scheduler owns the silent lead. The
          // media decoder starts only at its native end; no wall-clock timer.
          void Promise.resolve().then(() => {
            if (node !== playbackNode || nodeGeneration !== generation || nodeOperation !== operationId || state !== "playing") return;
            return node.start(0, 0);
          }).then(() => {
            if (node === playbackNode && nodeGeneration === generation && nodeOperation === operationId) pendingNativeLeadStart = false;
          }).catch((cause) => {
            if (node !== playbackNode || nodeGeneration !== generation || nodeOperation !== operationId) return;
            clockSnapshot();
            clock.pause(contextTime());
            stopPlaybackNode();
            const failure = normalizePlayFailure(cause);
            autoplayState = failure.code === "audio_autoplay_blocked" ? "blocked" : autoplayState;
            setTerminalError(failure.code, failure.message);
          });
        };
        countdown.start(contextTime(), 0, delaySeconds);
        return;
      }
      const starting = node.start(delaySeconds > 0 ? contextTime() + delaySeconds : 0, audioOffsetSeconds);
      if (starting) return starting.catch((cause) => {
        if (nodeOperation === operationId && nodeGeneration === generation && node === playbackNode) {
          stopPlaybackNode();
        }
        throw cause;
      });
    } catch (cause) {
      stopPlaybackNode();
      if (isAudioFailure(cause)) throw cause;
      throw createAudioFailure("audio_context_failed", `Audio source node could not start${diagnosticSuffix(cause)}`);
    }
  }

  /**
   * A one-frame silent buffer schedules an exact AudioContext-time end without
   * copying the decoded music or using a wall timer. It is deliberately never
   * connected to the music bus or destination.
   * @param {number} offsetSeconds
   * @param {number} nodeGeneration
   */
  function startTailNode(offsetSeconds, nodeGeneration) {
    if (pitchSource && playbackNode === pitchSource) return;
    const musicEnd = (decodedBuffer?.duration ?? 0) + (source?.playbackTransform?.leadSeconds ?? 0);
    if (!audioContext?.createBuffer || !audioContext.createBufferSource || !decodedBuffer || minimumDurationSeconds === undefined || minimumDurationSeconds <= musicEnd || offsetSeconds >= (playbackDurationSeconds ?? 0)) {
      return;
    }
    const sampleRate = audioContext.sampleRate ?? 48000;
    const startTime = contextTime();
    const tailStart = startTime + Math.max(0, musicEnd - offsetSeconds) / playbackRate;
    const tailDuration = ((playbackDurationSeconds ?? 0) - Math.max(musicEnd, offsetSeconds)) / playbackRate;
    /** @type {AudioBufferSourceNodeAdapter | undefined} */
    let node;
    try {
      node = audioContext.createBufferSource();
      tailNode = node;
      node.buffer = audioContext.createBuffer(1, 1, sampleRate);
      node.onended = () => {
        if (node !== tailNode || nodeGeneration !== generation || state !== "playing") return;
        tailNode = undefined;
        node.onended = null;
        disconnectPlaybackNode(node);
        if (playbackNode) {
          const music = playbackNode;
          playbackNode = undefined;
          music.onended = null;
          stopAndDisconnectPlaybackNode(music);
        }
        disconnectGainNode(sourceGainNode);
        sourceGainNode = undefined;
        finishNaturalPlayback(playbackDurationSeconds ?? 0);
      };
      // The silent scheduler stays at rate one; convert song seconds to
      // context seconds so its end matches the rate-adjusted song deadline.
      // A one-frame buffer cannot sustain that duration on its own: loop only
      // this disconnected silent source, never the actual music source.
      node.loop = true;
      node.start(tailStart, 0, tailDuration);
    } catch (cause) {
      if (node) {
        tailNode = undefined;
        node.onended = null;
        stopAndDisconnectPlaybackNode(node);
      }
      throw createAudioFailure("audio_context_failed", `Silent clock tail could not start${diagnosticSuffix(cause)}`);
    }
  }

  /** @param {number} endSeconds */
  function finishNaturalPlayback(endSeconds) {
    clock.seek(endSeconds, contextTime());
    clock.pause(contextTime());
    state = "stopped";
  }

  function stopPlaybackNode() {
    pendingNativeLeadStart = false;
    const countdown = leadNode;
    leadNode = undefined;
    if (countdown) {
      countdown.onended = null;
      stopAndDisconnectPlaybackNode(countdown);
    }
    const node = playbackNode;
    playbackNode = undefined;
    if (node) {
      node.onended = null;
      stopAndDisconnectPlaybackNode(node);
    }
    disconnectGainNode(sourceGainNode);
    sourceGainNode = undefined;
    stopTailNode();
  }

  function stopTailNode() {
    const tail = tailNode;
    tailNode = undefined;
    if (tail) {
      tail.onended = null;
      stopAndDisconnectPlaybackNode(tail);
    }
  }

  /** @param {AudioBufferSourceNodeAdapter} node */
  function stopAndDisconnectPlaybackNode(node) {
    try {
      node.stop();
    } catch {
      // A source that never started or already ended is still safe to disconnect.
    }
    disconnectPlaybackNode(node);
  }

  /** @param {AudioBufferSourceNodeAdapter} node */
  function disconnectPlaybackNode(node) {
    try {
      node.disconnect();
    } catch {
      // Disconnect is idempotent across supported browser adapters.
    }
  }

  /** @returns {boolean} */
  function initializeGainBuses() {
    if (!audioContext?.createGain || audioContext.destination === undefined) {
      return false;
    }
    /** @type {AudioGainNodeAdapter | undefined} */
    let nextMusic;
    /** @type {AudioGainNodeAdapter | undefined} */
    let nextSfx;
    try {
      nextMusic = audioContext.createGain();
      nextSfx = audioContext.createGain();
      nextMusic.gain.value = musicVolume;
      nextSfx.gain.value = sfxVolume;
      nextMusic.connect(audioContext.destination);
      nextSfx.connect(audioContext.destination);
      musicGainNode = nextMusic;
      sfxGainNode = nextSfx;
      return true;
    } catch {
      disconnectGainNode(nextMusic);
      disconnectGainNode(nextSfx);
      musicGainNode = undefined;
      sfxGainNode = undefined;
      return false;
    }
  }

  function applyMixToGainBuses() {
    if (musicGainNode) musicGainNode.gain.value = musicVolume;
    if (sfxGainNode) sfxGainNode.gain.value = sfxVolume;
  }

  function disconnectGainBuses() {
    disconnectGainNode(musicGainNode);
    disconnectGainNode(sfxGainNode);
    musicGainNode = undefined;
    sfxGainNode = undefined;
  }

  /** @param {AudioGainNodeAdapter | undefined} node */
  function disconnectGainNode(node) {
    if (!node) return;
    try {
      node.disconnect();
    } catch {
      // Service-owned gain teardown is idempotent across browser adapters.
    }
  }

  function revokeOwnedObjectUrl() {
    if (ownedObjectUrl && revokeObjectURL) {
      revokeObjectURL(ownedObjectUrl);
    }
    ownedObjectUrl = undefined;
  }

  /**
   * @param {number} currentGeneration
   * @param {number} currentOperation
   * @returns {boolean}
   */
  function isStale(currentGeneration, currentOperation) {
    return isGenerationStale(currentGeneration) || operationId !== currentOperation;
  }

  /** @param {number} currentGeneration @returns {boolean} */
  function isGenerationStale(currentGeneration) {
    return destroyed || generation !== currentGeneration;
  }

  /** @param {AbortSignal} signal */
  function throwIfAborted(signal) {
    if (signal.aborted) {
      throw createAbortFailure();
    }
  }

  /**
   * A browser resume promise may settle after pause, load, or lease intent has
   * superseded it. Re-suspend only when no newer operation is playing.
   *
   * @returns {Promise<void>}
   */
  async function suspendAfterStaleResume() {
    if (destroyed || state === "playing" || !audioContext || audioContext.state === "closed" || audioContext.state === "suspended") {
      return;
    }
    try {
      await audioContext.suspend();
    } catch {
      // A newer lifecycle operation owns any subsequent context diagnostic.
    }
  }

  /**
   * A stale suspend may settle after a newer play intent has already started.
   * Restore the context only while that newer intent remains current.
   *
   * @returns {Promise<void>}
   */
  async function restoreAfterStaleSuspend() {
    if (destroyed || state !== "playing" || !audioContext || audioContext.state === "closed" || audioContext.state === "running") {
      return;
    }
    const restoreGeneration = generation;
    const restoreOperation = operationId;
    try {
      await audioContext.resume();
    } catch (cause) {
      if (!isStale(restoreGeneration, restoreOperation) && state === "playing") {
        clock.pause(contextTime());
        stopPlaybackNode();
        setTerminalError("audio_context_failed", `AudioContext resume after stale suspend failed${diagnosticSuffix(cause)}`);
      }
    }
  }

  /** @returns {number} */
  function contextTime() {
    return audioContext && Number.isFinite(audioContext.currentTime) ? Math.max(0, audioContext.currentTime) : 0;
  }

  /**
   * @param {AudioServiceStatus} previousStatus
   * @param {boolean} stale
   * @returns {AudioOperationResult}
   */
  function result(previousStatus, stale) {
    return Object.freeze({ previousStatus, status: getStatus(), stale });
  }

  /**
   * @param {AudioErrorCode} code
   * @param {string} message
   */
  function setTerminalError(code, message) {
    error = createError(code, message);
    state = destroyed ? "destroyed" : audioContext ? "error" : "unsupported";
  }
}

/**
 * @param {AudioErrorCode} code
 * @param {string} message
 * @returns {AudioServiceError}
 */
function createError(code, message) {
  return Object.freeze({ code, message });
}

/**
 * @param {unknown} value
 * @returns {number | undefined}
 */
function validateMinimumDuration(value) {
  if (value === undefined) return undefined;
  if (typeof value !== "number" || !Number.isFinite(value)) {
    throw new TypeError("minimumDurationSeconds must be a finite number");
  }
  if (value < 0 || value > 86400) {
    throw new RangeError("minimumDurationSeconds must be between 0 and 86400 seconds");
  }
  return value;
}

/**
 * @param {unknown} value
 * @returns {AudioMixSnapshot}
 */
function normalizeAudioMix(value) {
  if (typeof value !== "object" || value === null || Array.isArray(value)) {
    throw new TypeError("Audio mix must be a plain object with exactly musicVolume and sfxVolume");
  }
  const prototype = Object.getPrototypeOf(value);
  if (prototype !== Object.prototype && prototype !== null) {
    throw new TypeError("Audio mix must be a plain or null-prototype object");
  }
  const keys = Reflect.ownKeys(value);
  if (keys.length !== 2 || !keys.includes("musicVolume") || !keys.includes("sfxVolume")) {
    throw new TypeError("Audio mix must contain exactly musicVolume and sfxVolume");
  }
  const musicDescriptor = Object.getOwnPropertyDescriptor(value, "musicVolume");
  const sfxDescriptor = Object.getOwnPropertyDescriptor(value, "sfxVolume");
  if (!musicDescriptor?.enumerable || !("value" in musicDescriptor) || !sfxDescriptor?.enumerable || !("value" in sfxDescriptor)) {
    throw new TypeError("Audio mix volumes must be own enumerable data values");
  }
  const musicVolume = musicDescriptor.value;
  const sfxVolume = sfxDescriptor.value;
  if (typeof musicVolume !== "number" || !Number.isFinite(musicVolume) || typeof sfxVolume !== "number" || !Number.isFinite(sfxVolume)) {
    throw new TypeError("Audio mix volumes must be finite numbers");
  }
  if (musicVolume < 0 || musicVolume > 1 || sfxVolume < 0 || sfxVolume > 1) {
    throw new RangeError("Audio mix volumes must be within zero and one inclusive");
  }
  return Object.freeze({ musicVolume, sfxVolume });
}

/**
 * @typedef {Object} AudioFailure
 * @property {AudioErrorCode} audioCode
 * @property {string} message
 */

/**
 * @param {AudioErrorCode} code
 * @param {string} message
 * @returns {AudioFailure}
 */
function createAudioFailure(code, message) {
  return Object.freeze({ audioCode: code, message });
}

/** @returns {AudioFailure} */
function createAbortFailure() {
  return createAudioFailure("audio_operation_aborted", "Audio operation was aborted");
}

/**
 * @param {unknown} cause
 * @param {boolean} aborted
 * @returns {AudioServiceError}
 */
function normalizeFailure(cause, aborted) {
  if (aborted) {
    return createError("audio_operation_aborted", "Audio operation was aborted");
  }
  if (isAudioFailure(cause)) {
    return createError(cause.audioCode, cause.message);
  }
  return createError("audio_context_failed", `Audio operation failed${diagnosticSuffix(cause)}`);
}

/**
 * @param {unknown} cause
 * @returns {AudioServiceError}
 */
function normalizePlayFailure(cause) {
  if (isAudioFailure(cause)) {
    return createError(cause.audioCode, cause.message);
  }
  return createError("audio_autoplay_blocked", `Browser rejected AudioContext resume/playback${diagnosticSuffix(cause)}`);
}

/**
 * @param {unknown} value
 * @returns {value is AudioFailure}
 */
function isAudioFailure(value) {
  return typeof value === "object" && value !== null && "audioCode" in value && "message" in value;
}

/**
 * @param {unknown} cause
 * @returns {string}
 */
function diagnosticSuffix(cause) {
  return cause instanceof Error && cause.message ? `: ${cause.message}` : "";
}

/**
 * @param {number} decodedDuration
 * @param {number | undefined} fallback
 * @returns {number | undefined}
 */
function normalizeDecodedDuration(decodedDuration, fallback) {
  return Number.isFinite(decodedDuration) && decodedDuration >= 0 ? decodedDuration : fallback;
}

/**
 * @param {AudioSourceDescriptor} descriptor
 * @returns {AudioSourceDescriptor}
 */
function cloneSourceDescriptor(descriptor) {
  return Object.freeze({
    id: descriptor.id,
    kind: descriptor.kind,
    label: descriptor.label,
    durationSeconds: descriptor.durationSeconds,
    url: descriptor.url,
    contentType: descriptor.contentType,
    expectedHash: descriptor.expectedHash ? Object.freeze({ ...descriptor.expectedHash }) : undefined,
    playbackTransform: descriptor.playbackTransform,
    ...(descriptor.decodedFacts ? { decodedFacts: descriptor.decodedFacts } : {}),
    ownsObjectUrl: descriptor.ownsObjectUrl
  });
}

/**
 * @param {AbortSignal | undefined} signal
 * @returns {{ controller: AbortController, cleanup: () => void }}
 */
function createLinkedAbortController(signal) {
  const controller = new AbortController();
  const abort = () => controller.abort();
  if (signal?.aborted) {
    controller.abort();
  } else {
    signal?.addEventListener("abort", abort, { once: true });
  }
  return {
    controller,
    cleanup() {
      signal?.removeEventListener("abort", abort);
    }
  };
}

/** @returns {AudioContextAdapter | undefined} */
function createBrowserAudioContext() {
  const browserGlobal = /** @type {typeof globalThis & { webkitAudioContext?: typeof AudioContext }} */ (globalThis);
  const AudioContextConstructor = globalThis.AudioContext ?? browserGlobal.webkitAudioContext;
  if (!AudioContextConstructor) {
    return undefined;
  }
  return /** @type {AudioContextAdapter} */ (/** @type {unknown} */ (new AudioContextConstructor()));
}

/** @returns {AudioFetch | undefined} */
function createBrowserFetch() {
  if (typeof globalThis.fetch !== "function") {
    return undefined;
  }
  return (url, init) => globalThis.fetch(url, init);
}

/** @returns {AudioHashBytes} */
function createBrowserHashBytes() {
  return async (bytes, algorithm) => {
    if (algorithm !== "SHA-256") throw new TypeError("Only SHA-256 audio integrity expectations are supported");
    return sha256Hex(bytes);
  };
}

/** @returns {AudioVisibilityTarget | undefined} */
function createBrowserVisibilityTarget() {
  return typeof document === "undefined" ? undefined : document;
}

/** @returns {((url: string) => void) | undefined} */
function createBrowserObjectUrlRevoker() {
  return typeof URL.revokeObjectURL === "function" ? url => URL.revokeObjectURL(url) : undefined;
}
