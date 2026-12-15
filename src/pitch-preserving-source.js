// @ts-check

/**
 * Minimal native media surface, injectable without a DOM in source tests.
 * @typedef {Object} AudioMediaElementAdapter
 * @property {string} src Encoded local Blob URL.
 * @property {string} preload Native preload hint.
 * @property {number} currentTime Actual song position, including stalls/seeks.
 * @property {number} playbackRate Native time-stretch rate.
 * @property {boolean} [preservesPitch] Native pitch preservation support.
 * @property {boolean} paused Native pause state.
 * @property {boolean} ended Native end state.
 * @property {boolean} seeking Native seek state.
 * @property {number} readyState Native ready state.
 * @property {unknown} error Native media error, or null.
 * @property {() => Promise<void>} play Starts native playback.
 * @property {() => void} pause Pauses native playback.
 * @property {() => void} load Refreshes the encoded source.
 * @property {(name: string) => void} removeAttribute Removes the source at teardown.
 * @property {(name: string, listener: () => void) => void} addEventListener Registers a media listener.
 * @property {(name: string, listener: () => void) => void} removeEventListener Removes a media listener.
 */

/**
 * @typedef {Object} AudioMediaSourceNodeAdapter
 * @property {(destination: unknown) => void} connect Routes through the existing Music bus.
 * @property {() => void} disconnect Disconnects owned media audio.
 */

/**
 * @typedef {import('./audio-service.js').AudioBufferSourceNodeAdapter & {
 *   positionSeconds: number,
 *   advancing: boolean,
 *   syncEnded: () => void,
 *   dispose: () => void
 * }} PitchPreservingSource
 */

/**
 * Wraps one native media element and one MediaElementAudioSourceNode per song.
 * Original verified bytes stay client-side; no new acquisition or DSP dependency.
 * @param {import('./audio-service.js').AudioContextAdapter} context
 * @param {ArrayBuffer} bytes
 * @param {string | undefined} contentType
 * @param {() => AudioMediaElementAdapter | undefined} mediaFactory
 * @returns {PitchPreservingSource | undefined}
 */
export function createPitchPreservingSource(context, bytes, contentType, mediaFactory) {
  if (!context.createMediaElementSource || typeof URL.createObjectURL !== 'function') return undefined;
  const media = mediaFactory();
  if (!media) return undefined;
  const url = URL.createObjectURL(new Blob([bytes], { type: contentType ?? '' }));
  let node;
  try {
    // Do not rely on the browser's default; explicitly preserve native pitch.
    if ('preservesPitch' in media) media.preservesPitch = true;
    media.preload = 'auto';
    media.src = url;
    node = context.createMediaElementSource(media);
  } catch (error) {
    media.removeAttribute('src');
    media.load();
    URL.revokeObjectURL(url);
    throw error;
  }
  let disposed = false;
  let desiredPlaying = false;
  let waiting = true;
  let operation = 0;
  /** @type {AbortController | undefined} */
  let pending;
  const ended = () => { if (desiredPlaying && media.ended) source.onended?.(); };
  const decodeFailure = () => Object.freeze({ audioCode: 'audio_decode_failed', message: 'Native encoded audio playback failed' });
  const failed = () => source.onerror?.(decodeFailure());
  const stalled = () => { waiting = true; };
  const playing = () => { waiting = false; };
  media.addEventListener('ended', ended);
  media.addEventListener('error', failed);
  media.addEventListener('waiting', stalled);
  media.addEventListener('seeking', stalled);
  media.addEventListener('playing', playing);
  /** @type {PitchPreservingSource} */
  const source = {
    buffer: null,
    onended: null,
    onerror: null,
    playbackRate: {
      get value() { return media.playbackRate; },
      set value(rate) {
        if (rate !== 1 && (!('preservesPitch' in media) || media.preservesPitch !== true)) {
          throw Object.freeze({ audioCode: 'audio_pitch_preservation_unavailable', message: 'Native pitch-preserving playback is unavailable' });
        }
        media.playbackRate = rate;
      }
    },
    syncEnded: ended,
    get positionSeconds() { return media.currentTime; },
    get advancing() { return desiredPlaying && !media.paused && !media.seeking && !waiting && !media.ended; },
    connect(destination) { node.connect(destination); },
    disconnect() { node.disconnect(); },
    async start(_when = 0, offset = 0) {
      if (disposed) throw new Error('Native media source is disposed');
      const currentOperation = ++operation;
      pending?.abort();
      const controller = pending = new AbortController();
      desiredPlaying = true;
      waiting = true;
      try {
        await waitForMedia(() => media.readyState >= 1, 'loadedmetadata', controller.signal);
        media.currentTime = offset;
        await waitForMedia(() => !media.seeking, 'seeked', controller.signal);
        if (currentOperation !== operation) throw new DOMException('Playback superseded', 'AbortError');
        try { await media.play(); }
        catch (cause) { if (media.error) throw decodeFailure(); throw cause; }
        if (currentOperation !== operation) {
          if (!desiredPlaying) media.pause();
          throw new DOMException('Playback superseded', 'AbortError');
        }
      } finally {
        if (pending === controller) pending = undefined;
      }
    },
    stop() {
      ++operation;
      desiredPlaying = false;
      pending?.abort();
      pending = undefined;
      media.pause();
    },
    dispose() {
      if (disposed) return;
      disposed = true;
      source.stop();
      node.disconnect();
      media.removeEventListener('ended', ended);
      media.removeEventListener('error', failed);
      media.removeEventListener('waiting', stalled);
      media.removeEventListener('seeking', stalled);
      media.removeEventListener('playing', playing);
      media.removeAttribute('src');
      media.load();
      URL.revokeObjectURL(url);
    }
  };
  media.load();
  return source;

  /** @param {() => boolean} ready @param {string} event @param {AbortSignal} signal @returns {Promise<void>} */
  function waitForMedia(ready, event, signal) {
    if (signal.aborted) return Promise.reject(new DOMException('Playback superseded', 'AbortError'));
    if (media.error) return Promise.reject(decodeFailure());
    if (ready()) return Promise.resolve();
    return new Promise((resolve, reject) => {
      const cleanup = () => { media.removeEventListener(event, done); media.removeEventListener('error', fail); signal.removeEventListener('abort', abort); };
      const done = () => { if (ready()) { cleanup(); resolve(); } };
      const fail = () => { cleanup(); reject(decodeFailure()); };
      const abort = () => { cleanup(); reject(media.error ? decodeFailure() : new DOMException('Playback superseded', 'AbortError')); };
      media.addEventListener(event, done);
      media.addEventListener('error', fail);
      signal.addEventListener('abort', abort, { once: true });
      done();
    });
  }
}

/** @returns {AudioMediaElementAdapter | undefined} */
export function createBrowserMediaElement() {
  return typeof Audio === 'undefined' ? undefined : new Audio();
}
