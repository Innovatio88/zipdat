"use strict";
// Builds the MP4 on the device. The picture never changes, so a few seconds of video are encoded once and repeated for the
// whole song; each 4-second piece starts with a full picture (key frame), so it can be repeated and skipped to safely.
const FPS = 30, GOP = 120, LEAD = 3, MAX_SECONDS = 20 * 60;
const SHAPE = { tall: [1080, 1920], square: [1080, 1080], wide: [1920, 1080] };
const stopIf = signal => { if (signal.aborted) throw new DOMException("Cancelled", "AbortError"); };
const settle = (coder, max, failed) => new Promise((ok, no) => { (function look() { if (failed()) no(failed()); else if (coder.encodeQueueSize <= max) ok(); else setTimeout(look, 4); })(); });

// Fits the whole photo in the frame, over a blurred copy of itself.
function compose(canvas, img, shape) {
  const [w, h] = SHAPE[shape], g = canvas.getContext("2d", { alpha: false }), iw = img.naturalWidth || img.width, ih = img.naturalHeight || img.height;
  canvas.width = w; canvas.height = h;
  const put = k => g.drawImage(img, (w - iw * k) / 2, (h - ih * k) / 2, iw * k, ih * k);
  g.fillStyle = "#0C0220"; g.fillRect(0, 0, w, h);
  g.filter = "blur(40px) brightness(.55)"; put(Math.max(w / iw, h / ih) * 1.12); g.filter = "none";
  g.imageSmoothingQuality = "high"; put(Math.min(w / iw, h / ih));
}

async function pick(Coder, list) {
  for (const c of list) try { if ((await Coder.isConfigSupported(c.config)).supported) return c; } catch (e) { /* try the next one */ }
  return null;
}

async function encodePicture(canvas, signal) {
  const { width, height } = canvas, base = { width, height, framerate: FPS, bitrate: 3e6, bitrateMode: "variable" };
  const choice = await pick(VideoEncoder, [...["avc1.640028", "avc1.4d0028", "avc1.42e028", "avc1.42001f"].map(codec => ({ kind: "avc", config: { ...base, codec } })), { kind: "vp9", config: { ...base, codec: "vp09.00.40.08" } }]);
  if (!choice) throw new Error("This browser can't make video. Update your browser and try again.");
  const out = []; let meta = null, bad = null;
  const enc = new VideoEncoder({ error: e => bad = e, output: (chunk, m) => { if (m?.decoderConfig) meta = m; const data = new Uint8Array(chunk.byteLength); chunk.copyTo(data); out.push({ data, type: chunk.type }); } });
  try {
    enc.configure(choice.config);
    for (let i = 0; i < GOP * LEAD; i++) {
      stopIf(signal);
      const f = new VideoFrame(canvas, { timestamp: Math.round(i * 1e6 / FPS), duration: Math.round(1e6 / FPS) });
      enc.encode(f, { keyFrame: i % GOP === 0 }); f.close();
      await settle(enc, 6, () => bad);
    }
    await enc.flush(); if (bad) throw bad;
  } finally { if (enc.state !== "closed") enc.close(); }
  if (out.length !== GOP * LEAD || !meta) throw new Error(`The video encoder skipped pictures (${out.length} of ${GOP * LEAD}).`);
  if (out[GOP].type !== "key" || out[GOP * 2].type !== "key") throw new Error("The video encoder ignored key frames.");
  return { kind: choice.kind, codec: choice.config.codec, meta, loop: out.slice(GOP) };  // the first piece is skipped: quality is still settling
}

async function makeVideo({ canvas, file, signal, progress }) {
  if (!("VideoEncoder" in self) || !("AudioEncoder" in self)) throw new Error("This browser can't make video. Open Zipdat in Chrome, Brave or Vanadium.");
  progress(0, "Reading MP3");
  const raw = await file.arrayBuffer(); stopIf(signal);
  let sound;
  try { sound = await new OfflineAudioContext(2, 1, 48000).decodeAudioData(raw); } catch (e) { throw new Error("That audio file couldn't be read. Try another MP3."); }
  stopIf(signal);
  if (sound.duration > MAX_SECONDS) throw new Error("That track is over 20 minutes, which is the limit.");
  progress(.05, "Making video");
  const pic = await encodePicture(canvas, signal);
  const ch = Math.min(2, sound.numberOfChannels), rate = sound.sampleRate, base = { sampleRate: rate, numberOfChannels: ch };
  const choice = await pick(AudioEncoder, [{ kind: "aac", config: { ...base, codec: "mp4a.40.2", bitrate: 192000 } }, { kind: "aac", config: { ...base, codec: "mp4a.40.2", bitrate: 128000 } }, { kind: "opus", config: { ...base, codec: "opus", bitrate: 160000 } }]);
  if (!choice) throw new Error("This browser can't save sound into a video.");
  const target = new Mp4Muxer.ArrayBufferTarget(), total = Math.max(1, Math.round(sound.duration * FPS));
  const mux = new Mp4Muxer.Muxer({ target, fastStart: "in-memory", firstTimestampBehavior: "offset", video: { codec: pic.kind, width: canvas.width, height: canvas.height, frameRate: FPS }, audio: { codec: choice.kind, sampleRate: rate, numberOfChannels: ch } });
  let n = 0, bad = null;
  const pictures = until => { for (; n < total && n / FPS <= until; n++) { const c = pic.loop[n % pic.loop.length]; mux.addVideoChunkRaw(c.data, c.type, Math.round(n * 1e6 / FPS), Math.round(1e6 / FPS), n ? undefined : pic.meta); } };
  const enc = new AudioEncoder({ error: e => bad = e, output: (chunk, meta) => { try { pictures(chunk.timestamp / 1e6); mux.addAudioChunk(chunk, meta); } catch (e) { bad = bad || e; } } });
  try {
    enc.configure(choice.config);
    const step = Math.round(rate / 5);
    for (let at = 0; at < sound.length; at += step) {
      stopIf(signal);
      const len = Math.min(step, sound.length - at), data = new Float32Array(len * ch);
      for (let c = 0; c < ch; c++) data.set(sound.getChannelData(c).subarray(at, at + len), c * len);
      const a = new AudioData({ format: "f32-planar", sampleRate: rate, numberOfFrames: len, numberOfChannels: ch, timestamp: Math.round(at * 1e6 / rate), data });
      enc.encode(a); a.close();
      await settle(enc, 8, () => bad);
      progress(.2 + .78 * at / sound.length, "Making video");
      if (at % (step * 25) === 0) await new Promise(r => setTimeout(r));
    }
    await enc.flush(); if (bad) throw bad;
  } finally { if (enc.state !== "closed") enc.close(); }
  pictures(Infinity); mux.finalize(); progress(1, "Done");
  return { blob: new Blob([target.buffer], { type: "video/mp4" }), seconds: sound.duration, video: pic.codec, audio: choice.config.codec };
}
