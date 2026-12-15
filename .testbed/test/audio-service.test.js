// @ts-check

import assert from "node:assert/strict";
import test from "node:test";
import { resolveObjectURL } from "node:buffer";

import {
  aeroAudioServiceId,
  audioSourceKinds,
  beatToSeconds,
  createAeroWebAudioService,
  createAudioSourceDescriptor,
  createPlaybackClock,
  createSongTimeline,
  secondsToBeat
} from "@aerobeat/web-audio";

const SHA_256_A = "a".repeat(64);
const SHA_256_B = "b".repeat(64);

/**
 * Test-only view of the private seam; deliberately absent from public types.
 * @typedef {Object} NextSourcePreparation
 * @property {(input: import("@aerobeat/web-audio").AudioSourceDescriptorInput, options?: {signal?: AbortSignal}) => Promise<object>} prepare
 * @property {(token: unknown, input: import("@aerobeat/web-audio").AudioSourceDescriptorInput, options?: import("@aerobeat/web-audio").AudioLoadOptions) => Promise<import("@aerobeat/web-audio").AudioOperationResult | null>} consume
 * @property {() => void} clear
 */

/** @param {import("@aerobeat/web-audio").AeroWebAudioService} service @returns {NextSourcePreparation} */
function nextSourcePreparation(service) {
  const descriptor = Object.getOwnPropertyDescriptor(service, Symbol.for("aerobeat.web-audio.internal-next-source"));
  assert.equal(descriptor?.enumerable, false);
  return descriptor?.value;
}

test("private preparation leaves playing source, node, clock, lease and status untouched; consume once uses current minimum", async () => {
  const audioContext = createFakeAudioContext({ decodedDurationSeconds: 30 });
  const service = createAeroWebAudioService({ audioContext });
  const preparation = nextSourcePreparation(service);
  await service.load(createArrayBufferSource("current"));
  await service.play();
  audioContext.advance(4);
  const before = service.getStatus();
  const source = service.getSource();
  const clock = service.getClockSnapshot();
  const node = audioContext.createdNodes[0];
  const next = createArrayBufferSource("next");
  const token = await preparation.prepare(next);
  assert.deepEqual(service.getStatus(), before);
  assert.deepEqual(service.getSource(), source);
  assert.deepEqual(service.getClockSnapshot(), clock);
  assert.equal(audioContext.createdNodes.length, 1);
  assert.equal(node?.stopped, false);
  assert.deepEqual(Object.keys(token), []);
  const abortedAttempt = new AbortController();
  abortedAttempt.abort();
  assert.equal(await preparation.consume(token, next, { signal: abortedAttempt.signal }), null);
  assert.deepEqual(service.getStatus(), before, "premature consume while playing leaves all transport status unchanged");
  assert.deepEqual(service.getSource(), source);
  assert.deepEqual(service.getClockSnapshot(), clock);
  assert.equal(audioContext.createdNodes.length, 1);
  assert.equal(node?.stopped, false);
  assert.equal(node?.disconnected, false);
  await service.pause();
  const pausedStatus = service.getStatus();
  const pausedClock = service.getClockSnapshot();
  assert.equal(await preparation.consume(token, next), null);
  assert.deepEqual(service.getStatus(), pausedStatus, "paused consume cannot replace transport or consume preparation");
  assert.deepEqual(service.getClockSnapshot(), pausedClock);
  assert.deepEqual(service.getSource(), source);
  assert.equal(audioContext.createdNodes.length, 1);
  await service.stop();
  const consumed = await preparation.consume(token, next, { minimumDurationSeconds: 45 });
  assert.equal(consumed?.status.state, "ready");
  assert.equal(consumed?.previousStatus.state, "stopped");
  assert.equal(consumed?.status.generation, before.generation + 1);
  assert.equal(service.getSource()?.durationSeconds, 30);
  assert.equal(service.getClockSnapshot().durationSeconds, 45);
  assert.equal(service.getClockSnapshot().positionSeconds, 0);
  assert.equal(audioContext.decodeCalls, 2, "only current load plus private preparation decode");
  assert.equal(await preparation.consume(token, next), null);
  await service.play();
  assert.equal(audioContext.createdNodes.length, 3, "ordinary music plus silent minimum-duration tail");
  await service.destroy();
});

test("consumed preparation retains exactly its buffer for ready/stopped sibling relabel, never running swaps or unrelated loads", async () => {
  const audioContext = createFakeAudioContext();
  const service = createAeroWebAudioService({ audioContext });
  const preparation = nextSourcePreparation(service);
  const first = createArrayBufferSource("package-a");
  const token = await preparation.prepare(first);
  await preparation.consume(token, first);
  assert.equal(service.getStatus().state, "ready");
  await service.load(createArrayBufferSource("ready-sibling"), { minimumDurationSeconds: 20 });
  assert.equal(service.getSource()?.id, "ready-sibling");
  assert.equal(service.getStatus().durationSeconds, 30);
  assert.equal(audioContext.decodeCalls, 1, "late adaptive sibling before first playback reuses preparation without an explicit stop");
  assert.equal(audioContext.createdNodes.length, 0);
  await service.play();
  const buffer = audioContext.createdNodes[0]?.buffer;
  await service.stop();
  const sibling = createArrayBufferSource("package-b");
  await service.load(sibling, { minimumDurationSeconds: 51 });
  assert.equal(service.getSource()?.id, "package-b");
  assert.equal(service.getStatus().durationSeconds, 51);
  assert.equal(audioContext.decodeCalls, 1);
  await service.play();
  assert.equal(audioContext.createdNodes[1]?.buffer, buffer);
  await service.load(createArrayBufferSource("running-reselection"));
  assert.equal(audioContext.decodeCalls, 2, "running swap is always an ordinary load");
  await service.stop();
  await service.load(sibling);
  assert.equal(audioContext.decodeCalls, 3, "ordinary load retired the slot");
  await service.destroy();
});

test("paused sibling reload remains ordinary and retires prepared-buffer reuse", async () => {
  const context = createFakeAudioContext();
  const service = createAeroWebAudioService({ audioContext: context });
  const preparation = nextSourcePreparation(service);
  const input = createArrayBufferSource("first");
  const token = await preparation.prepare(input);
  await preparation.consume(token, input);
  await service.play();
  const firstBuffer = context.createdNodes[0]?.buffer;
  await service.pause();
  await service.load(createArrayBufferSource("paused-sibling"));
  assert.equal(context.decodeCalls, 2);
  await service.play();
  assert.notEqual(context.createdNodes[1]?.buffer, firstBuffer);
  await service.stop();
  await service.load(input);
  assert.equal(context.decodeCalls, 3, "paused reload retired the consumed slot");
  await service.destroy();
});

test("preparation hashes and decodes owned final encoded bytes, never a caller buffer", async () => {
  const context = createFakeAudioContext();
  const decoded = { duration: 17 };
  /** @type {number[][]} */
  const decodeInputs = [];
  context.decodeAudioData = async bytes => { decodeInputs.push([...new Uint8Array(bytes)]); return decoded; };
  const service = createAeroWebAudioService({ audioContext: context });
  const preparation = nextSourcePreparation(service);
  const input = { ...createArrayBufferSource("final"), expectedHash: { algorithm: /** @type {const} */ ("SHA-256"), value: "039058c6f2c0cb492c533b0a4d14ef77cc0f78abccced5287d84a1a2011cfb81" } };
  const token = await preparation.prepare(input);
  assert.deepEqual(decodeInputs, [[1, 2, 3]]);
  if (input.arrayBuffer) new Uint8Array(input.arrayBuffer)[0] = 9;
  assert.equal(await preparation.consume(token, input), null, "mutating original bytes cannot change the owned verified identity");
  const failed = await service.load(input);
  assert.equal(failed.status.errorCode, "audio_hash_mismatch");
  assert.equal(decodeInputs.length, 1);
  await service.destroy();
});

test("private matching binds normalized expected hash AND exact bytes, not IDs or hash labels alone", async () => {
  const audioContext = createFakeAudioContext();
  let hashCalls = 0;
  const service = createAeroWebAudioService({ audioContext, hashBytes: async () => { hashCalls += 1; return SHA_256_A; } });
  const preparation = nextSourcePreparation(service);
  const first = { ...createArrayBufferSource("a"), expectedHash: { algorithm: /** @type {const} */ ("SHA-256"), value: SHA_256_A.toUpperCase() } };
  const token = await preparation.prepare(first);
  const sibling = { ...createArrayBufferSource("b"), expectedHash: { algorithm: /** @type {const} */ ("SHA-256"), value: SHA_256_A } };
  assert.equal((await preparation.consume(token, sibling))?.status.state, "ready");
  assert.equal(hashCalls, 1);
  await service.stop();
  await service.load({ ...sibling, arrayBuffer: new Uint8Array([1, 2, 4]).buffer });
  assert.equal(audioContext.decodeCalls, 2, "same hash label with different bytes cannot reuse buffer");
  const nextToken = await preparation.prepare(first);
  assert.equal(await preparation.consume(nextToken, { ...sibling, expectedHash: { algorithm: "SHA-256", value: SHA_256_B } }), null);
  const mismatch = await service.load({ ...sibling, expectedHash: { algorithm: "SHA-256", value: SHA_256_B } });
  assert.equal(mismatch.status.errorCode, "audio_hash_mismatch");
  await service.destroy();
});

test("stale, foreign, cleared, aborted and mismatched tokens return null and ordinary load remains available", async () => {
  const audioContext = createFakeAudioContext();
  const service = createAeroWebAudioService({ audioContext });
  const preparation = nextSourcePreparation(service);
  const input = createArrayBufferSource("next");
  const old = await preparation.prepare(input);
  const current = await preparation.prepare(input);
  assert.equal(await preparation.consume(old, input), null);
  assert.equal(await preparation.consume({}, input), null);
  assert.equal((await preparation.consume(current, input))?.status.state, "ready", "foreign token cannot steal current slot");
  const cleared = await preparation.prepare(input);
  preparation.clear();
  assert.equal(await preparation.consume(cleared, input), null);
  const controller = new AbortController();
  const aborted = await preparation.prepare(input, { signal: controller.signal });
  controller.abort();
  assert.equal(await preparation.consume(aborted, input), null);
  await assert.rejects(preparation.prepare(input, { signal: controller.signal }), { audioCode: "audio_operation_aborted" });
  const abortedConsume = await preparation.prepare(input);
  assert.equal(await preparation.consume(abortedConsume, input, { signal: controller.signal }), null);
  assert.equal(await preparation.consume(abortedConsume, input), null, "aborted consumption invalidates its preparation");
  const mismatch = await preparation.prepare(input);
  assert.equal(await preparation.consume(mismatch, { ...input, arrayBuffer: new Uint8Array([4]).buffer }), null);
  assert.equal((await service.load(input)).status.state, "ready");
  const invalidated = await preparation.prepare(input);
  await service.load(createArrayBufferSource("ordinary"));
  assert.equal(await preparation.consume(invalidated, input), null);
  await service.destroy();
});

test("hash/decode preparation failures and abort/destroy during decode never change active playback", async () => {
  const audioContext = createFakeAudioContext();
  const service = createAeroWebAudioService({ audioContext, hashBytes: async () => SHA_256_A });
  await service.load(createArrayBufferSource("current"));
  await service.play();
  const before = service.getStatus();
  const preparation = nextSourcePreparation(service);
  await assert.rejects(preparation.prepare({ ...createArrayBufferSource("bad"), expectedHash: { algorithm: "SHA-256", value: SHA_256_B } }), { audioCode: "audio_hash_mismatch" });
  assert.deepEqual(service.getStatus(), before);
  assert.equal(audioContext.decodeCalls, 1, "failed hash never decodes");
  const decode = audioContext.decodeAudioData;
  audioContext.decodeAudioData = async () => { throw new Error("unsupported codec"); };
  await assert.rejects(preparation.prepare(createArrayBufferSource("bad-codec")), { audioCode: "audio_decode_failed" });
  assert.deepEqual(service.getStatus(), before);
  audioContext.decodeAudioData = decode;
  await service.destroy();
  const deferred = createDeferredDecode();
  const context = createFakeAudioContext({ decodeDeferred: deferred });
  const pendingService = createAeroWebAudioService({ audioContext: context });
  const pendingPreparation = nextSourcePreparation(pendingService);
  const pending = pendingPreparation.prepare(createArrayBufferSource("pending"));
  const rejected = assert.rejects(pending, { audioCode: "audio_operation_aborted" });
  await new Promise(resolve => setImmediate(resolve));
  assert.equal(context.decodeCalls, 1, "destroy while the real service awaits decode");
  await pendingService.destroy();
  deferred.resolve({ duration: 30 });
  await rejected;
  assert.equal(pendingService.getStatus().state, "destroyed");
  assert.equal(await pendingPreparation.consume({}, createArrayBufferSource("pending")), null);
  await assert.rejects(pendingPreparation.prepare(createArrayBufferSource("pending")));
});

test("abort or replacement while preparation decode is pending retires only the old slot", async () => {
  for (const action of ["abort", "replace", "ordinary-load"]) {
    const context = createFakeAudioContext();
    const service = createAeroWebAudioService({ audioContext: context });
    const preparation = nextSourcePreparation(service);
    await service.load(createArrayBufferSource("current"));
    await service.play();
    const before = service.getStatus();
    const decode = context.decodeAudioData;
    const deferred = createDeferredDecode();
    context.decodeAudioData = async () => deferred.promise;
    const controller = new AbortController();
    const pending = preparation.prepare(createArrayBufferSource("old"), { signal: controller.signal });
    const rejected = assert.rejects(pending, { audioCode: "audio_operation_aborted" });
    await new Promise(resolve => setImmediate(resolve));
    context.decodeAudioData = decode;
    let replacement;
    if (action === "abort") controller.abort();
    else if (action === "replace") replacement = await preparation.prepare(createArrayBufferSource("replacement"));
    else await service.load(createArrayBufferSource("ordinary"));
    deferred.resolve({ duration: 99 });
    await rejected;
    if (action !== "ordinary-load") assert.deepEqual(service.getStatus(), before);
    if (replacement) {
      await service.stop();
      assert.equal((await preparation.consume(replacement, createArrayBufferSource("replacement")))?.status.durationSeconds, 30, "old completion cannot clear or replace the newer buffer");
    }
    await service.destroy();
  }
});

for (const changeSpeed of [false, true]) {
  test(`native prepared-token consume and ready/stopped encoded sibling reuse retain original bytes and media authority (${changeSpeed ? "speed changes" : "default 1x"})`, async () => {
    let hashCalls = 0;
    const { context, media, mediaNodes, service } = createNativeAudioFixture({ decodedDurationSeconds: 30 }, {
      hashBytes: async bytes => {
        hashCalls += 1;
        assert.deepEqual([...new Uint8Array(bytes)], [1, 2, 3]);
        return SHA_256_A;
      }
    });
    const preparation = nextSourcePreparation(service);
    const first = { ...createArrayBufferSource("prepared-native"), expectedHash: { algorithm: /** @type {const} */ ("SHA-256"), value: SHA_256_A.toUpperCase() } };
    const token = await preparation.prepare(first);
    assert.equal(context.decodeCalls, 1);
    assert.equal(hashCalls, 1);
    assert.equal(media.src, "", "preparing cannot replace the active native source");
    assert.equal((await preparation.consume(token, first))?.status.state, "ready");
    assert.equal(await preparation.consume(token, first), null, "token remains single-use with native capability");
    assert.equal(context.decodeCalls, 1, "native consume uses the prepared decode");
    assert.equal(hashCalls, 1, "native consume uses the prepared verification");
    assert.equal(service.getPlaybackRate(), 1);
    assert.equal(media.preservesPitch, true);
    const originalUrl = media.src;
    const originalBlob = resolveObjectURL(originalUrl);
    assert.ok(originalBlob, "native source owns an actual encoded Blob URL");
    assert.deepEqual([...new Uint8Array(await originalBlob.arrayBuffer())], [1, 2, 3]);
    if (first.arrayBuffer) new Uint8Array(first.arrayBuffer).fill(9);
    assert.deepEqual([...new Uint8Array(await originalBlob.arrayBuffer())], [1, 2, 3], "caller mutation cannot alter native original-byte playback");

    if (changeSpeed) service.setPlaybackRate(0.5);
    const readySibling = { ...createArrayBufferSource("ready-native-sibling"), expectedHash: { algorithm: /** @type {const} */ ("SHA-256"), value: SHA_256_A } };
    assert.equal((await service.load(readySibling, { minimumDurationSeconds: 40 })).status.state, "ready");
    assert.equal(service.getSource()?.id, "ready-native-sibling");
    assert.equal(service.getSource()?.durationSeconds, 30);
    assert.equal(service.getClockSnapshot().durationSeconds, 40);
    assert.equal(context.decodeCalls, 1, "ready native sibling must reuse the prepared decode identity");
    assert.equal(hashCalls, 1);
    assert.equal(context.createdNodes.length, 0, "native-capable reuse must not fall back to PCM BufferSource");
    await service.play();
    assert.equal(media.playbackRate, changeSpeed ? 0.5 : 1);
    assert.equal(mediaNodes.at(-1)?.connections.at(-1), context.createdGainNodes[0], "ready sibling native playback routes through Music");
    media.advance(4);
    const held = changeSpeed ? 2 : 4;
    context.advance(20);
    assert.equal(service.getClockSnapshot().positionSeconds, held, "only native media currentTime advances music");
    media.emit("waiting");
    context.advance(20);
    assert.equal(service.getClockSnapshot().positionSeconds, held);
    assert.equal(service.getClockSnapshot().playing, false);
    media.emit("playing");
    if (changeSpeed) service.setPlaybackRate(1.5);
    assert.equal(service.getClockSnapshot().positionSeconds, held, "speed change cannot jump native position");
    media.advance(2);
    assert.equal(service.getClockSnapshot().positionSeconds, held + (changeSpeed ? 3 : 2));
    await service.stop();
    assert.equal(service.getClockSnapshot().positionSeconds, 0);
    const stoppedSibling = { ...readySibling, id: "stopped-native-sibling", arrayBuffer: new Uint8Array([1, 2, 3]).buffer };
    assert.equal((await service.load(stoppedSibling, { minimumDurationSeconds: 51 })).status.state, "ready");
    assert.equal(service.getSource()?.id, "stopped-native-sibling");
    assert.equal(service.getClockSnapshot().durationSeconds, 51);
    assert.equal(context.decodeCalls, 1, "stopped sibling must also reuse the consumed preparation");
    assert.equal(hashCalls, 1, "neither sibling rehashes unchanged verified bytes");
    const siblingBlob = resolveObjectURL(media.src);
    assert.ok(siblingBlob);
    assert.deepEqual([...new Uint8Array(await siblingBlob.arrayBuffer())], [1, 2, 3], "sibling native playback retains encoded bytes, not generated PCM");
    await service.play();
    assert.equal(media.playbackRate, changeSpeed ? 1.5 : 1);
    media.advance(2);
    context.advance(100);
    assert.equal(service.getClockSnapshot().positionSeconds, changeSpeed ? 3 : 2);
    assert.equal(service.getStatus().state, "playing", "context-time estimates cannot end native music or start its tail");
    assert.equal(context.createdNodes.length, 0);
    assert.ok(mediaNodes.length > 0);
    assert.equal(mediaNodes.at(-1)?.connections.at(-1), context.createdGainNodes[0], "stopped sibling native playback routes through Music");
    // A consumed source replaced while ready is never played or connected.
    assert.equal(mediaNodes.length, 3, "consume and each sibling own a native source");
    assert.deepEqual(mediaNodes[0]?.connections, [], "ready-only original never connected");
    assert.equal(mediaNodes[0]?.disconnected, true, "ready-only original retired on reselection");
    assert.ok(mediaNodes.slice(1).every(node => node.connections.length > 0), "both played siblings must connect");
    assert.ok(mediaNodes.every(node => node.connections.every(destination => destination === context.createdGainNodes[0])), "every native connection routes only through Music");
    assert.equal(context.createdGainNodes.length, 2);
    const lastUrl = media.src;
    await service.destroy();
    assert.equal(resolveObjectURL(lastUrl), undefined);
    assert.equal(resolveObjectURL(originalUrl), undefined);
    assert.equal(media.listenerCount(), 0);
    assert.ok(mediaNodes.every(node => node.disconnected));
  });
}

test("playback rate clock preserves position across rate, pause, seek and stop transitions", () => {
  const clock = createPlaybackClock({ durationSeconds: 20, playbackRate: 0.5 });
  clock.start(10);
  assert.equal(clock.snapshot(14).positionSeconds, 2);
  clock.setPlaybackRate(1.5, 14);
  assert.equal(clock.snapshot(14).positionSeconds, 2);
  assert.equal(clock.snapshot(16).positionSeconds, 5);
  clock.pause(16);
  clock.setPlaybackRate(1, 20);
  assert.equal(clock.snapshot(30).positionSeconds, 5);
  clock.seek(8, 30);
  clock.start(30);
  assert.equal(clock.snapshot(32).positionSeconds, 10);
  const before = clock.snapshot(32);
  for (const rate of [NaN, Infinity, "1", null]) {
    assert.throws(() => clock.setPlaybackRate(/** @type {number} */ (rate), 32), TypeError);
  }
  for (const rate of [0, 0.49, 1.51]) assert.throws(() => clock.setPlaybackRate(rate, 32), RangeError);
  assert.deepEqual(clock.snapshot(32), before);
  clock.stop();
  assert.equal(clock.snapshot(40).positionSeconds, 0);
  assert.equal(clock.snapshot(40).playing, false);
});

test("audio facade reports unsupported without a browser AudioContext", () => {
  const service = createAeroWebAudioService();

  assert.equal(service.serviceId, aeroAudioServiceId);
  assert.equal(aeroAudioServiceId, "aero.audio.clock");
  assert.equal(service.getStatus().state, "unsupported");
  assert.equal(service.getStatus().supported, false);
  assert.equal(service.getStatus().autoplayState, "unavailable");
  assert.equal(service.getCapabilities().webAudio, false);
  assert.equal(service.getCapabilities().gainBuses, false);
  assert.deepEqual(service.getMixSnapshot(), { musicVolume: 0.5, sfxVolume: 0.5 });
  assert.equal("musicVolume" in service.getStatus(), false);
  assert.equal("sfxVolume" in service.getStatus(), false);
});

test("mix API accepts only exact bounded own data values and remains private on unsupported contexts", () => {
  const service = createAeroWebAudioService({ audioContextFactory: () => undefined });
  const defaults = service.getMixSnapshot();
  assert.deepEqual(defaults, { musicVolume: 0.5, sfxVolume: 0.5 });
  assert.equal(Object.isFrozen(defaults), true);
  const nullPrototype = Object.assign(Object.create(null), { musicVolume: 0, sfxVolume: 1 });
  assert.deepEqual(service.setMix(nullPrototype), { musicVolume: 0, sfxVolume: 1 });
  assert.deepEqual(service.getMixSnapshot(), { musicVolume: 0, sfxVolume: 1 });

  let accessorCalls = 0;
  const accessor = Object.defineProperties({}, {
    musicVolume: { enumerable: true, get() { accessorCalls += 1; return 0.5; } },
    sfxVolume: { enumerable: true, value: 0.5 }
  });
  const nonEnumerable = Object.defineProperties({}, {
    musicVolume: { enumerable: false, value: 0.5 },
    sfxVolume: { enumerable: true, value: 0.5 }
  });
  const symbolExtra = { musicVolume: 0.5, sfxVolume: 0.5, [Symbol("private")]: true };
  const inherited = Object.assign(Object.create({ inherited: true }), { musicVolume: 0.5, sfxVolume: 0.5 });
  /** @type {unknown[]} */
  const invalidShape = [undefined, null, "0.5", () => undefined, [], { musicVolume: 0.5 }, { musicVolume: 0.5, sfxVolume: 0.5, extra: true }, accessor, nonEnumerable, symbolExtra, inherited];
  for (const value of invalidShape) {
    assert.throws(() => service.setMix(/** @type {import("@aerobeat/web-audio").AudioMixSnapshot} */ (value)), TypeError);
  }
  assert.equal(accessorCalls, 0, "strict mix narrowing cannot invoke hostile accessors");
  for (const value of [Number.NaN, Number.POSITIVE_INFINITY, Number.NEGATIVE_INFINITY]) {
    assert.throws(() => service.setMix({ musicVolume: value, sfxVolume: 0.5 }), TypeError);
    assert.throws(() => service.setMix({ musicVolume: 0.5, sfxVolume: value }), TypeError);
  }
  for (const value of [-0.01, 1.01]) {
    assert.throws(() => service.setMix({ musicVolume: value, sfxVolume: 0.5 }), RangeError);
    assert.throws(() => service.setMix({ musicVolume: 0.5, sfxVolume: value }), RangeError);
  }
  assert.deepEqual(service.getMixSnapshot(), { musicVolume: 0, sfxVolume: 1 }, "rejected mixes cannot mutate state");
  assert.equal("musicVolume" in service.getStatus(), false);
  assert.equal("sfxVolume" in service.getStatus(), false);
});

test("source descriptors support URL, object URL, Blob, ArrayBuffer, and generated silence without extension codec guesses", () => {
  assert.deepEqual(audioSourceKinds, ["url", "object-url", "blob", "array-buffer", "generated-silence"]);
  const descriptor = createAudioSourceDescriptor({
    id: "egg-source",
    kind: "url",
    label: "Encoded source",
    url: "https://media.example.test/song.egg",
    contentType: "application/octet-stream",
    expectedHash: { algorithm: "SHA-256", value: SHA_256_A.toUpperCase() }
  });

  assert.equal(descriptor.url, "https://media.example.test/song.egg");
  assert.equal(descriptor.expectedHash?.value, SHA_256_A);
  assert.equal(Object.isFrozen(descriptor), true);
  assert.throws(() => createAudioSourceDescriptor({
    id: "bad-owned-url",
    kind: "url",
    label: "Bad",
    url: "https://example.test/audio",
    ownsObjectUrl: true
  }), /Only object-url sources/u);
});

test("source-bound live lead/gain retains original decode facts and independent user mix", async () => {
  const audioContext = createFakeAudioContext();
  const original = new Uint8Array([1, 2, 3]);
  const frames = 9146560;
  audioContext.decodeAudioData = async bytes => {
    assert.deepEqual(new Uint8Array(bytes), original);
    return { duration: frames / 44100, length: frames, sampleRate: 44100, numberOfChannels: 2 };
  };
  const service = createAeroWebAudioService({ audioContext });
  const playbackTransform = { leadSeconds: 0.5, gainDb: 3.2 };
  await service.load({ ...createArrayBufferSource("original-5E"), playbackTransform });
  playbackTransform.leadSeconds = 9;
  assert.deepEqual(service.getSource()?.playbackTransform, { leadSeconds: 0.5, gainDb: 3.2 });
  assert.ok(Object.isFrozen(service.getSource()?.playbackTransform));
  assert.deepEqual(service.getSource()?.decodedFacts, { sampleRate: 44100, length: frames, numberOfChannels: 2 });
  assert.equal(service.getSource()?.durationSeconds, frames / 44100);
  assert.equal(service.getStatus().durationSeconds, frames / 44100 + 0.5);
  await service.play();
  const first = audioContext.createdNodes[0];
  assert.equal(first.startWhen, 0.5);
  assert.equal(first.offset, 0, "lead delays original audio, never seeks away the beginning");
  const gain = audioContext.createdGainNodes[2];
  assert.equal(gain.gain.value, 10 ** (3.2 / 20));
  assert.equal(first.connections[0], gain);
  assert.equal(gain.connections[0], audioContext.createdGainNodes[0]);
  service.setMix({ musicVolume: 0.25, sfxVolume: 0.75 });
  assert.equal(gain.gain.value, 10 ** (3.2 / 20));
  assert.equal(audioContext.createdGainNodes[0].gain.value, 0.25);
  audioContext.advance(0.2);
  await service.pause();
  assert.equal(first.stopped, true);
  assert.equal(gain.disconnected, true);
  assert.equal(first.onended, null);
  assert.equal(service.getClockSnapshot().positionSeconds, 0.2);
  audioContext.advance(5);
  await service.play();
  const resumed = audioContext.createdNodes[1];
  assert.equal(resumed.offset, 0);
  assert.equal(resumed.startWhen, audioContext.currentTime + 0.3);
  await service.seek(0.1);
  assert.equal(resumed.stopped, true);
  assert.equal(audioContext.createdNodes[2].startWhen, audioContext.currentTime + 0.4);
  await service.seek(1.5);
  assert.equal(audioContext.createdNodes[3].offset, 1);
  assert.deepEqual(original, new Uint8Array([1, 2, 3]));
  await service.destroy();
});

test("native pitch-preserved rate changes reschedule remaining live lead and tail", async () => {
  const { context, media, mediaNodes, service } = createNativeAudioFixture({ decodedDurationSeconds: 2 });
  await service.load({ ...createArrayBufferSource("rate"), playbackTransform: { leadSeconds: 0.5, gainDb: -6 } }, { minimumDurationSeconds: 4 });
  service.setPlaybackRate(1.5);
  await service.play();
  const first = context.createdNodes[0];
  assert.equal(first.startDuration, 0.5 / 1.5);
  assert.equal(first.connections.length, 0, "lead scheduler is inaudible");
  assert.equal(media.playCalls, 0, "original audio does not begin early");
  context.advance(0.1);
  assert.ok(Math.abs(service.getClockSnapshot().positionSeconds - 0.15) < 1e-15);
  service.setPlaybackRate(0.5);
  assert.equal(first.stopped, true);
  const next = context.createdNodes[1];
  assert.ok(Math.abs((next.startDuration ?? 0) - 0.7) < 1e-15);
  context.advance(0.2);
  assert.ok(Math.abs(service.getClockSnapshot().positionSeconds - 0.25) < 1e-15);
  await service.pause();
  assert.equal(next.stopped, true);
  const held = service.getClockSnapshot().positionSeconds;
  service.setPlaybackRate(1.5);
  context.advance(3);
  assert.equal(service.getClockSnapshot().positionSeconds, held);
  await service.play();
  const remaining = context.createdNodes[2];
  assert.equal(remaining.startDuration, (0.5 - held) / 1.5);
  context.advance((0.5 - held) / 1.5);
  remaining.onended?.();
  await settleNativeOperations();
  assert.equal(media.playCalls, 1);
  assert.equal(media.currentTime, 0);
  assert.equal(media.preservesPitch, true);
  assert.equal(media.playbackRate, 1.5);
  assert.equal(service.getClockSnapshot().positionSeconds, 0.5);
  assert.equal(mediaNodes[0].connections.at(-1), context.createdGainNodes.at(-1));
  media.advance(0.5);
  assert.equal(service.getClockSnapshot().positionSeconds, 1.25);
  media.finish(2);
  assert.equal(service.getClockSnapshot().positionSeconds, 2.5);
  const tail = context.createdNodes.at(-1);
  assert.equal(tail?.startDuration, 1);
  tail?.onended?.();
  assert.equal(service.getStatus().state, "stopped");
  assert.equal(service.getClockSnapshot().positionSeconds, 4);
  assert.equal(tail?.onended, null, "natural end is consumed once");
  await service.destroy();
});

test("native lead boundary freezes honestly through metadata, seek and play startup without suspending transport", async () => {
  const { context, media, service } = createNativeAudioFixture();
  await service.load({ ...createArrayBufferSource("lead-edge"), playbackTransform: { leadSeconds: 1.3, gainDb: 0 } });
  media.readyState = 0;
  media.deferSeek = true;
  media.playDeferred = createDeferredVoid();
  await service.play();
  context.advance(1.3);
  const assertWaiting = () => {
    const clock = service.getClockSnapshot();
    assert.equal(clock.positionSeconds, 1.3);
    assert.equal(clock.playing, false, "startup must not fabricate clock advancement");
    assert.equal(service.getStatus().state, "playing", "transport intent is not native clock advancement");
    assert.equal(service.getStatus().nativeStartupPending, true, "public status identifies only the owned lead handoff");
    assert.deepEqual(Object.keys(clock).sort(), ["contextTimeSeconds", "durationSeconds", "playing", "positionSeconds", "progress"], "legacy clock shape is unchanged");
    assert.equal(context.state, "running", "audio does not suspend itself at the handoff");
  };
  assertWaiting(); // Native scheduler's ended task has not yet been dispatched.
  assert.equal(media.playCalls, 0);
  context.createdNodes.at(-1)?.onended?.();
  await settleNativeOperations();
  context.advance(0.2);
  assertWaiting(); // Waiting for actual metadata, not context-time progression.
  assert.equal(media.playCalls, 0);
  media.readyState = 1;
  media.emit("loadedmetadata");
  await settleNativeOperations();
  assert.equal(media.seeking, true);
  assertWaiting();
  media.completeSeek();
  await settleNativeOperations();
  assert.equal(media.playCalls, 1);
  assertWaiting();
  media.playDeferred.resolve();
  await settleNativeOperations();
  assert.equal(service.getClockSnapshot().positionSeconds, 1.3);
  assert.equal(service.getClockSnapshot().playing, true);
  assert.equal(service.getStatus().nativeStartupPending, false);
  media.advance(0.25);
  assert.equal(service.getClockSnapshot().positionSeconds, 1.55);
  media.emit("waiting");
  context.advance(5);
  assert.equal(service.getClockSnapshot().positionSeconds, 1.55, "a real later stall cannot be hidden by the lead clock");
  assert.equal(service.getClockSnapshot().playing, false);
  assert.equal(service.getStatus().nativeStartupPending, false, "a later native stall is not startup");
  await service.pause();
  assert.equal(context.state, "suspended", "explicit pause still suspends native resources");
  assert.equal(media.paused, true);
  await service.destroy();
});

test("native startup status retires on pause, hidden, lease, replacement, error and destroy", async () => {
  for (const action of ["pause", "hidden", "lease", "replacement", "error", "destroy"]) {
    const { context, media, service } = createNativeAudioFixture();
    await service.load({ ...createArrayBufferSource(action), playbackTransform: { leadSeconds: 1.3, gainDb: 0 } });
    media.playDeferred = createDeferredVoid();
    await service.play();
    context.advance(0.5);
    assert.equal(service.getStatus().nativeStartupPending, false, "advancing silent lead is not pending native startup");
    context.advance(0.8);
    context.createdNodes.at(-1)?.onended?.();
    await settleNativeOperations();
    assert.equal(service.getStatus().nativeStartupPending, true);
    if (action === "pause") await service.pause();
    if (action === "hidden") await service.setDocumentHidden(true);
    if (action === "lease") await service.releaseLease();
    if (action === "replacement") await service.load(createArrayBufferSource("replacement"));
    if (action === "error") { media.error = new Error("native failure"); media.emit("error"); }
    if (action === "destroy") await service.destroy();
    assert.equal(service.getStatus().nativeStartupPending, false, action);
    media.playDeferred.resolve();
    await settleNativeOperations();
    assert.equal(service.getStatus().nativeStartupPending, false, `${action}: stale completion cannot restore startup`);
    await service.destroy();
  }
});

test("prepared original source binds transform and retains actual facts through five native siblings", async () => {
  const { context, media, service } = createNativeAudioFixture();
  const originalDecode = context.decodeAudioData;
  context.decodeAudioData = async bytes => {
    await originalDecode?.(bytes);
    return { duration: 9146560 / 44100, sampleRate: 44100, numberOfChannels: 2, length: 9146560 };
  };
  const preparation = nextSourcePreparation(service);
  const source = { ...createArrayBufferSource("Easy"), playbackTransform: { leadSeconds: 0.5, gainDb: 3.2 } };
  const token = await preparation.prepare(source);
  assert.equal(context.decodeCalls, 1);
  assert.equal((await preparation.consume(token, source))?.status.state, "ready");
  for (const id of ["Normal", "Hard", "Expert", "ExpertPlus"]) {
    await service.load({ ...source, id });
    assert.equal(service.getSource()?.id, id);
    assert.deepEqual(service.getSource()?.playbackTransform, source.playbackTransform);
    assert.deepEqual(service.getSource()?.decodedFacts, { sampleRate: 44100, numberOfChannels: 2, length: 9146560 });
    assert.equal(service.getSource()?.durationSeconds, 9146560 / 44100);
  }
  assert.equal(context.decodeCalls, 1, "prepared siblings retain actual decoded facts without retaining PCM or decoding again");
  await service.play();
  assert.equal(media.playCalls, 0);
  assert.equal(context.createdNodes.at(-1)?.startDuration, 0.5);
  await service.stop();
  const next = await preparation.prepare(source);
  assert.equal(await preparation.consume(next, { ...source, playbackTransform: { leadSeconds: 0.6, gainDb: 3.2 } }), null);
  const another = await preparation.prepare(source);
  assert.equal(await preparation.consume(another, { ...source, playbackTransform: { leadSeconds: 0.5, gainDb: 0 } }), null);
  await service.destroy();
});

test("native lead seek, delayed start failure and cancellation cannot leak old audible intent", async () => {
  const { context, media, service } = createNativeAudioFixture({ decodedDurationSeconds: 2 });
  await service.load({ ...createArrayBufferSource("native-lead"), playbackTransform: { leadSeconds: 0.5, gainDb: 6 } });
  await service.play();
  const staleCountdown = context.createdNodes[0].onended;
  context.advance(0.2);
  await service.seek(1.5);
  assert.equal(media.currentTime, 1);
  assert.equal(service.getClockSnapshot().positionSeconds, 1.5);
  staleCountdown?.();
  await settleNativeOperations();
  assert.equal(media.playCalls, 1);
  await service.seek(0.1);
  const current = context.createdNodes.at(-1);
  assert.equal(current?.startDuration, 0.4);
  assert.equal(media.paused, true);
  context.advance(0.4);
  media.playDeferred = createDeferredVoid();
  current?.onended?.();
  await settleNativeOperations();
  assert.equal(service.getClockSnapshot().positionSeconds, 0.5, "old media seek position cannot replace pending lead boundary");
  assert.equal(service.getClockSnapshot().playing, false);
  await service.pause();
  media.playDeferred.resolve();
  await settleNativeOperations();
  assert.equal(media.paused, true);
  assert.equal(service.getStatus().state, "paused");
  media.playDeferred = undefined;
  await service.seek(0);
  media.play = async () => { throw new DOMException("gesture required", "NotAllowedError"); };
  await service.play();
  context.advance(0.5);
  context.createdNodes.at(-1)?.onended?.();
  await settleNativeOperations();
  assert.equal(service.getStatus().state, "error");
  assert.equal(service.getStatus().errorCode, "audio_autoplay_blocked");
  assert.equal(service.getStatus().nativeStartupPending, false, "autoplay rejection cannot leave the startup barrier active");
  assert.equal(service.getClockSnapshot().playing, false);
  assert.ok(context.createdGainNodes.slice(2).every(node => node.disconnected));
  await service.destroy();
});

test("live lead is cancelled across visibility, leases and replacement with stale ends ignored", async () => {
  const audioContext = createFakeAudioContext({ decodedDurationSeconds: 2 });
  const service = createAeroWebAudioService({ audioContext });
  await service.load({ ...createArrayBufferSource("first"), playbackTransform: { leadSeconds: 0.5, gainDb: 6 } });
  await service.play();
  const staleEnd = audioContext.createdNodes[0].onended;
  audioContext.advance(0.125);
  await service.setDocumentHidden(true);
  assert.equal(audioContext.createdNodes[0].stopped, true);
  assert.equal(service.getClockSnapshot().positionSeconds, 0.125);
  await service.setDocumentHidden(false);
  assert.equal(audioContext.createdNodes[1].startWhen, 0.5);
  await service.pauseForLease();
  assert.equal(audioContext.createdNodes[1].stopped, true);
  await service.activateLease();
  assert.equal(audioContext.createdNodes[2].startWhen, 0.5);
  await service.load(createArrayBufferSource("second"));
  assert.equal(audioContext.createdNodes[2].stopped, true);
  assert.equal(service.getSource()?.playbackTransform, undefined);
  await service.play();
  staleEnd?.();
  assert.equal(service.getStatus().state, "playing");
  assert.equal(audioContext.createdNodes[3].connections[0], audioContext.createdGainNodes[0]);
  await service.destroy();
  assert.ok(audioContext.createdGainNodes.every(node => node.disconnected));
});

test("live music natural end includes lead exactly once and retires its source gain", async () => {
  const audioContext = createFakeAudioContext({ decodedDurationSeconds: 2 });
  const service = createAeroWebAudioService({ audioContext });
  await service.load({ ...createArrayBufferSource("end"), playbackTransform: { leadSeconds: 0.5, gainDb: 6 } });
  await service.play();
  const node = audioContext.createdNodes[0];
  const ended = node.onended;
  audioContext.advance(2.5);
  ended?.();
  assert.equal(service.getStatus().state, "stopped");
  assert.equal(service.getClockSnapshot().positionSeconds, 2.5);
  assert.equal(service.getSource()?.durationSeconds, 2);
  assert.equal(audioContext.createdGainNodes[2].disconnected, true);
  ended?.();
  assert.equal(node.disconnectCalls, 1);
  await service.destroy();
});

test("seeking to effective EOF stops once with live lead and optional scoring tail", async () => {
  for (const minimumDurationSeconds of [undefined, 4]) {
    const audioContext = createFakeAudioContext({ decodedDurationSeconds: 2 });
    const service = createAeroWebAudioService({ audioContext });
    await service.load({ ...createArrayBufferSource("eof"), playbackTransform: { leadSeconds: 0.5, gainDb: 6 } }, { minimumDurationSeconds });
    await service.play();
    await service.seek(minimumDurationSeconds ?? 2.5);
    audioContext.advance(10);
    assert.equal(service.getStatus().state, "stopped");
    assert.equal(service.getClockSnapshot().playing, false);
    assert.equal(service.getClockSnapshot().positionSeconds, minimumDurationSeconds ?? 2.5);
    assert.ok(audioContext.createdNodes.every(node => node.stopped));
    await service.destroy();
  }
});

test("failed live source starts retire independent gain and do not advance chart time", async () => {
  const audioContext = createFakeAudioContext({ startError: new Error("cannot start") });
  const service = createAeroWebAudioService({ audioContext });
  await service.load({ ...createArrayBufferSource("failure"), playbackTransform: { leadSeconds: 0.5, gainDb: 6 } });
  await service.play();
  assert.equal(service.getStatus().state, "error");
  assert.equal(service.getClockSnapshot().playing, false);
  assert.equal(audioContext.createdGainNodes[2].disconnected, true);
  await service.destroy();
});

test("live transform validation rejects invalid units and unavailable gain without replacing source", async () => {
  const audioContext = createFakeAudioContext({ gainSupport: false });
  const service = createAeroWebAudioService({ audioContext });
  await service.load(createArrayBufferSource("old"));
  await assert.rejects(service.load({ ...createArrayBufferSource("new"), playbackTransform: { leadSeconds: 0.5, gainDb: 3.2 } }), /gain support/u);
  assert.equal(service.getSource()?.id, "old");
  for (const transform of [{ leadSeconds: -1, gainDb: 0 }, { leadSeconds: 0, gainDb: 31 }, { leadSeconds: NaN, gainDb: 0 }]) {
    assert.throws(() => createAudioSourceDescriptor({ ...createArrayBufferSource("invalid"), playbackTransform: transform }), RangeError);
  }
  assert.throws(() => createAudioSourceDescriptor({ id: "silence", label: "silence", kind: "generated-silence", playbackTransform: { leadSeconds: 0, gainDb: 0 } }), /encoded/u);
  await service.destroy();
});

test("audio facade decodes bytes and preserves clock continuity through play, pause, seek, and stop", async () => {
  const audioContext = createFakeAudioContext({ decodedDurationSeconds: 120 });
  const service = createAeroWebAudioService({ audioContext });

  await service.load(createArrayBufferSource("fixture-song"));
  assert.equal(service.getStatus().state, "ready");
  assert.equal(service.getStatus().durationSeconds, 120);
  assert.equal(service.getCapabilities().encodedAudioDecode, true);
  assert.equal("arrayBuffer" in (service.getSource() ?? {}), false, "encoded bytes stay private to the service");

  await service.play();
  audioContext.advance(3.5);
  assert.equal(service.getClockSnapshot().positionSeconds, 3.5);
  assert.equal(service.getStatus().state, "playing");
  assert.equal(audioContext.createdNodes.length, 1);

  await service.pause();
  audioContext.advance(10);
  assert.equal(service.getClockSnapshot().positionSeconds, 3.5);
  assert.equal(service.getStatus().state, "paused");
  assert.equal(audioContext.createdNodes[0]?.disconnected, true);

  await service.seek(200);
  assert.equal(service.getStatus().positionSeconds, 120);

  await service.stop();
  assert.equal(service.getStatus().positionSeconds, 0);
  assert.equal(service.getStatus().state, "stopped");
});

test("playback rate validates without coercion or state changes and rejects destroyed updates", async () => {
  const { context, media, service } = createNativeAudioFixture();
  assert.equal(service.getPlaybackRate(), 1);
  await service.load(createArrayBufferSource("rate-validation"));
  await service.play();
  assert.equal(media.playbackRate, 1, "default native audio speed is unchanged");
  context.advance(2);
  const before = service.getClockSnapshot();
  for (const rate of [NaN, Infinity, -Infinity, "1", null, undefined, {}, true]) {
    assert.throws(() => service.setPlaybackRate(/** @type {number} */ (rate)), TypeError);
  }
  for (const rate of [0.49, 1.51, 0, -1]) {
    assert.throws(() => service.setPlaybackRate(rate), RangeError);
  }
  assert.equal(service.getPlaybackRate(), 1);
  assert.deepEqual(service.getClockSnapshot(), before);
  assert.equal(context.createdNodes.length, 0, "native music never uses a pitch-shifting BufferSource");
  assert.equal(service.setPlaybackRate(0.5), 0.5);
  assert.equal(service.setPlaybackRate(1.5), 1.5);
  await service.destroy();
  assert.throws(() => service.setPlaybackRate(1), /destroyed/u);
  assert.equal(service.getPlaybackRate(), 1.5);
});

test("native music explicitly preserves pitch, routes through Music, and changes rate without restart", async () => {
  const { context, media, mediaNodes, service } = createNativeAudioFixture({ decodedDurationSeconds: 60 });
  service.setPlaybackRate(0.5);
  await service.load(createArrayBufferSource("rate-song"));
  assert.equal(media.preservesPitch, true, "do not rely on the browser default");
  assert.match(media.src, /^blob:/u);
  await service.play();
  assert.equal(media.playbackRate, 0.5);
  assert.equal(mediaNodes[0]?.connections[0], context.createdGainNodes[0]);
  media.advance(4);
  assert.equal(service.getClockSnapshot().positionSeconds, 2);
  service.setPlaybackRate(1.5);
  assert.equal(service.getClockSnapshot().positionSeconds, 2);
  assert.equal(media.playbackRate, 1.5);
  assert.equal(media.playCalls, 1, "rate changes do not restart native music");
  media.advance(2);
  assert.equal(service.getClockSnapshot().positionSeconds, 5);
  assert.equal(context.createdNodes.length, 0);
  await service.destroy();
  assert.equal(media.src, "");
  assert.equal(media.listenerCount(), 0);
  assert.equal(mediaNodes[0]?.disconnected, true);
});

test("native currentTime remains authoritative during buffering and seeking stalls", async () => {
  const { context, media, service } = createNativeAudioFixture();
  await service.load(createArrayBufferSource("native-stall"));
  service.setPlaybackRate(1.5);
  await service.play();
  media.advance(2);
  context.advance(20);
  assert.equal(service.getClockSnapshot().positionSeconds, 3, "AudioContext advancement is not native media advancement");
  media.emit("waiting");
  context.advance(20);
  assert.equal(service.getClockSnapshot().positionSeconds, 3);
  assert.equal(service.getClockSnapshot().playing, false);
  media.seeking = true;
  media.emit("seeking");
  context.advance(20);
  assert.equal(service.getClockSnapshot().positionSeconds, 3);
  media.seeking = false;
  media.emit("playing");
  media.advance(1);
  assert.equal(service.getClockSnapshot().positionSeconds, 4.5);
  assert.equal(service.getClockSnapshot().playing, true);
  await service.destroy();
});

test("native pause, seek, hidden and lease transitions preserve position, rate and resume intent", async () => {
  const { context, media, service } = createNativeAudioFixture({ decodedDurationSeconds: 60 });
  await service.load(createArrayBufferSource("native-controls"));
  service.setPlaybackRate(0.5);
  await service.play();
  media.advance(4);
  await service.pause();
  assert.equal(media.paused, true);
  context.advance(20);
  assert.equal(service.getClockSnapshot().positionSeconds, 2);
  await service.play();
  assert.equal(media.currentTime, 2);
  await service.seek(20);
  assert.equal(media.currentTime, 20);
  assert.equal(media.playbackRate, 0.5);
  media.advance(2);
  await service.setDocumentHidden(true);
  assert.equal(media.paused, true);
  service.setPlaybackRate(1.5);
  context.advance(20);
  assert.equal(service.getClockSnapshot().positionSeconds, 21);
  await service.setDocumentHidden(false);
  assert.equal(media.paused, false);
  media.advance(2);
  await service.pauseForLease();
  assert.equal(media.paused, true);
  assert.equal(service.getClockSnapshot().positionSeconds, 24);
  await service.activateLease();
  media.advance(2);
  await service.releaseLease();
  await service.activateLease();
  assert.equal(media.paused, true, "release clears automatic resume intent");
  assert.equal(service.getClockSnapshot().positionSeconds, 27);
  await service.stop();
  assert.equal(service.getClockSnapshot().positionSeconds, 0);
  assert.equal(service.getPlaybackRate(), 1.5);
  await service.load(createArrayBufferSource("replacement-rate-song"));
  await service.play();
  assert.equal(media.playbackRate, 1.5, "rate belongs to service, not song");
  await service.destroy();
});

test("native EOF alone begins the rate-adjusted silent tail; changes and extension retire stale ends", async () => {
  const { context, media, service } = createNativeAudioFixture({ decodedDurationSeconds: 2 });
  service.setPlaybackRate(0.5);
  await service.load(createArrayBufferSource("rate-tail"), { minimumDurationSeconds: 4 });
  await service.play();
  media.advance(2);
  media.emit("waiting");
  context.advance(20);
  assert.equal(service.getClockSnapshot().positionSeconds, 1);
  assert.equal(context.createdNodes.length, 0, "estimated music deadline cannot schedule a tail before native EOF");
  service.setPlaybackRate(1.5);
  assert.equal(context.createdNodes.length, 0);
  media.emit("playing");
  media.finish(2);
  assert.equal(service.getStatus().state, "playing");
  assert.equal(service.getClockSnapshot().positionSeconds, 2);
  const firstTail = context.createdNodes[0];
  const staleEnd = firstTail?.onended;
  assert.equal(firstTail?.startWhen, 20);
  assert.equal(firstTail?.startDuration, 2 / 1.5);
  assert.deepEqual(firstTail?.connections, [], "silent tail is never audible");
  assert.equal(firstTail?.loop, true);
  service.setPlaybackRate(0.5);
  assert.equal(firstTail?.stopped, true);
  assert.equal(context.createdNodes.at(-1)?.startDuration, 4);
  staleEnd?.();
  assert.equal(service.getStatus().state, "playing");
  await service.seek(3);
  assert.equal(context.createdNodes.at(-1)?.startDuration, 2);
  service.ensureMinimumDurationSeconds(5);
  assert.equal(context.createdNodes.at(-1)?.startDuration, 4);
  await service.pause();
  await service.play();
  assert.equal(context.createdNodes.at(-1)?.startDuration, 4);
  context.advance(4);
  context.createdNodes.at(-1)?.onended?.();
  assert.equal(service.getClockSnapshot().positionSeconds, 5);
  assert.equal(service.getStatus().state, "stopped");
  service.setPlaybackRate(1.5);
  assert.equal(service.getClockSnapshot().playing, false, "rate changes never revive an ended source");
  await service.destroy();
});

test("changing rate at the native postlude deadline cannot leave playback advancing", async () => {
  const { context, media, service } = createNativeAudioFixture({ decodedDurationSeconds: 2 });
  await service.load(createArrayBufferSource("rate-at-deadline"), { minimumDurationSeconds: 4 });
  service.setPlaybackRate(0.5);
  await service.play();
  context.advance(4);
  media.finish(2);
  const pendingEnd = context.createdNodes[0]?.onended;
  context.advance(4);
  service.setPlaybackRate(1.5);
  pendingEnd?.();
  assert.equal(service.getStatus().state, "stopped");
  assert.equal(service.getClockSnapshot().positionSeconds, 4);
  assert.equal(service.getClockSnapshot().playing, false);
  await service.destroy();
});

test("rate changes during pending decode and resume use the latest speed without cancelling intent", async () => {
  const decodeDeferred = createDeferredDecode();
  const resumeDeferred = createDeferredVoid();
  const { media, service } = createNativeAudioFixture({ decodeDeferred, resumeDeferred });
  const loading = service.load(createArrayBufferSource("pending-rate"));
  service.setPlaybackRate(0.5);
  decodeDeferred.resolve({ duration: 10 });
  assert.equal((await loading).stale, false);
  const playing = service.play();
  service.setPlaybackRate(1.5);
  resumeDeferred.resolve();
  assert.equal((await playing).stale, false);
  assert.equal(media.playbackRate, 1.5);
  assert.equal(media.preservesPitch, true);
  media.advance(2);
  assert.equal(service.getClockSnapshot().positionSeconds, 3);
  await service.destroy();
});

test("BufferSource fallback stays at 1x and refuses unsupported pitch-preserving speed honestly", async () => {
  const context = createFakeAudioContext();
  const service = createAeroWebAudioService({ audioContext: context });
  await service.load(createArrayBufferSource("fallback-rate"));
  await service.play();
  context.advance(2);
  const before = service.getClockSnapshot();
  assert.throws(() => service.setPlaybackRate(0.5), { audioCode: "audio_pitch_preservation_unavailable" });
  assert.equal(service.getPlaybackRate(), 1);
  assert.equal(context.createdNodes[0]?.playbackRate.value, 1);
  assert.deepEqual(service.getClockSnapshot(), before);
  await service.destroy();

  const pending = createAeroWebAudioService({ audioContext: createFakeAudioContext() });
  pending.setPlaybackRate(1.5);
  const loaded = await pending.load(createArrayBufferSource("unsupported-preset-rate"));
  assert.equal(loaded.status.errorCode, "audio_pitch_preservation_unavailable");
  assert.equal((await pending.play()).status.state, "error");
  assert.equal(pending.getClockSnapshot().playing, false);
  await pending.destroy();
});

test("native media lacking preservesPitch refuses non-1x without mutating playback", async () => {
  const { media, service } = createNativeAudioFixture();
  delete media.preservesPitch;
  await service.load(createArrayBufferSource("no-native-pitch"));
  await service.play();
  assert.throws(() => service.setPlaybackRate(1.5), { audioCode: "audio_pitch_preservation_unavailable" });
  assert.equal(service.getPlaybackRate(), 1);
  assert.equal(media.playbackRate, 1);
  await service.destroy();
});

test("native metadata and seek readiness gate play and cancellation removes pending listeners", async () => {
  for (const phase of ["metadata", "seek"]) {
    const { media, service } = createNativeAudioFixture();
    if (phase === "metadata") media.readyState = 0;
    else media.deferSeek = true;
    await service.load(createArrayBufferSource(`native-pending-${phase}`));
    const pendingPlay = service.play();
    await settleNativeOperations();
    assert.equal(media.playCalls, 0, `${phase} must settle before native play`);
    assert.equal(service.getClockSnapshot().playing, false);
    await service.pause();
    assert.equal((await pendingPlay).stale, true);
    media.readyState = 1;
    media.emit("loadedmetadata");
    media.completeSeek();
    await settleNativeOperations();
    assert.equal(media.playCalls, 0, "late readiness cannot revive cancelled intent");
    assert.equal(media.paused, true);
    assert.equal(service.getStatus().state, "paused");
    await service.destroy();
    assert.equal(media.listenerCount(), 0);
  }
});

test("native play waits for metadata and the requested seek before starting audible playback", async () => {
  const { context, media, service } = createNativeAudioFixture();
  media.readyState = 0;
  media.deferSeek = true;
  await service.load(createArrayBufferSource("native-ready-seek"));
  await service.seek(7);
  const playing = service.play();
  await settleNativeOperations();
  assert.equal(media.playCalls, 0);
  context.advance(5);
  assert.equal(service.getClockSnapshot().positionSeconds, 7);
  assert.equal(service.getClockSnapshot().playing, false);
  media.readyState = 1;
  media.emit("loadedmetadata");
  await settleNativeOperations();
  assert.equal(media.currentTime, 7);
  assert.equal(media.seeking, true);
  assert.equal(media.playCalls, 0, "metadata alone cannot finish an async seek");
  media.completeSeek();
  assert.equal((await playing).stale, false);
  assert.equal(media.playCalls, 1);
  assert.equal(service.getClockSnapshot().positionSeconds, 7);
  assert.equal(service.getClockSnapshot().playing, true);
  await service.destroy();
});

for (const queued of [false, true]) {
  test(`native music cannot borrow scoring tail time and roll back at EOF (queued=${queued})`, async () => {
    const decoded = 227.40079166666666, lead = 0.6, duration = 228.02683785075126;
    const { context, media, service } = createNativeAudioFixture({ decodedDurationSeconds: decoded });
    await service.load({ ...createArrayBufferSource("121f"), playbackTransform: { leadSeconds: lead, gainDb: 0 } }, { minimumDurationSeconds: duration });
    await service.play();
    context.advance(lead);
    context.createdNodes[0].onended?.();
    await settleNativeOperations();
    media.currentTime = 227.400111;
    assert.equal(service.getClockSnapshot().positionSeconds, media.currentTime + lead);
    media.currentTime = 227.41;
    const before = service.getClockSnapshot();
    assert.equal(before.playing, true);
    assert.equal(context.createdNodes.length, 1, "tail waits for native EOF");
    media.paused = media.ended = true;
    if (!queued) media.emit("ended");
    const after = service.getClockSnapshot();
    assert.ok(after.positionSeconds >= before.positionSeconds, `${before.positionSeconds} → ${after.positionSeconds}`);
    assert.equal(after.positionSeconds, decoded + lead);
    assert.equal(after.playing, true);
    media.emit("ended");
    assert.equal(context.createdNodes.length, 2);
    context.advance(duration - after.positionSeconds);
    context.createdNodes[1].onended?.();
    assert.equal(service.getClockSnapshot().positionSeconds, duration);
    assert.equal(service.getStatus().state, "stopped");
    await service.destroy();
  });
}

for (const tail of [false, true]) {
  test(`native EOF before the queued ended event cannot publish a short stopped clock (tail=${tail})`, async () => {
    const duration = 278.04410417;
    const { context, media, service } = createNativeAudioFixture({ decodedDurationSeconds: duration });
    await service.load(createArrayBufferSource("native-eof-race"), tail ? { minimumDurationSeconds: 279 } : {});
    await service.play();
    media.currentTime = 278.044104;
    media.paused = true;
    media.ended = true;
    const clock = service.getClockSnapshot();
    assert.equal(clock.positionSeconds, duration);
    assert.equal(clock.playing, tail);
    media.emit("ended");
    assert.equal(context.createdNodes.length, tail ? 1 : 0);
    assert.equal(service.getStatus().state, tail ? "playing" : "stopped");
    await service.destroy();
  });
}

test("native EOF without a scoring tail stops at song duration and cannot be revived by stale ended events", async () => {
  const { context, media, service } = createNativeAudioFixture({ decodedDurationSeconds: 3 });
  await service.load(createArrayBufferSource("native-no-tail"));
  service.setPlaybackRate(1.5);
  await service.play();
  context.advance(20);
  assert.equal(service.getStatus().state, "playing", "context-time estimate is not native EOF");
  assert.equal(service.getClockSnapshot().positionSeconds, 0);
  media.finish(3);
  assert.equal(service.getStatus().state, "stopped");
  assert.equal(service.getClockSnapshot().positionSeconds, 3);
  assert.equal(service.getClockSnapshot().playing, false);
  assert.equal(context.createdNodes.length, 0);
  media.emit("ended");
  service.setPlaybackRate(0.5);
  assert.equal(service.getClockSnapshot().positionSeconds, 3);
  assert.equal(service.getClockSnapshot().playing, false);
  await service.destroy();
});

test("async native seek waits for seeked and a newer pause cancels its completion", async () => {
  const { context, media, service } = createNativeAudioFixture();
  await service.load(createArrayBufferSource("async-native-seek"));
  await service.play();
  media.deferSeek = true;
  const seeking = service.seek(8);
  await settleNativeOperations();
  assert.equal(media.seeking, true);
  assert.equal(media.playCalls, 1);
  context.advance(10);
  assert.equal(service.getClockSnapshot().positionSeconds, 8);
  assert.equal(service.getClockSnapshot().playing, false);
  media.completeSeek();
  assert.equal((await seeking).stale, false);
  assert.equal(media.playCalls, 2);
  assert.equal(service.getClockSnapshot().positionSeconds, 8);
  const cancelledSeek = service.seek(12);
  await settleNativeOperations();
  await service.pause();
  assert.equal((await cancelledSeek).stale, true);
  media.completeSeek();
  await settleNativeOperations();
  assert.equal(media.playCalls, 2);
  assert.equal(media.paused, true);
  await service.destroy();
});

test("late native play completion cannot override pause, hidden, lease, replacement or destroy", async () => {
  for (const transition of ["pause", "hidden", "lease", "replacement", "destroy"]) {
    const { context, media, service } = createNativeAudioFixture();
    const deferred = createDeferredVoid();
    media.playDeferred = deferred;
    await service.load(createArrayBufferSource(`native-late-${transition}`));
    const playing = service.play();
    await settleNativeOperations();
    assert.equal(media.playCalls, 1);
    assert.equal(service.getClockSnapshot().playing, false, "pending native play cannot advance gameplay");
    if (transition === "pause") await service.pause();
    else if (transition === "hidden") await service.setDocumentHidden(true);
    else if (transition === "lease") await service.releaseLease();
    else if (transition === "replacement") await service.load({ id: "new-silence", kind: "generated-silence", label: "Replacement", durationSeconds: 4 });
    else await service.destroy();
    deferred.resolve();
    assert.equal((await playing).stale, true, transition);
    assert.equal(media.paused, true, transition);
    context.advance(20);
    assert.equal(service.getClockSnapshot().playing, false, transition);
    assert.equal(service.getClockSnapshot().positionSeconds, 0, transition);
    if (transition === "replacement") assert.equal(service.getStatus().sourceId, "new-silence");
    await service.destroy();
    assert.equal(media.listenerCount(), 0);
  }
});

test("generated silence uses the same bounded rate-aware song clock without requiring audio nodes", async () => {
  const context = createFakeAudioContext();
  const service = createAeroWebAudioService({ audioContext: context });
  await service.load({ id: "rate-silence", kind: "generated-silence", label: "Silence", durationSeconds: 10 });
  service.setPlaybackRate(0.5);
  await service.play();
  context.advance(4);
  assert.equal(service.getClockSnapshot().positionSeconds, 2);
  service.setPlaybackRate(1.5);
  context.advance(2);
  assert.equal(service.getClockSnapshot().positionSeconds, 5);
  await service.pause();
  service.setPlaybackRate(1);
  context.advance(10);
  assert.equal(service.getClockSnapshot().positionSeconds, 5);
  await service.seek(8);
  await service.play();
  context.advance(4);
  assert.equal(service.getClockSnapshot().positionSeconds, 10, "existing generated clock duration clamp remains intact");
  assert.equal(context.createdNodes.length, 0);
});

test("Music and reserved SFX buses apply immediately and route every recreated source without clock jumps", async () => {
  const audioContext = createFakeAudioContext({ decodedDurationSeconds: 60 });
  const service = createAeroWebAudioService({ audioContext });
  assert.equal(service.getCapabilities().gainBuses, true);
  assert.equal(audioContext.createdGainNodes.length, 2);
  const [musicBus, sfxBus] = audioContext.createdGainNodes;
  assert.equal(musicBus?.gain.value, 0.5);
  assert.equal(sfxBus?.gain.value, 0.5);
  assert.deepEqual(musicBus?.connections, [audioContext.destination]);
  assert.deepEqual(sfxBus?.connections, [audioContext.destination], "future-SFX bus is reserved and connected once");

  await service.load(createArrayBufferSource("mix-song"));
  await service.play();
  audioContext.advance(2.25);
  const beforeMix = service.getClockSnapshot();
  assert.equal(audioContext.createdNodes[0]?.connections[0], musicBus);
  assert.deepEqual(service.setMix({ musicVolume: 0.25, sfxVolume: 0.75 }), { musicVolume: 0.25, sfxVolume: 0.75 });
  assert.equal(musicBus?.gain.value, 0.25);
  assert.equal(sfxBus?.gain.value, 0.75);
  assert.deepEqual(service.getClockSnapshot(), beforeMix, "gain changes cannot restart or jump the authoritative clock");
  assert.equal(audioContext.createdNodes.length, 1, "gain update cannot recreate a source");

  await service.pause();
  await service.seek(10);
  await service.play();
  assert.equal(audioContext.createdNodes.length, 2);
  assert.equal(audioContext.createdNodes[1]?.connections[0], musicBus, "seek/pause/resume recreation reuses the Music bus");
  assert.equal(audioContext.createdGainNodes.length, 2, "gain buses are created once per service");
  assert.equal(service.getClockSnapshot().positionSeconds, 10);

  await service.destroy();
  assert.equal(musicBus?.disconnected, true);
  assert.equal(sfxBus?.disconnected, true);
  assert.equal(musicBus?.disconnectCalls, 1);
  assert.equal(sfxBus?.disconnectCalls, 1);
  assert.equal(audioContext.closeCalls, 0, "caller-owned context remains open");
  await service.destroy();
  assert.equal(musicBus?.disconnectCalls, 1, "repeated destroy cannot disconnect buses twice");
  assert.throws(() => service.setMix({ musicVolume: 0.5, sfxVolume: 0.5 }), /destroyed/u);
  assert.deepEqual(service.getMixSnapshot(), { musicVolume: 0.25, sfxVolume: 0.75 });
});

test("gain-unavailable contexts retain direct playback and private mix truth", async () => {
  const audioContext = createFakeAudioContext({ decodedDurationSeconds: 30, gainSupport: false });
  const service = createAeroWebAudioService({ audioContext });
  assert.equal(service.getCapabilities().gainBuses, false);
  assert.equal(audioContext.createdGainNodes.length, 0);
  assert.deepEqual(service.setMix({ musicVolume: 0.1, sfxVolume: 0.9 }), { musicVolume: 0.1, sfxVolume: 0.9 });
  await service.load(createArrayBufferSource("fallback-mix"));
  await service.play();
  assert.equal(audioContext.createdNodes[0]?.connections[0], audioContext.destination, "fallback preserves direct playback topology");
  assert.equal("musicVolume" in service.getStatus(), false);
  assert.equal("sfxVolume" in service.getStatus(), false);
});

test("gain initialization failure disconnects partial buses and preserves direct playback", async () => {
  const audioContext = createFakeAudioContext({ decodedDurationSeconds: 30, gainConnectError: new Error("gain connect failed") });
  const service = createAeroWebAudioService({ audioContext });
  assert.equal(service.getCapabilities().gainBuses, false);
  assert.equal(audioContext.createdGainNodes.length, 2);
  assert.ok(audioContext.createdGainNodes.every(node => node.disconnected));
  await service.load(createArrayBufferSource("failed-gain-init"));
  await service.play();
  assert.equal(audioContext.createdNodes[0]?.connections[0], audioContext.destination);
});

test("visibility pause and resume retains decoded buffers and exact clock position", async () => {
  const audioContext = createFakeAudioContext({ decodedDurationSeconds: 90 });
  const visibility = createFakeVisibilityTarget(false);
  const service = createAeroWebAudioService({ audioContext, visibilityTarget: visibility });

  await service.load(createArrayBufferSource("visibility-song"));
  await service.play();
  audioContext.advance(4);
  visibility.setHidden(true);
  await visibility.settled();
  assert.equal(service.getStatus().visibilityState, "hidden");
  assert.equal(service.getStatus().state, "paused");
  assert.equal(service.getClockSnapshot().positionSeconds, 4);

  audioContext.advance(20);
  visibility.setHidden(false);
  await visibility.settled();
  assert.equal(service.getStatus().visibilityState, "visible");
  assert.equal(service.getStatus().state, "playing");
  audioContext.advance(2);
  assert.equal(service.getClockSnapshot().positionSeconds, 6);
  assert.equal(audioContext.decodeCalls, 1, "visibility resume must retain the decoded buffer");
  assert.equal(audioContext.createdNodes.length, 2);
  assert.ok(audioContext.createdNodes.every(node => node.connections[0] === audioContext.createdGainNodes[0]), "visibility recreation must reuse the Music bus");
});

test("lease pause, activation, and release do not own cross-instance arbitration", async () => {
  const audioContext = createFakeAudioContext({ decodedDurationSeconds: 60 });
  const service = createAeroWebAudioService({ audioContext });
  await service.load(createArrayBufferSource("lease-song"));
  await service.play();
  audioContext.advance(5);

  await service.pauseForLease();
  assert.equal(service.getStatus().leaseState, "inactive");
  assert.equal(service.getStatus().state, "paused");
  assert.equal(service.getClockSnapshot().positionSeconds, 5);

  await service.activateLease();
  assert.equal(service.getStatus().leaseState, "active");
  assert.equal(service.getStatus().state, "playing");
  assert.equal(audioContext.createdNodes.length, 2);
  assert.ok(audioContext.createdNodes.every(node => node.connections[0] === audioContext.createdGainNodes[0]), "lease recreation must reuse the Music bus");

  await service.releaseLease();
  assert.equal(service.getStatus().leaseState, "released");
  assert.equal(service.getStatus().state, "paused");
  const denied = await service.play();
  assert.equal(denied.status.errorCode, "audio_lease_inactive");
});

test("URL fetch exposes CORS failure and HTTP failure truth", async () => {
  const audioContext = createFakeAudioContext();
  const corsService = createAeroWebAudioService({
    audioContext,
    fetch: async () => {
      throw new TypeError("Failed to fetch");
    }
  });
  const corsResult = await corsService.load(createUrlSource("cors-song", "https://cross-origin.example/song.ogg"));
  assert.equal(corsResult.status.errorCode, "audio_fetch_failed");
  assert.match(corsResult.status.errorMessage ?? "", /CORS/u);

  const httpService = createAeroWebAudioService({
    audioContext: createFakeAudioContext(),
    fetch: async () => new Response("missing", { status: 404 })
  });
  const httpResult = await httpService.load(createUrlSource("missing-song", "https://media.example/missing.ogg"));
  assert.equal(httpResult.status.errorCode, "audio_fetch_http_error");
  assert.match(httpResult.status.errorMessage ?? "", /404/u);
});

test("Blob and owned object-URL loads decode bytes, verify hashes, and revoke only owned URLs", async () => {
  const revoked = [];
  const service = createAeroWebAudioService({
    audioContext: createFakeAudioContext(),
    hashBytes: async () => SHA_256_A,
    fetch: async () => new Response(new Uint8Array([1, 2, 3])),
    revokeObjectURL(url) {
      revoked.push(url);
    }
  });

  const blobResult = await service.load({
    id: "blob-song",
    kind: "blob",
    label: "Blob Song",
    blob: new Blob([new Uint8Array([1, 2, 3])]),
    expectedHash: { algorithm: "SHA-256", value: SHA_256_A }
  });
  assert.equal(blobResult.status.state, "ready");

  await service.load({
    id: "object-song",
    kind: "object-url",
    label: "Object URL Song",
    url: "blob:https://game.example/owned",
    ownsObjectUrl: true,
    expectedHash: { algorithm: "SHA-256", value: SHA_256_A }
  });
  await service.load({
    id: "replacement",
    kind: "generated-silence",
    label: "Replacement",
    durationSeconds: 1
  });
  assert.deepEqual(revoked, ["blob:https://game.example/owned"]);
});

test("hash mismatch and unavailable hashing are distinct failures", async () => {
  const mismatchService = createAeroWebAudioService({
    audioContext: createFakeAudioContext(),
    hashBytes: async () => SHA_256_B
  });
  const mismatch = await mismatchService.load({
    ...createArrayBufferSource("mismatch"),
    expectedHash: { algorithm: "SHA-256", value: SHA_256_A }
  });
  assert.equal(mismatch.status.errorCode, "audio_hash_mismatch");

  const unavailableService = createAeroWebAudioService({
    audioContext: createFakeAudioContext(),
    hashBytes: null
  });
  const unavailable = await unavailableService.load({
    ...createArrayBufferSource("unavailable"),
    expectedHash: { algorithm: "SHA-256", value: SHA_256_A }
  });
  assert.equal(unavailable.status.errorCode, "audio_hash_unavailable");

  const rejectedService = createAeroWebAudioService({
    audioContext: createFakeAudioContext(),
    hashBytes: async () => {
      throw new DOMException("SubtleCrypto unavailable", "NotSupportedError");
    }
  });
  const rejected = await rejectedService.load({
    ...createArrayBufferSource("hash-rejected"),
    expectedHash: { algorithm: "SHA-256", value: SHA_256_A }
  });
  assert.equal(rejected.status.errorCode, "audio_hash_unavailable");
  assert.match(rejected.status.errorMessage ?? "", /verification failed/u);
});

test("decode failure reports unsupported encoded codec without trusting .egg extension", async () => {
  const audioContext = createFakeAudioContext({ decodeError: new DOMException("EncodingError") });
  const service = createAeroWebAudioService({
    audioContext,
    fetch: async () => new Response(new Uint8Array([9, 9, 9]))
  });
  const result = await service.load(createUrlSource("egg-song", "https://media.example/song.egg"));
  assert.equal(result.status.errorCode, "audio_decode_failed");
  assert.match(result.status.errorMessage ?? "", /\.egg/u);
  assert.match(result.status.errorMessage ?? "", /codec/u);
});

test("autoplay rejection is captured without advancing the gameplay clock", async () => {
  const audioContext = createFakeAudioContext({ resumeError: new DOMException("NotAllowedError") });
  const service = createAeroWebAudioService({ audioContext });
  await service.load({
    id: "autoplay-song",
    kind: "generated-silence",
    label: "Autoplay Song",
    durationSeconds: 20
  });
  const result = await service.play();
  assert.equal(result.status.errorCode, "audio_autoplay_blocked");
  assert.equal(result.status.autoplayState, "blocked");
  audioContext.advance(5);
  assert.equal(service.getClockSnapshot().positionSeconds, 0);
});

test("a late AudioContext resume completion cannot restart playback after pause", async () => {
  const resumeDeferred = createDeferredVoid();
  const audioContext = createFakeAudioContext({ resumeDeferred });
  const service = createAeroWebAudioService({ audioContext });
  await service.load({
    id: "late-resume",
    kind: "generated-silence",
    label: "Late Resume",
    durationSeconds: 10
  });

  const pendingPlay = service.play();
  await Promise.resolve();
  await service.pause();
  resumeDeferred.resolve();
  const stalePlay = await pendingPlay;

  assert.equal(stalePlay.stale, true);
  assert.equal(service.getStatus().state, "paused");
  assert.equal(audioContext.state, "suspended");
  audioContext.advance(5);
  assert.equal(service.getClockSnapshot().positionSeconds, 0);
});

test("late resume cannot override newer hidden, lease-release, or source-replacement intent", async () => {
  for (const transition of ["hidden", "lease-release", "source-replacement"]) {
    /** @type {Parameters<typeof createFakeAudioContext>[0]} */
    const contextOptions = {};
    const audioContext = createFakeAudioContext(contextOptions);
    const service = createAeroWebAudioService({ audioContext });
    await service.load({ id: `resume-${transition}`, kind: "generated-silence", label: transition, durationSeconds: 10 });
    await service.play();

    const resumeDeferred = createDeferredVoid();
    contextOptions.resumeDeferred = resumeDeferred;
    let pendingResume;
    if (transition === "hidden") {
      await service.setDocumentHidden(true);
      pendingResume = service.setDocumentHidden(false);
      await Promise.resolve();
      await service.setDocumentHidden(true);
    } else if (transition === "lease-release") {
      await service.pauseForLease();
      pendingResume = service.activateLease();
      await Promise.resolve();
      await service.releaseLease();
    } else {
      await service.pause();
      pendingResume = service.play();
      await Promise.resolve();
      await service.load({ id: "replacement", kind: "generated-silence", label: "Replacement", durationSeconds: 4 });
    }
    resumeDeferred.resolve();
    const stale = await pendingResume;

    assert.equal(stale.stale, true, transition);
    assert.equal(service.getClockSnapshot().playing, false, transition);
    assert.equal(audioContext.state, "suspended", transition);
    if (transition === "hidden") {
      assert.equal(service.getStatus().visibilityState, "hidden");
      assert.equal(service.getStatus().state, "paused");
    } else if (transition === "lease-release") {
      assert.equal(service.getStatus().leaseState, "released");
      assert.equal(service.getStatus().state, "paused");
    } else {
      assert.equal(service.getStatus().sourceId, "replacement");
      assert.equal(service.getStatus().state, "ready");
    }
  }
});

test("failed decode remains unplayable and cannot advance the public clock", async () => {
  const audioContext = createFakeAudioContext({ decodeError: new DOMException("EncodingError") });
  const service = createAeroWebAudioService({ audioContext });
  const failed = await service.load(createArrayBufferSource("failed-decode"));

  assert.equal(failed.status.state, "error");
  assert.equal(failed.status.errorCode, "audio_decode_failed");
  const denied = await service.play();
  audioContext.advance(5);
  assert.equal(denied.status.state, "error");
  assert.equal(denied.status.errorCode, "audio_decode_failed");
  assert.equal(service.getClockSnapshot().playing, false);
  assert.equal(service.getClockSnapshot().positionSeconds, 0);
  assert.equal(audioContext.createdNodes.length, 0);

  await service.pause();
  await service.stop();
  await service.seek(4);
  assert.equal(service.getStatus().state, "error");
  assert.equal(service.getStatus().errorCode, "audio_decode_failed", "transport controls must not erase load-failure truth");
  assert.equal(service.getClockSnapshot().positionSeconds, 0);
});

test("natural playback end disconnects its node once and remains stable through destroy", async () => {
  const audioContext = createFakeAudioContext({ decodedDurationSeconds: 10 });
  const service = createAeroWebAudioService({ audioContext });
  await service.load(createArrayBufferSource("natural-end"));
  await service.play();
  const node = audioContext.createdNodes[0];
  assert.ok(node?.onended);

  node.onended?.();
  assert.equal(service.getStatus().state, "stopped");
  assert.equal(service.getClockSnapshot().positionSeconds, 10);
  assert.equal(service.getClockSnapshot().playing, false);
  assert.equal(node.stopCalls, 0, "a naturally ended one-shot node is already stopped by the browser");
  assert.equal(node.disconnectCalls, 1);

  await service.destroy();
  assert.equal(node.stopCalls, 0);
  assert.equal(node.disconnectCalls, 1, "destroy must not retire an already-ended node twice");
});

test("encoded short audio retains an exact context-clock silent scoring tail and stale music ends cannot finish it", async () => {
  const audioContext = createFakeAudioContext({ decodedDurationSeconds: 2 });
  const service = createAeroWebAudioService({ audioContext });
  const bytes = createArrayBufferSource("short-tail");
  await service.load(bytes, { minimumDurationSeconds: 3 });
  assert.equal(service.getSource()?.durationSeconds, 2, "decoded music metadata is unchanged");
  assert.equal(service.getStatus().durationSeconds, 3);
  await service.play();
  const music = audioContext.createdNodes[0];
  const tail = audioContext.createdNodes[1];
  assert.equal(music?.buffer?.duration, 2);
  assert.equal(tail?.buffer?.duration, 1 / 48000);
  assert.deepEqual(tail?.connections, [], "silent scheduling source is never audible");
  assert.equal(tail?.startWhen, 2);
  assert.equal(tail?.startDuration, 1);
  assert.equal(tail?.loop, true);
  audioContext.advance(2);
  const staleMusicEnd = music?.onended;
  staleMusicEnd?.();
  assert.equal(music?.disconnectCalls, 1);
  assert.equal(service.getStatus().state, "playing");
  audioContext.advance(0.5);
  assert.equal(service.getClockSnapshot().positionSeconds, 2.5);
  staleMusicEnd?.();
  assert.equal(service.getStatus().state, "playing");
  audioContext.advance(0.5);
  tail?.onended?.();
  assert.equal(service.getStatus().state, "stopped");
  assert.equal(service.getClockSnapshot().positionSeconds, 3);
  assert.equal(service.getClockSnapshot().playing, false);
  assert.equal(tail?.stopCalls, 0);
  assert.equal(tail?.disconnectCalls, 1);
  await service.releaseLease();
  assert.equal(service.getStatus().state, "stopped");
  assert.equal(service.getStatus().leaseState, "released");
});

test("seek into silent tail, pause, resume, visibility, lease and destroy retain truthful ownership", async () => {
  const audioContext = createFakeAudioContext({ decodedDurationSeconds: 2 });
  const service = createAeroWebAudioService({ audioContext });
  await service.load(createArrayBufferSource("tail-controls"), { minimumDurationSeconds: 3 });
  await service.play();
  const oldTailEnd = audioContext.createdNodes[1]?.onended;
  await service.seek(2.25);
  assert.equal(audioContext.createdNodes.length, 3, "seek past music EOF creates only silent tail");
  assert.equal(audioContext.createdNodes[2]?.startWhen, 0);
  assert.equal(audioContext.createdNodes[2]?.startDuration, 0.75);
  oldTailEnd?.();
  assert.equal(service.getStatus().state, "playing", "retired tail cannot finish new intent");
  audioContext.advance(0.25);
  await service.pause();
  audioContext.advance(5);
  assert.equal(service.getClockSnapshot().positionSeconds, 2.5);
  await service.play();
  assert.equal(audioContext.createdNodes.length, 4);
  await service.setDocumentHidden(true);
  assert.equal(service.getStatus().state, "paused");
  await service.setDocumentHidden(false);
  assert.equal(service.getStatus().state, "playing");
  await service.pauseForLease();
  assert.equal(service.getStatus().leaseState, "inactive");
  await service.activateLease();
  assert.equal(service.getStatus().state, "playing");
  const pendingEnd = audioContext.createdNodes.at(-1)?.onended;
  await service.destroy();
  pendingEnd?.();
  assert.equal(service.getStatus().state, "destroyed");
  assert.ok(audioContext.createdNodes.every(node => node.disconnected));
});

test("minimum scoring duration is opt-in, bounded, and rejected before mutating a loaded source", async () => {
  const audioContext = createFakeAudioContext({ decodedDurationSeconds: 2 });
  const service = createAeroWebAudioService({ audioContext });
  const source = createArrayBufferSource("no-tail");
  await service.load(source);
  await service.play();
  assert.equal(audioContext.createdNodes.length, 1);
  await service.stop();
  for (const invalid of [NaN, Infinity, -1, 86401, "3", null]) {
    await assert.rejects(service.load(source, { minimumDurationSeconds: /** @type {number} */ (invalid) }), /minimumDurationSeconds/u);
    assert.equal(service.getStatus().sourceId, "no-tail");
  }
  await service.load(source, { minimumDurationSeconds: 1 });
  await service.play();
  assert.equal(audioContext.createdNodes.length, 2, "minimum below decoded duration needs no extra node");
  assert.equal(service.getStatus().durationSeconds, 2);
  assert.equal(service.getSource()?.durationSeconds, 2);
});

test("ensureMinimumDurationSeconds extends ready and paused sources without re-decode or music restart", async () => {
  const audioContext = createFakeAudioContext({ decodedDurationSeconds: 2 });
  const service = createAeroWebAudioService({ audioContext });
  await service.load(createArrayBufferSource("switch-before-play"));
  assert.equal(service.ensureMinimumDurationSeconds(3).durationSeconds, 3);
  assert.equal(service.ensureMinimumDurationSeconds(2).durationSeconds, 3, "later variants cannot shorten the clock");
  assert.equal(service.getSource()?.durationSeconds, 2);
  assert.equal(audioContext.decodeCalls, 1);
  assert.equal(audioContext.createdNodes.length, 0);
  await service.play();
  const music = audioContext.createdNodes[0];
  audioContext.advance(2);
  music?.onended?.();
  audioContext.advance(0.25);
  await service.pause();
  const frozen = service.getClockSnapshot().positionSeconds;
  assert.equal(frozen, 2.25);
  assert.equal(service.ensureMinimumDurationSeconds(4).durationSeconds, 4);
  assert.equal(service.getClockSnapshot().positionSeconds, frozen);
  assert.equal(service.getClockSnapshot().playing, false);
  await service.play();
  assert.equal(audioContext.createdNodes.length, 3, "paused silent tail resumes without replaying music");
  assert.equal(audioContext.createdNodes[2]?.startDuration, 1.75);
  audioContext.advance(1.75);
  audioContext.createdNodes[2]?.onended?.();
  assert.equal(service.getStatus().state, "stopped");
  assert.equal(service.getClockSnapshot().positionSeconds, 4);
  assert.equal(audioContext.decodeCalls, 1);
});

test("extension during music and silent tail replaces only tail schedule; stale ends are ignored", async () => {
  const audioContext = createFakeAudioContext({ decodedDurationSeconds: 2 });
  const service = createAeroWebAudioService({ audioContext });
  await service.load(createArrayBufferSource("variant-switch"), { minimumDurationSeconds: 3 });
  await service.play();
  const music = audioContext.createdNodes[0];
  const firstTail = audioContext.createdNodes[1];
  const obsoleteEnd = firstTail?.onended;
  audioContext.advance(1);
  const before = service.getClockSnapshot();
  assert.equal(service.ensureMinimumDurationSeconds(4).durationSeconds, 4);
  assert.equal(service.getClockSnapshot().positionSeconds, before.positionSeconds);
  assert.equal(audioContext.createdNodes[0], music);
  assert.equal(music?.stopCalls, 0);
  assert.equal(audioContext.decodeCalls, 1);
  assert.equal(firstTail?.stopCalls, 1);
  assert.equal(audioContext.createdNodes[2]?.startWhen, 2);
  assert.equal(audioContext.createdNodes[2]?.startDuration, 2);
  obsoleteEnd?.();
  assert.equal(service.getStatus().state, "playing");
  audioContext.advance(1);
  music?.onended?.();
  audioContext.advance(0.25);
  const oldTail = audioContext.createdNodes[2];
  const staleTailEnd = oldTail?.onended;
  assert.equal(service.ensureMinimumDurationSeconds(5).durationSeconds, 5);
  assert.equal(oldTail?.stopCalls, 1);
  assert.equal(audioContext.createdNodes[3]?.startWhen, 2.25);
  assert.equal(audioContext.createdNodes[3]?.startDuration, 2.75);
  staleTailEnd?.();
  assert.equal(service.getStatus().state, "playing");
  audioContext.advance(2.75);
  audioContext.createdNodes[3]?.onended?.();
  assert.equal(service.getStatus().state, "stopped");
  assert.equal(service.getClockSnapshot().positionSeconds, 5);
  assert.equal(service.ensureMinimumDurationSeconds(4).durationSeconds, 5);
  assert.throws(() => service.ensureMinimumDurationSeconds(6), /naturally ended/u);
});

test("extension is rejected before source load, after destruction, and for generated silence or invalid values", async () => {
  const audioContext = createFakeAudioContext({ decodedDurationSeconds: 2 });
  const service = createAeroWebAudioService({ audioContext });
  assert.throws(() => service.ensureMinimumDurationSeconds(3), /decoded encoded/u);
  await service.load(createArrayBufferSource("validation"));
  for (const value of [undefined, null, NaN, Infinity, -1, 86401, "3"]) {
    assert.throws(() => service.ensureMinimumDurationSeconds(/** @type {number} */ (value)), /minimumDurationSeconds/u);
    assert.equal(service.getStatus().durationSeconds, 2);
  }
  await service.load({ id: "silence", kind: "generated-silence", label: "Silence", durationSeconds: 2 });
  assert.throws(() => service.ensureMinimumDurationSeconds(3), /decoded encoded/u);
  await service.destroy();
  assert.throws(() => service.ensureMinimumDurationSeconds(3), /decoded encoded/u);
});

test("source-node create, connect, and start failures report context truth without leaking partial nodes", async () => {
  for (const phase of ["create", "connect", "start"]) {
    const failure = new DOMException(`${phase} failed`, "InvalidStateError");
    const audioContext = createFakeAudioContext({
      createNodeError: phase === "create" ? failure : undefined,
      connectError: phase === "connect" ? failure : undefined,
      startError: phase === "start" ? failure : undefined
    });
    const service = createAeroWebAudioService({ audioContext });
    await service.load(createArrayBufferSource(`${phase}-failure`));
    const failed = await service.play();
    const node = audioContext.createdNodes[0];

    assert.equal(failed.status.state, "error", phase);
    assert.equal(failed.status.errorCode, "audio_context_failed", phase);
    assert.equal(service.getClockSnapshot().playing, false, phase);
    assert.equal(audioContext.state, "suspended", `${phase} context must not remain running after failed playback`);
    if (phase === "create") {
      assert.equal(node, undefined);
    } else {
      assert.equal(node?.stopCalls, 1, phase);
      assert.equal(node?.disconnectCalls, 1, phase);
    }
    await service.destroy();
    if (node) {
      assert.equal(node.stopCalls, 1, `${phase} destroy stop exactness`);
      assert.equal(node.disconnectCalls, 1, `${phase} destroy disconnect exactness`);
    }
  }
});

test("newer playback intent wins when older pause, stop, visibility, or lease suspension settles late", async () => {
  for (const transition of ["pause", "stop", "visibility", "lease"]) {
    const suspendDeferred = createDeferredVoid();
    const audioContext = createFakeAudioContext({ suspendDeferred });
    const service = createAeroWebAudioService({ audioContext });
    await service.load(createArrayBufferSource(`race-${transition}`));
    await service.play();

    let pendingTransition;
    let newerPlay;
    if (transition === "pause") {
      pendingTransition = service.pause();
      await Promise.resolve();
      newerPlay = service.play();
    } else if (transition === "stop") {
      pendingTransition = service.stop();
      await Promise.resolve();
      newerPlay = service.play();
    } else if (transition === "visibility") {
      pendingTransition = service.setDocumentHidden(true);
      await Promise.resolve();
      newerPlay = service.setDocumentHidden(false);
    } else {
      pendingTransition = service.pauseForLease();
      await Promise.resolve();
      newerPlay = service.activateLease();
    }

    await Promise.resolve();
    suspendDeferred.resolve();
    const staleTransition = await pendingTransition;
    await newerPlay;
    assert.equal(staleTransition.stale, transition === "stop", `${transition} stale result truth`);
    assert.equal(service.getStatus().state, "playing", `${transition} must not override newer play`);
    assert.equal(audioContext.state, "running", `${transition} must not leave context suspended`);
    assert.equal(service.getClockSnapshot().playing, true, `${transition} clock must agree with state`);
    await service.destroy();
  }
});

test("lease release remains terminal when an older lease pause settles later", async () => {
  const suspendDeferred = createDeferredVoid();
  const audioContext = createFakeAudioContext({ suspendDeferred });
  const service = createAeroWebAudioService({ audioContext });
  await service.load(createArrayBufferSource("lease-release-race"));
  await service.play();
  audioContext.advance(2);

  const pendingPause = service.pauseForLease();
  await Promise.resolve();
  const pendingRelease = service.releaseLease();
  await Promise.resolve();
  suspendDeferred.resolve();
  await pendingPause;
  await pendingRelease;

  assert.equal(service.getStatus().leaseState, "released");
  assert.equal(service.getStatus().state, "paused");
  assert.equal(service.getClockSnapshot().playing, false);
  assert.equal(service.getClockSnapshot().positionSeconds, 2);
  assert.equal(audioContext.state, "suspended");
});

test("pause, visibility, and lease changes do not discard the current pending decode", async () => {
  for (const transition of ["pause", "visibility", "lease"]) {
    const decodeDeferred = createDeferredDecode();
    const audioContext = createFakeAudioContext({ decodeDeferred });
    const service = createAeroWebAudioService({ audioContext });
    const pendingLoad = service.load(createArrayBufferSource(`pending-${transition}`));
    await Promise.resolve();

    if (transition === "pause") {
      await service.pause();
    } else if (transition === "visibility") {
      await service.setDocumentHidden(true);
    } else {
      await service.pauseForLease();
    }
    decodeDeferred.resolve({ duration: 12 });
    const loaded = await pendingLoad;

    assert.equal(loaded.stale, false, `${transition} must not supersede the source generation`);
    assert.equal(service.getStatus().state, "ready");
    assert.equal(service.getStatus().durationSeconds, 12);
    assert.equal(audioContext.decodeCalls, 1);
    if (transition === "visibility") {
      assert.equal(service.getStatus().visibilityState, "hidden");
    }
    if (transition === "lease") {
      assert.equal(service.getStatus().leaseState, "inactive");
    }
    await service.destroy();
  }
});

test("caller cancellation during decode remains explicit and leaves no playable clock", async () => {
  const decodeDeferred = createDeferredDecode();
  const audioContext = createFakeAudioContext({ decodeDeferred });
  const service = createAeroWebAudioService({ audioContext });
  const controller = new AbortController();
  const pending = service.load(createArrayBufferSource("caller-abort"), { signal: controller.signal });
  await Promise.resolve();
  controller.abort();
  decodeDeferred.resolve({ duration: 20 });
  const cancelled = await pending;

  assert.equal(cancelled.stale, false);
  assert.equal(cancelled.status.state, "error");
  assert.equal(cancelled.status.errorCode, "audio_operation_aborted");
  assert.equal(service.getClockSnapshot().playing, false);
  assert.equal((await service.play()).status.errorCode, "audio_operation_aborted");
});

test("per-instance services isolate clocks, nodes, sources, and teardown", async () => {
  const firstContext = createFakeAudioContext({ decodedDurationSeconds: 30 });
  const secondContext = createFakeAudioContext({ decodedDurationSeconds: 60 });
  const first = createAeroWebAudioService({ audioContext: firstContext });
  const second = createAeroWebAudioService({ audioContext: secondContext });
  first.setMix({ musicVolume: 0.2, sfxVolume: 0.8 });
  assert.deepEqual(second.getMixSnapshot(), { musicVolume: 0.5, sfxVolume: 0.5 });
  assert.notEqual(firstContext.createdGainNodes[0], secondContext.createdGainNodes[0]);
  await first.load(createArrayBufferSource("first"));
  await second.load(createArrayBufferSource("second"));
  await first.play();
  firstContext.advance(3);

  assert.equal(first.getClockSnapshot().positionSeconds, 3);
  assert.equal(second.getClockSnapshot().positionSeconds, 0);
  assert.equal(first.getSource()?.id, "first");
  assert.equal(second.getSource()?.id, "second");
  await first.destroy();
  assert.equal(first.getStatus().state, "destroyed");
  assert.ok(firstContext.createdGainNodes.every(node => node.disconnected));
  assert.ok(secondContext.createdGainNodes.every(node => !node.disconnected));
  assert.equal(second.getStatus().state, "ready");
  assert.equal(secondContext.createdNodes.length, 0);
});

test("newer source generations supersede late hash and decode completion", async () => {
  for (const phase of ["hash", "decode"]) {
    const hashDeferred = createDeferredHash();
    const decodeDeferred = createDeferredDecode();
    const audioContext = createFakeAudioContext({ decodeDeferred: phase === "decode" ? decodeDeferred : undefined });
    const service = createAeroWebAudioService({
      audioContext,
      hashBytes: phase === "hash" ? async () => hashDeferred.promise : async () => SHA_256_A
    });
    const first = service.load({
      ...createArrayBufferSource(`late-${phase}`),
      expectedHash: { algorithm: "SHA-256", value: SHA_256_A }
    });
    await Promise.resolve();
    const current = await service.load({
      id: `current-${phase}`,
      kind: "generated-silence",
      label: `Current ${phase}`,
      durationSeconds: 8
    });
    if (phase === "hash") {
      hashDeferred.resolve(SHA_256_A);
    } else {
      decodeDeferred.resolve({ duration: 20 });
    }
    const stale = await first;

    assert.equal(current.status.sourceId, `current-${phase}`);
    assert.equal(stale.stale, true, phase);
    assert.equal(service.getStatus().sourceId, `current-${phase}`);
    assert.equal(service.getStatus().state, "ready");
    assert.equal(service.getStatus().durationSeconds, 8);
  }
});

test("a newer load aborts and supersedes late fetch completion", async () => {
  const deferred = createDeferredResponse();
  const service = createAeroWebAudioService({
    audioContext: createFakeAudioContext(),
    fetch: deferred.fetch
  });

  const first = service.load(createUrlSource("slow", "https://media.example/slow.ogg"));
  await Promise.resolve();
  const second = await service.load({
    id: "current",
    kind: "generated-silence",
    label: "Current",
    durationSeconds: 10
  });
  deferred.resolve(new Response(new Uint8Array([1, 2, 3])));
  const stale = await first;

  assert.equal(second.status.sourceId, "current");
  assert.equal(stale.stale, true);
  assert.equal(service.getStatus().sourceId, "current");
  assert.equal(deferred.signal?.aborted, true);
});

test("destroy aborts late decode, disconnects nodes, removes listeners, and closes only owned contexts", async () => {
  const decode = createDeferredDecode();
  const ownedContext = createFakeAudioContext({ decodeDeferred: decode });
  const visibility = createFakeVisibilityTarget(false);
  const service = createAeroWebAudioService({
    audioContextFactory: () => ownedContext,
    visibilityTarget: visibility
  });
  const pending = service.load(createArrayBufferSource("late-decode"));
  await Promise.resolve();
  const destroyed = await service.destroy();
  decode.resolve({ duration: 30 });
  const stale = await pending;

  assert.equal(destroyed.status.state, "destroyed");
  assert.equal(stale.stale, true);
  assert.equal(ownedContext.closeCalls, 1);
  assert.ok(ownedContext.createdGainNodes.every(node => node.disconnected));
  assert.equal(visibility.listenerCount(), 0);
  assert.equal((await service.destroy()).status.state, "destroyed");
  assert.equal(ownedContext.closeCalls, 1);

  const externalContext = createFakeAudioContext();
  const externalService = createAeroWebAudioService({ audioContext: externalContext });
  await externalService.load(createArrayBufferSource("active-before-destroy"));
  await externalService.play();
  const activeNode = externalContext.createdNodes[0];
  await externalService.destroy();
  assert.equal(activeNode?.stopped, true);
  assert.equal(activeNode?.disconnected, true);
  assert.equal(externalContext.closeCalls, 0, "externally owned AudioContext must not be closed");
});

test("timeline helpers convert beats and seconds", () => {
  const timeline = createSongTimeline({ bpm: 120, offsetSeconds: 1, durationSeconds: 60 });
  assert.equal(timeline.secondsToBeat(2), 2);
  assert.equal(timeline.beatToSeconds(4), 3);
  assert.equal(secondsToBeat(5, 60), 5);
  assert.equal(beatToSeconds(8, 120), 4);
});

test("playback clock resume preserves the exact held fractional offset", () => {
  const clock = createPlaybackClock({ durationSeconds: 270.7594375 });
  const contextTime = 5.621333333333333;
  clock.seek(123.624, contextTime);
  const held = clock.snapshot(contextTime).positionSeconds;
  clock.start(contextTime);
  assert.equal(clock.snapshot(contextTime).positionSeconds, held, "resume cannot move one floating-point bit backward");
  clock.pause(contextTime + 0.25);
  const paused = clock.snapshot(contextTime + 0.25).positionSeconds;
  clock.start(contextTime + 1);
  assert.equal(clock.snapshot(contextTime + 1).positionSeconds, paused);
  assert.ok(clock.snapshot(contextTime + 1 + 1 / 48000).positionSeconds > paused, "real forward context time still advances playback");
  assert.ok(clock.snapshot(contextTime + 0.5).positionSeconds < paused, "genuine context rollback remains visible, not clamped");
});

test("playback clock snapshots are immutable and deterministic", () => {
  const clock = createPlaybackClock({ durationSeconds: 10 });
  clock.seek(2, 0);
  clock.start(4);
  const snapshot = clock.snapshot(7);
  assert.deepEqual(snapshot, {
    contextTimeSeconds: 7,
    positionSeconds: 5,
    durationSeconds: 10,
    progress: 0.5,
    playing: true
  });
  assert.equal(Object.isFrozen(snapshot), true);
});

/**
 * @param {string} id
 * @returns {import("@aerobeat/web-audio").AudioSourceDescriptorInput}
 */
function createArrayBufferSource(id) {
  return {
    id,
    kind: "array-buffer",
    label: id,
    arrayBuffer: new Uint8Array([1, 2, 3]).buffer
  };
}

/**
 * @param {string} id
 * @param {string} url
 * @returns {import("@aerobeat/web-audio").AudioSourceDescriptorInput}
 */
function createUrlSource(id, url) {
  return { id, kind: "url", label: id, url };
}

/**
 * @typedef {import("@aerobeat/web-audio").AudioContextAdapter & {
 *   advance: (seconds: number) => void,
 *   createdNodes: FakeBufferSource[],
 *   createdGainNodes: FakeGainNode[],
 *   decodeCalls: number,
 *   closeCalls: number
 * }} FakeAudioContext
 */

/**
 * @typedef {import("@aerobeat/web-audio").AudioBufferSourceNodeAdapter & {
 *   started: boolean,
 *   stopped: boolean,
 *   disconnected: boolean,
 *   stopCalls: number,
 *   disconnectCalls: number,
 *   offset: number,
 *   startWhen: number,
 *   startDuration: number | undefined,
 *   connections: unknown[]
 * }} FakeBufferSource
 */

/**
 * @typedef {import("@aerobeat/web-audio").AudioGainNodeAdapter & {
 *   disconnected: boolean,
 *   disconnectCalls: number,
 *   connections: unknown[]
 * }} FakeGainNode
 */

/**
 * @param {{ decodedDurationSeconds?: number, resumeError?: Error, resumeDeferred?: ReturnType<typeof createDeferredVoid>, suspendDeferred?: ReturnType<typeof createDeferredVoid>, decodeError?: Error, decodeDeferred?: ReturnType<typeof createDeferredDecode>, createNodeError?: Error, connectError?: Error, startError?: Error, gainSupport?: boolean, gainCreateError?: Error, gainConnectError?: Error }} [options]
 * @returns {FakeAudioContext}
 */
function createFakeAudioContext(options = {}) {
  let currentTime = 0;
  let state = "suspended";
  let decodeCalls = 0;
  let closeCalls = 0;
  /** @type {FakeBufferSource[]} */
  const createdNodes = [];
  /** @type {FakeGainNode[]} */
  const createdGainNodes = [];
  /** @type {FakeAudioContext} */
  const context = {
    destination: Object.freeze({ id: "destination" }),
    get currentTime() {
      return currentTime;
    },
    get state() {
      return state;
    },
    get createdNodes() {
      return createdNodes;
    },
    get createdGainNodes() {
      return createdGainNodes;
    },
    get decodeCalls() {
      return decodeCalls;
    },
    get closeCalls() {
      return closeCalls;
    },
    async resume() {
      if (options.resumeError) {
        throw options.resumeError;
      }
      if (options.resumeDeferred) {
        await options.resumeDeferred.promise;
      }
      state = "running";
    },
    async suspend() {
      if (options.suspendDeferred) {
        await options.suspendDeferred.promise;
      }
      state = "suspended";
    },
    async close() {
      closeCalls += 1;
      state = "closed";
    },
    async decodeAudioData() {
      decodeCalls += 1;
      if (options.decodeError) {
        throw options.decodeError;
      }
      if (options.decodeDeferred) {
        return options.decodeDeferred.promise;
      }
      return { duration: options.decodedDurationSeconds ?? 30 };
    },
    sampleRate: 48000,
    createBuffer(_channels, length, sampleRate) {
      return { duration: length / sampleRate };
    },
    createBufferSource() {
      if (options.createNodeError) {
        throw options.createNodeError;
      }
      /** @type {FakeBufferSource} */
      const node = {
        buffer: null,
        playbackRate: { value: 1 },
        onended: null,
        started: false,
        stopped: false,
        disconnected: false,
        stopCalls: 0,
        disconnectCalls: 0,
        offset: 0,
        startWhen: 0,
        startDuration: undefined,
        connections: [],
        connect(destination) {
          if (options.connectError) {
            throw options.connectError;
          }
          node.connections.push(destination);
        },
        start(when = 0, offset = 0, duration) {
          if (options.startError) {
            throw options.startError;
          }
          node.started = true;
          node.offset = offset;
          node.startWhen = when;
          node.startDuration = duration;
        },
        stop() {
          node.stopCalls += 1;
          node.stopped = true;
        },
        disconnect() {
          node.disconnectCalls += 1;
          node.disconnected = true;
        }
      };
      createdNodes.push(node);
      return node;
    },
    createGain() {
      if (options.gainCreateError) throw options.gainCreateError;
      /** @type {FakeGainNode} */
      const node = {
        gain: { value: 1 },
        disconnected: false,
        disconnectCalls: 0,
        connections: [],
        connect(destination) {
          if (options.gainConnectError) throw options.gainConnectError;
          node.connections.push(destination);
        },
        disconnect() {
          node.disconnectCalls += 1;
          node.disconnected = true;
        }
      };
      createdGainNodes.push(node);
      return node;
    },
    advance(seconds) {
      currentTime += seconds;
    }
  };
  if (options.gainSupport === false) delete context.createGain;
  return context;
}

/**
 * @typedef {import("@aerobeat/web-audio").AudioMediaElementAdapter & {
 *   playCalls: number,
 *   deferSeek: boolean,
 *   playDeferred: ReturnType<typeof createDeferredVoid> | undefined,
 *   advance: (seconds: number) => void,
 *   emit: (event: string) => void,
 *   completeSeek: () => void,
 *   finish: (duration: number) => void,
 *   listenerCount: () => number
 * }} FakeMediaElement
 */

/** @returns {FakeMediaElement} */
function createFakeMediaElement() {
  let position = 0;
  /** @type {Map<string, Set<() => void>>} */
  const listeners = new Map();
  /** @type {FakeMediaElement} */
  const media = {
    src: "",
    preload: "",
    playbackRate: 1,
    preservesPitch: false,
    paused: true,
    ended: false,
    seeking: false,
    readyState: 1,
    error: null,
    playCalls: 0,
    deferSeek: false,
    playDeferred: undefined,
    get currentTime() { return position; },
    set currentTime(value) {
      position = value;
      media.ended = false;
      if (media.deferSeek) {
        media.seeking = true;
        media.emit("seeking");
      }
    },
    async play() {
      media.playCalls += 1;
      if (media.playDeferred) await media.playDeferred.promise;
      media.paused = false;
      media.emit("playing");
    },
    pause() { media.paused = true; },
    load() {},
    removeAttribute(name) { if (name === "src") media.src = ""; },
    addEventListener(name, listener) {
      let group = listeners.get(name);
      if (!group) { group = new Set(); listeners.set(name, group); }
      group.add(listener);
    },
    removeEventListener(name, listener) { listeners.get(name)?.delete(listener); },
    emit(name) { for (const listener of [...(listeners.get(name) ?? [])]) listener(); },
    advance(seconds) {
      // Deliberately independent of fake AudioContext time. Tests control stalls.
      if (!media.paused && !media.seeking && !media.ended) position += seconds * media.playbackRate;
    },
    completeSeek() { media.seeking = false; media.emit("seeked"); },
    finish(duration) {
      position = duration;
      media.ended = true;
      media.paused = true;
      media.emit("ended");
    },
    listenerCount() { return [...listeners.values()].reduce((count, group) => count + group.size, 0); }
  };
  return media;
}

/**
 * @param {Parameters<typeof createFakeAudioContext>[0]} [options]
 * @param {import("@aerobeat/web-audio").AeroWebAudioServiceOptions} [serviceOptions]
 */
function createNativeAudioFixture(options = {}, serviceOptions = {}) {
  const context = createFakeAudioContext(options);
  const media = createFakeMediaElement();
  /** @type {(import("@aerobeat/web-audio").AudioMediaSourceNodeAdapter & { connections: unknown[], disconnected: boolean })[]} */
  const mediaNodes = [];
  context.createMediaElementSource = actualMedia => {
    assert.equal(actualMedia, media);
    const node = {
      /** @type {unknown[]} */
      connections: [],
      disconnected: false,
      /** @param {unknown} destination */
      connect(destination) { node.connections.push(destination); node.disconnected = false; },
      disconnect() { node.disconnected = true; }
    };
    mediaNodes.push(node);
    return node;
  };
  const service = createAeroWebAudioService({ ...serviceOptions, audioContext: context, mediaElementFactory: () => media });
  return { context, media, mediaNodes, service };
}

/** Drain pending promise work without advancing either playback clock. */
async function settleNativeOperations() {
  await new Promise(resolve => setImmediate(resolve));
}

/**
 * @param {boolean} initiallyHidden
 * @returns {import("@aerobeat/web-audio").AudioVisibilityTarget & {
 *   setHidden: (hidden: boolean) => void,
 *   settled: () => Promise<void>,
 *   listenerCount: () => number
 * }}
 */
function createFakeVisibilityTarget(initiallyHidden) {
  let hidden = initiallyHidden;
  /** @type {Set<() => void>} */
  const listeners = new Set();
  return {
    get hidden() {
      return hidden;
    },
    addEventListener(_type, listener) {
      listeners.add(listener);
    },
    removeEventListener(_type, listener) {
      listeners.delete(listener);
    },
    setHidden(nextHidden) {
      hidden = nextHidden;
      for (const listener of listeners) {
        listener();
      }
    },
    async settled() {
      await new Promise(resolve => setImmediate(resolve));
    },
    listenerCount() {
      return listeners.size;
    }
  };
}

/**
 * @returns {{ fetch: import("@aerobeat/web-audio").AudioFetch, resolve: (response: Response) => void, signal: AbortSignal | undefined }}
 */
function createDeferredResponse() {
  /** @type {(response: Response) => void} */
  let resolveResponse = () => {};
  /** @type {AbortSignal | undefined} */
  let signal;
  const promise = new Promise(resolve => {
    resolveResponse = resolve;
  });
  return {
    async fetch(_url, init) {
      signal = init.signal;
      return promise;
    },
    resolve(response) {
      resolveResponse(response);
    },
    get signal() {
      return signal;
    }
  };
}

/**
 * @returns {{ promise: Promise<string>, resolve: (digest: string) => void }}
 */
function createDeferredHash() {
  /** @type {(digest: string) => void} */
  let resolveHash = () => {};
  const promise = new Promise(resolve => {
    resolveHash = resolve;
  });
  return { promise, resolve: resolveHash };
}

/**
 * @returns {{ promise: Promise<import("@aerobeat/web-audio").AudioBufferAdapter>, resolve: (buffer: import("@aerobeat/web-audio").AudioBufferAdapter) => void }}
 */
function createDeferredDecode() {
  /** @type {(buffer: import("@aerobeat/web-audio").AudioBufferAdapter) => void} */
  let resolveDecode = () => {};
  const promise = new Promise(resolve => {
    resolveDecode = resolve;
  });
  return { promise, resolve: resolveDecode };
}

/**
 * @returns {{ promise: Promise<void>, resolve: () => void }}
 */
function createDeferredVoid() {
  /** @type {() => void} */
  let resolveVoid = () => {};
  const promise = new Promise(resolve => {
    resolveVoid = () => resolve();
  });
  return { promise, resolve: resolveVoid };
}
