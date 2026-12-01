/**
 * Time-Preserving Male Voice Transformer (SOLA Pitch & Formant Shifter + Broadcast EQ)
 *
 * Converts high-pitched female TTS voices (e.g. Google native TTS fallback when no
 * ElevenLabs key is present, or Gujarati/Urdu native TTS) into an authentic, natural,
 * warm Male baritone voice while preserving 100% of original duration and speech tempo.
 */

export function detectAudioMimeType(base64: string): "audio/wav" | "audio/mpeg" {
  const clean = (base64.includes(",") ? base64.split(",")[1] : base64).trim();
  // RIFF header ("RIFF") encodes to "UklGR" in base64
  if (clean.startsWith("UklGR")) {
    return "audio/wav";
  }
  return "audio/mpeg";
}

export function toAudioDataUri(base64: string): string {
  if (!base64) return "";
  if (base64.startsWith("data:")) return base64;
  const mime = detectAudioMimeType(base64);
  return `data:${mime};base64,${base64}`;
}

export function base64ToAudioBlob(base64: string): Blob {
  const clean = (base64.includes(",") ? base64.split(",")[1] : base64).replace(/\s+/g, "");
  const mime = detectAudioMimeType(clean);
  const byteChars = atob(clean);
  const byteNumbers = new Uint8Array(byteChars.length);
  for (let i = 0; i < byteChars.length; i++) {
    byteNumbers[i] = byteChars.charCodeAt(i);
  }
  return new Blob([byteNumbers], { type: mime });
}

/**
 * Synchronized Overlap-Add (SOLA) time-scale modification.
 * Compresses/expands duration by `scaleFactor` while keeping pitch untouched,
 * aligning glottal pulses via cross-correlation to prevent metallic/robotic phasing.
 */
export function solaTimeScale(
  input: Float32Array,
  sampleRate: number,
  scaleFactor: number
): Float32Array {
  const n = input.length;
  if (n < sampleRate * 0.08 || Math.abs(scaleFactor - 1) < 0.01) {
    return new Float32Array(input);
  }

  const winLen = Math.max(256, Math.round(sampleRate * 0.042)); // ~42ms window
  const analysisHop = Math.max(64, Math.round(winLen * 0.4));
  const synthesisHop = Math.max(48, Math.min(winLen - 64, Math.round(analysisHop * scaleFactor)));
  const searchRadius = Math.max(32, Math.round(sampleRate * 0.01)); // +/- 10ms phase alignment window

  const outLen = Math.max(winLen, Math.round(n * scaleFactor));
  const output = new Float32Array(outLen + winLen);
  const norm = new Float32Array(outLen + winLen);

  // Copy initial window
  const firstCopy = Math.min(winLen, n);
  for (let i = 0; i < firstCopy; i++) {
    output[i] = input[i];
    norm[i] = 1;
  }

  let inPos = analysisHop;
  let outPos = synthesisHop;

  while (inPos + winLen <= n && outPos < outLen) {
    const overlapLen = Math.max(64, Math.min(winLen - synthesisHop, Math.round(winLen * 0.5)));

    // Find optimal lag around outPos that maximizes cross-correlation with previous frame tail
    let bestOffset = 0;
    let bestCorr = -Infinity;
    const minSearch = Math.max(0, inPos - searchRadius);
    const maxSearch = Math.min(n - winLen, inPos + searchRadius);

    for (let cand = minSearch; cand <= maxSearch; cand += 2) {
      let num = 0;
      let denA = 0;
      let denB = 0;
      for (let j = 0; j < overlapLen; j += 2) {
        const a = norm[outPos + j] > 0 ? output[outPos + j] / norm[outPos + j] : 0;
        const b = input[cand + j];
        num += a * b;
        denA += a * a;
        denB += b * b;
      }
      const denom = Math.sqrt(denA * denB) + 1e-9;
      const score = num / denom;
      if (score > bestCorr) {
        bestCorr = score;
        bestOffset = cand - inPos;
      }
    }

    const srcStart = Math.max(0, Math.min(n - winLen, inPos + bestOffset));

    // Raised-cosine crossfade in the overlap region, full gain for the tail
    for (let i = 0; i < winLen; i++) {
      let w = 1.0;
      if (i < overlapLen) {
        w = 0.5 * (1 - Math.cos((Math.PI * i) / overlapLen));
      }
      if (i < overlapLen && norm[outPos + i] > 0) {
        const prev = output[outPos + i] / norm[outPos + i];
        output[outPos + i] = prev * (1 - w) + input[srcStart + i] * w;
        norm[outPos + i] = 1;
      } else {
        output[outPos + i] += input[srcStart + i];
        norm[outPos + i] += 1;
      }
    }

    inPos += analysisHop;
    outPos += synthesisHop;
  }

  const finalOut = new Float32Array(outLen);
  for (let i = 0; i < outLen; i++) {
    finalOut[i] = norm[i] > 0 ? output[i] / norm[i] : 0;
  }
  return finalOut;
}

/**
 * Encodes an AudioBuffer into standard 16-bit PCM WAV base64.
 */
function audioBufferToWavBase64(buffer: AudioBuffer): string {
  const numChannels = 1; // Mono speech
  const sampleRate = buffer.sampleRate;
  const samples = buffer.getChannelData(0);
  const dataLength = samples.length * 2;
  const wavBuffer = new ArrayBuffer(44 + dataLength);
  const view = new DataView(wavBuffer);

  const writeStr = (offset: number, str: string) => {
    for (let i = 0; i < str.length; i++) {
      view.setUint8(offset + i, str.charCodeAt(i));
    }
  };

  writeStr(0, "RIFF");
  view.setUint32(4, 36 + dataLength, true);
  writeStr(8, "WAVE");
  writeStr(12, "fmt ");
  view.setUint32(16, 16, true); // PCM chunk size
  view.setUint16(20, 1, true); // PCM format
  view.setUint16(22, numChannels, true);
  view.setUint32(24, sampleRate, true);
  view.setUint32(28, sampleRate * numChannels * 2, true);
  view.setUint16(32, numChannels * 2, true);
  view.setUint16(34, 16, true); // 16-bit
  writeStr(36, "data");
  view.setUint32(40, dataLength, true);

  let offset = 44;
  for (let i = 0; i < samples.length; i++) {
    const s = Math.max(-1, Math.min(1, samples[i]));
    view.setInt16(offset, s < 0 ? s * 0x8000 : s * 0x7fff, true);
    offset += 2;
  }

  const bytes = new Uint8Array(wavBuffer);
  let binary = "";
  const chunkSize = 0x8000;
  for (let i = 0; i < bytes.length; i += chunkSize) {
    binary += String.fromCharCode(...bytes.subarray(i, i + chunkSize));
  }
  return btoa(binary);
}

/**
 * Converts a female TTS base64 audio track into a natural warm Male baritone track
 * without altering speech duration or speed.
 */
export async function transformAudioToMaleVoice(
  audioBase64: string,
  pitchFactor = 0.72
): Promise<string> {
  if (typeof window === "undefined" || !audioBase64) return audioBase64;

  const AudioCtx =
    window.AudioContext ||
    (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
  const OfflineCtx =
    window.OfflineAudioContext ||
    (window as unknown as { webkitOfflineAudioContext: typeof OfflineAudioContext }).webkitOfflineAudioContext;

  if (!AudioCtx || !OfflineCtx) return audioBase64;

  let tempCtx: AudioContext | null = null;
  try {
    const blob = base64ToAudioBlob(audioBase64);
    const arrayBuffer = await blob.arrayBuffer();

    tempCtx = new AudioCtx();
    const decoded = await tempCtx.decodeAudioData(arrayBuffer.slice(0));
    const sampleRate = decoded.sampleRate;
    const origSamples = decoded.getChannelData(0);

    // 1. SOLA compress to `pitchFactor * length` keeping original pitch intact
    const solaCompressed = solaTimeScale(origSamples, sampleRate, pitchFactor);

    // 2. Play compressed buffer at `playbackRate = pitchFactor` into an OfflineAudioContext
    //    of EXACT `origSamples.length` -> restores exact duration while lowering pitch & formants!
    const offlineCtx = new OfflineCtx(1, origSamples.length, sampleRate);
    const solaBuffer = offlineCtx.createBuffer(1, solaCompressed.length, sampleRate);
    solaBuffer.getChannelData(0).set(solaCompressed);

    const source = offlineCtx.createBufferSource();
    source.buffer = solaBuffer;
    source.playbackRate.value = pitchFactor;

    // 3. Warm Male Broadcast Voice EQ chain
    const highpass = offlineCtx.createBiquadFilter();
    highpass.type = "highpass";
    highpass.frequency.value = 72;

    const chestWarmth = offlineCtx.createBiquadFilter();
    chestWarmth.type = "peaking";
    chestWarmth.frequency.value = 145;
    chestWarmth.Q.value = 1.0;
    chestWarmth.gain.value = 3.5;

    const midClarity = offlineCtx.createBiquadFilter();
    midClarity.type = "peaking";
    midClarity.frequency.value = 2600;
    midClarity.Q.value = 1.2;
    midClarity.gain.value = -1.8;

    const presence = offlineCtx.createBiquadFilter();
    presence.type = "peaking";
    presence.frequency.value = 4600;
    presence.Q.value = 1.0;
    presence.gain.value = 1.5;

    const makeupGain = offlineCtx.createGain();
    makeupGain.gain.value = 1.12;

    source.connect(highpass);
    highpass.connect(chestWarmth);
    chestWarmth.connect(midClarity);
    midClarity.connect(presence);
    presence.connect(makeupGain);
    makeupGain.connect(offlineCtx.destination);

    source.start(0);
    const rendered = await offlineCtx.startRendering();
    return audioBufferToWavBase64(rendered);
  } catch (err) {
    console.warn("Male voice transformation skipped (returning original audio):", err);
    return audioBase64;
  } finally {
    if (tempCtx) {
      try {
        await tempCtx.close();
      } catch {
        // ignore close error
      }
    }
  }
}
