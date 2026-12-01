import { describe, it, expect } from "vitest";
import {
  solaTimeScale,
  detectAudioMimeType,
  toAudioDataUri,
  base64ToAudioBlob,
} from "../voiceGenderProcessor";

describe("voiceGenderProcessor", () => {
  it("detects WAV vs MP3 base64 headers cleanly", () => {
    const wavB64 = btoa("RIFF\x24\x00\x00\x00WAVEfmt ");
    const mp3B64 = btoa("ID3\x03\x00\x00");

    expect(detectAudioMimeType(wavB64)).toBe("audio/wav");
    expect(detectAudioMimeType(mp3B64)).toBe("audio/mpeg");
    expect(toAudioDataUri(wavB64)).toBe(`data:audio/wav;base64,${wavB64}`);
    expect(toAudioDataUri(mp3B64)).toBe(`data:audio/mpeg;base64,${mp3B64}`);
    expect(base64ToAudioBlob(wavB64).type).toBe("audio/wav");
  });

  it("compresses audio duration by scaleFactor via SOLA without NaNs or clipping", () => {
    const sampleRate = 24000;
    const durationSec = 0.6;
    const n = Math.round(sampleRate * durationSec);
    const input = new Float32Array(n);

    // Synthesize a 220 Hz voice-like harmonic signal
    for (let i = 0; i < n; i++) {
      const t = i / sampleRate;
      input[i] = 0.45 * Math.sin(2 * Math.PI * 220 * t) + 0.2 * Math.sin(2 * Math.PI * 440 * t);
    }

    const scaleFactor = 0.72;
    const out = solaTimeScale(input, sampleRate, scaleFactor);

    expect(out.length).toBe(Math.round(n * scaleFactor));

    let peak = 0;
    let energy = 0;
    for (let i = 0; i < out.length; i++) {
      expect(Number.isFinite(out[i])).toBe(true);
      const abs = Math.abs(out[i]);
      if (abs > peak) peak = abs;
      energy += out[i] * out[i];
    }

    expect(peak).toBeLessThanOrEqual(1.0);
    expect(energy).toBeGreaterThan(0);
  });
});
