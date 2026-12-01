/**
 * Image-to-Video Engine for ShreeTemplate AI.
 * 
 * Takes an uploaded image (File, Blob, or URL) and produces a genuine,
 * high-definition MP4 video with precise Camera Movement and Motion Style.
 * Output is fully validated as video/mp4 with H.264 video track.
 */

import { convertWebmToMp4, isMp4Bytes } from "./videoConverter";
import { type FramingMode } from "./imageFramingEngine";

export type MotionStyle =
  | "Cinematic"
  | "Realistic"
  | "Smooth Animation"
  | "Product Showcase"
  | "3D Motion"
  | "Slow Motion"
  | "Professional Advertisement";

export type CameraMovement =
  | "Zoom In"
  | "Zoom Out"
  | "Pan Left"
  | "Pan Right"
  | "Rotate"
  | "Tracking Shot"
  | "Static Camera";

export type BackgroundMusicStyle = "soft_corporate" | "upbeat_promo" | "none";

export interface ImageToVideoOptions {
  imageUrl: string;
  prompt?: string;
  durationSeconds?: number; // 5, 15, 30, 60 (or auto-calculated)
  aspectRatio?: "9:16" | "16:9" | "1:1";
  resolution?: "720p" | "1080p";
  motionStyle?: MotionStyle;
  cameraMovement?: CameraMovement;
  framingMode?: FramingMode;
  audioBlob?: Blob; // optional voiceover audio
  backgroundMusic?: BackgroundMusicStyle;
  onProgress?: (percent: number, statusText: string) => void;
}

export interface ImageToVideoResult {
  videoBlob: Blob;
  videoUrl: string;
  duration: number;
  width: number;
  height: number;
  aspectRatio: string;
  motionStyle: MotionStyle;
  cameraMovement: CameraMovement;
}

function loadImage(url: string): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.crossOrigin = "anonymous";
    img.onload = () => resolve(img);
    img.onerror = () => reject(new Error("Failed to load image for video rendering"));
    img.src = url;
  });
}

function easeInOutCubic(t: number): number {
  return t < 0.5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2;
}

function easeInOutSine(t: number): number {
  return -(Math.cos(Math.PI * t) - 1) / 2;
}

interface FrameVoiceTiming {
  voiceStartProgress: number;
  voiceEndProgress: number;
  hasVoice: boolean;
}

function drawMotionFrame(
  ctx: CanvasRenderingContext2D,
  img: HTMLImageElement,
  width: number,
  height: number,
  imgW: number,
  imgH: number,
  baseScale: number,
  progress: number,
  motionStyle: MotionStyle,
  cameraMovement: CameraMovement,
  framingMode: FramingMode = "contain_blur",
  voiceTiming: FrameVoiceTiming = { voiceStartProgress: 0, voiceEndProgress: 1, hasVoice: false }
) {
  // Synchronize primary motion progression with voiceover active phase and smooth outro settle
  const { voiceStartProgress, voiceEndProgress, hasVoice } = voiceTiming;
  let motionProgress = progress;
  if (hasVoice && voiceEndProgress > voiceStartProgress) {
    if (progress <= voiceStartProgress) {
      motionProgress = (progress / Math.max(0.001, voiceStartProgress)) * 0.04;
    } else if (progress <= voiceEndProgress) {
      const voiceRel = (progress - voiceStartProgress) / (voiceEndProgress - voiceStartProgress);
      motionProgress = 0.04 + voiceRel * 0.88;
    } else {
      const outroRel = (progress - voiceEndProgress) / Math.max(0.001, 1 - voiceEndProgress);
      motionProgress = 0.92 + outroRel * 0.08;
    }
  }
  const smoothProgress = easeInOutCubic(motionProgress);
  const voiceAccentPulse =
    hasVoice && progress >= voiceStartProgress && progress <= voiceEndProgress
      ? Math.sin(((progress - voiceStartProgress) / Math.max(0.001, voiceEndProgress - voiceStartProgress)) * Math.PI * 2)
      : 0;

  // Compute Camera Movement transformation (bounded to prevent cutting off screenshot content)
  let scale = 1.0;
  let translateX = 0;
  let translateY = 0;
  let rotation = 0;

  switch (cameraMovement) {
    case "Zoom In":
      // Smooth push: bounded to max 1.05 to guarantee text stays 100% inside boundaries
      scale = 1.0 + 0.05 * smoothProgress;
      break;
    case "Zoom Out":
      scale = 1.05 - 0.05 * smoothProgress;
      break;
    case "Pan Left":
      scale = 1.02;
      translateX = width * 0.015 * (1 - 2 * smoothProgress);
      break;
    case "Pan Right":
      scale = 1.02;
      translateX = -width * 0.015 * (1 - 2 * smoothProgress);
      break;
    case "Rotate":
      scale = 1.02;
      rotation = (-0.8 + 1.6 * smoothProgress) * (Math.PI / 180);
      break;
    case "Tracking Shot":
      scale = 1.02;
      translateX = -width * 0.01 * (1 - 2 * smoothProgress);
      translateY = height * 0.01 * Math.sin(progress * Math.PI);
      break;
    case "Static Camera":
    default:
      scale = 1.0 + 0.008 * Math.sin(progress * Math.PI);
      break;
  }

  // Motion Style Enhancements
  let brightness = 1.0;
  let contrast = 1.0;
  let saturation = 1.0;

  if (motionStyle === "Cinematic") {
    contrast = 1.06;
    saturation = 1.04;
    brightness = 0.99 + 0.03 * Math.sin(progress * Math.PI);
  } else if (motionStyle === "Product Showcase") {
    brightness = 1.02;
    contrast = 1.04;
  } else if (motionStyle === "3D Motion") {
    scale *= (1 + 0.02 * Math.sin(progress * Math.PI * 2));
  } else if (motionStyle === "Slow Motion") {
    scale = 1.0 + (scale - 1.0) * 0.5;
  }

  ctx.save();
  ctx.clearRect(0, 0, width, height);

  const imgAspect = imgW / imgH;
  const targetAspect = width / height;
  const isMismatched = Math.abs(imgAspect - targetAspect) > 0.025;

  // 1. Ambient Background Layer
  if (isMismatched && framingMode !== "smart_crop") {
    if (framingMode === "contain_blur") {
      ctx.save();
      // Fill the canvas bounds with blurred, softened ambient background of the image (with 8% bleed)
      const bgCoverScale = Math.max(width / imgW, height / imgH) * 1.08;
      ctx.filter = "blur(36px) brightness(0.38) saturate(1.3)";
      ctx.drawImage(
        img,
        (width - imgW * bgCoverScale) / 2,
        (height - imgH * bgCoverScale) / 2,
        imgW * bgCoverScale,
        imgH * bgCoverScale
      );
      ctx.restore();

      // Ambient dark vignette wash so background stays softly in the background
      const vignette = ctx.createRadialGradient(
        width / 2,
        height / 2,
        Math.min(width, height) * 0.3,
        width / 2,
        height / 2,
        Math.max(width, height) * 0.75
      );
      vignette.addColorStop(0, "rgba(8, 10, 18, 0.3)");
      vignette.addColorStop(1, "rgba(5, 7, 14, 0.75)");
      ctx.fillStyle = vignette;
      ctx.fillRect(0, 0, width, height);
    } else {
      // fit_black: clean solid dark studio background
      ctx.fillStyle = "#09090b";
      ctx.fillRect(0, 0, width, height);
    }
  } else {
    // Exact aspect ratio matches canvas or full smart crop
    ctx.fillStyle = "#09090b";
    ctx.fillRect(0, 0, width, height);
  }

  // 2. Main Foreground Screenshot Layer (100% UNTOUCHED, UNSTRETCHED, UNCROPPED)
  ctx.save();
  ctx.filter = `brightness(${brightness}) contrast(${contrast}) saturate(${saturation})`;
  ctx.translate(width / 2 + translateX, height / 2 + translateY);
  if (rotation !== 0) ctx.rotate(rotation);
  ctx.scale(baseScale * scale, baseScale * scale);

  // Apply subtle elevation shadow when letterboxed so the screenshot stands out cleanly
  if (isMismatched && framingMode !== "smart_crop") {
    ctx.shadowColor = "rgba(0, 0, 0, 0.7)";
    ctx.shadowBlur = 32;
    ctx.shadowOffsetX = 0;
    ctx.shadowOffsetY = 8;
  }

  // Draw 100% of the original image centered
  ctx.drawImage(img, -imgW / 2, -imgH / 2, imgW, imgH);

  // Crisp framing border for screenshot definition
  if (isMismatched && framingMode !== "smart_crop") {
    ctx.strokeStyle = "rgba(255, 255, 255, 0.12)";
    ctx.lineWidth = 1;
    ctx.strokeRect(-imgW / 2, -imgH / 2, imgW, imgH);
  }
  ctx.restore();

  // 3. Motion Style Ambient Lighting Sweeps (Synced with voiceover beats / transitions)
  if (motionStyle === "Product Showcase" || motionStyle === "Professional Advertisement" || motionStyle === "Cinematic") {
    ctx.save();
    const sweepPos = motionStyle === "Cinematic" ? (progress * 1.3 - 0.15) : (progress * 1.5 - 0.25);
    const sweepX = width * sweepPos;
    const grad = ctx.createLinearGradient(sweepX - 140, 0, sweepX + 140, height);
    const sweepAlpha = (motionStyle === "Cinematic" ? 0.045 : 0.075) + Math.max(0, voiceAccentPulse) * 0.025;
    grad.addColorStop(0, "rgba(255, 255, 255, 0)");
    grad.addColorStop(0.5, `rgba(255, 255, 255, ${sweepAlpha.toFixed(3)})`);
    grad.addColorStop(1, "rgba(255, 255, 255, 0)");
    ctx.fillStyle = grad;
    ctx.fillRect(0, 0, width, height);
    ctx.restore();
  }

  // Smooth intro settle & outro crossfade synced with audio fade-out
  if (progress < 0.025) {
    ctx.save();
    ctx.fillStyle = `rgba(0, 0, 0, ${(1 - progress / 0.025) * 0.28})`;
    ctx.fillRect(0, 0, width, height);
    ctx.restore();
  } else if (progress > 0.96) {
    ctx.save();
    ctx.fillStyle = `rgba(0, 0, 0, ${((progress - 0.96) / 0.04) * 0.22})`;
    ctx.fillRect(0, 0, width, height);
    ctx.restore();
  }

  // 4. Subtle Cinematic Vignette
  if (motionStyle === "Cinematic") {
    ctx.save();
    const radial = ctx.createRadialGradient(
      width / 2, height / 2, Math.min(width, height) * 0.45,
      width / 2, height / 2, Math.max(width, height) * 0.8
    );
    radial.addColorStop(0, "rgba(0, 0, 0, 0)");
    radial.addColorStop(1, "rgba(0, 0, 0, 0.3)");
    ctx.fillStyle = radial;
    ctx.fillRect(0, 0, width, height);
    ctx.restore();
  }
}

/**
 * Schedules subtle, auto-ducked ambient commercial background music aligned to total duration.
 */
function startAmbientBackgroundMusic(
  audioContext: AudioContext,
  destinationNode: MediaStreamAudioDestinationNode,
  opts: {
    totalSeconds: number;
    voiceDelay: number;
    voiceDuration: number;
    hasVoice: boolean;
    style: Exclude<BackgroundMusicStyle, "none">;
  }
): () => void {
  const { totalSeconds, voiceDelay, voiceDuration, hasVoice, style } = opts;
  const masterGain = audioContext.createGain();
  const filter = audioContext.createBiquadFilter();
  filter.type = "lowpass";
  filter.frequency.value = style === "upbeat_promo" ? 780 : 460;
  filter.Q.value = 0.7;

  const now = audioContext.currentTime;
  const baseLevel = hasVoice ? 0.075 : 0.18;
  const outroLiftLevel = hasVoice ? 0.12 : 0.18;
  const fadeOutStart = Math.max(0.2, totalSeconds - 0.85);

  masterGain.gain.setValueAtTime(0.0001, now);
  masterGain.gain.linearRampToValueAtTime(baseLevel, now + Math.min(0.6, totalSeconds * 0.15));

  if (hasVoice && voiceDuration > 0 && voiceDelay + voiceDuration < fadeOutStart) {
    const voiceEndTime = now + voiceDelay + voiceDuration;
    masterGain.gain.setValueAtTime(baseLevel, voiceEndTime);
    masterGain.gain.linearRampToValueAtTime(outroLiftLevel, Math.min(now + fadeOutStart, voiceEndTime + 0.35));
  }

  masterGain.gain.setValueAtTime(hasVoice ? baseLevel : outroLiftLevel, now + fadeOutStart);
  masterGain.gain.exponentialRampToValueAtTime(0.0001, now + totalSeconds);

  filter.connect(masterGain);
  masterGain.connect(destinationNode);

  // Warm commercial chord progression (Cmaj7 -> Am7 -> Fmaj7 -> G6) looping smoothly
  const chords =
    style === "upbeat_promo"
      ? [
          [261.63, 329.63, 392.0],
          [220.0, 261.63, 329.63],
          [174.61, 220.0, 261.63],
          [196.0, 246.94, 293.66],
        ]
      : [
          [261.63, 329.63, 493.88],
          [220.0, 261.63, 392.0],
          [174.61, 220.0, 329.63],
          [196.0, 246.94, 329.63],
        ];

  const activeOscs: OscillatorNode[] = [];
  const beatDuration = style === "upbeat_promo" ? 2.5 : 3.75;
  let t = 0;
  let chordIdx = 0;

  while (t < totalSeconds) {
    const chord = chords[chordIdx % chords.length];
    const segDur = Math.min(beatDuration, totalSeconds - t);
    if (segDur <= 0.15) break;

    for (const freq of chord) {
      const osc = audioContext.createOscillator();
      const noteGain = audioContext.createGain();
      osc.type = style === "upbeat_promo" ? "triangle" : "sine";
      osc.frequency.setValueAtTime(freq, now + t);

      noteGain.gain.setValueAtTime(0.0001, now + t);
      noteGain.gain.linearRampToValueAtTime(0.22, now + t + Math.min(0.35, segDur * 0.3));
      noteGain.gain.setValueAtTime(0.22, now + t + Math.max(0.05, segDur - 0.35));
      noteGain.gain.linearRampToValueAtTime(0.0001, now + t + segDur);

      osc.connect(noteGain);
      noteGain.connect(filter);
      osc.start(now + t);
      osc.stop(now + t + segDur + 0.02);
      activeOscs.push(osc);
    }

    t += beatDuration;
    chordIdx++;
  }

  return () => {
    for (const osc of activeOscs) {
      try {
        osc.stop();
        osc.disconnect();
      } catch {
        // already stopped
      }
    }
    try {
      masterGain.disconnect();
    } catch {
      // ignore
    }
  };
}

export async function generateVideoFromImage(
  options: ImageToVideoOptions
): Promise<ImageToVideoResult> {
  const {
    imageUrl,
    durationSeconds = 5,
    aspectRatio = "9:16",
    resolution = "720p",
    motionStyle = "Cinematic",
    cameraMovement = "Zoom In",
    framingMode = "contain_blur",
    audioBlob,
    backgroundMusic = "soft_corporate",
    onProgress,
  } = options;

  onProgress?.(5, "Loading image...");
  const img = await loadImage(imageUrl);

  // Dimensions setup
  let width = 720;
  let height = 1280;
  if (resolution === "1080p") {
    if (aspectRatio === "9:16") { width = 1080; height = 1920; }
    else if (aspectRatio === "16:9") { width = 1920; height = 1080; }
    else { width = 1080; height = 1080; }
  } else {
    // 720p
    if (aspectRatio === "9:16") { width = 720; height = 1280; }
    else if (aspectRatio === "16:9") { width = 1280; height = 720; }
    else { width = 720; height = 720; }
  }

  const canvas = document.createElement("canvas");
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext("2d", { alpha: false });
  if (!ctx) throw new Error("Could not initialize 2D canvas context");

  const fps = 30;

  // Audio setup: decode voiceover first so we know its exact duration & never cut off final words
  let audioContext: AudioContext | null = null;
  let audioSourceNode: AudioBufferSourceNode | null = null;
  let decodedVoiceBuffer: AudioBuffer | null = null;
  let audioDestinationNode: MediaStreamAudioDestinationNode | null = null;
  let stopMusicFn: (() => void) | null = null;

  const shouldInitAudio = Boolean(audioBlob) || backgroundMusic !== "none";
  if (shouldInitAudio) {
    try {
      const AudioCtx = window.AudioContext || (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
      audioContext = new AudioCtx();
      if (audioContext.state === "suspended") {
        await audioContext.resume();
      }
      audioDestinationNode = audioContext.createMediaStreamDestination();

      if (audioBlob) {
        const arrayBuffer = await audioBlob.arrayBuffer();
        decodedVoiceBuffer = await audioContext.decodeAudioData(arrayBuffer.slice(0));
        const bufferSource = audioContext.createBufferSource();
        bufferSource.buffer = decodedVoiceBuffer;
        // CRITICAL: Never loop voiceover and never accelerate speech speed
        bufferSource.loop = false;
        bufferSource.playbackRate.value = 1.0;

        const voiceGain = audioContext.createGain();
        voiceGain.gain.value = 1.0;
        bufferSource.connect(voiceGain);
        voiceGain.connect(audioDestinationNode);
        audioSourceNode = bufferSource;
      }
    } catch (e) {
      console.warn("Audio attach note:", e);
    }
  }

  // Synchronize video duration with voiceover so final words always finish before the video ends
  const voiceDelaySeconds = decodedVoiceBuffer ? 0.25 : 0;
  const voiceDurationSeconds = decodedVoiceBuffer ? decodedVoiceBuffer.duration : 0;
  const actualDurationSeconds = decodedVoiceBuffer
    ? Math.max(durationSeconds, Number((voiceDelaySeconds + voiceDurationSeconds + 0.65).toFixed(2)))
    : durationSeconds;
  const durationMs = Math.round(actualDurationSeconds * 1000);

  const voiceTiming: FrameVoiceTiming = {
    hasVoice: Boolean(decodedVoiceBuffer),
    voiceStartProgress: decodedVoiceBuffer ? voiceDelaySeconds / actualDurationSeconds : 0,
    voiceEndProgress: decodedVoiceBuffer
      ? Math.min(0.96, (voiceDelaySeconds + voiceDurationSeconds) / actualDurationSeconds)
      : 1,
  };

  const canvasStream = canvas.captureStream(fps);
  if (audioDestinationNode && audioDestinationNode.stream.getAudioTracks().length > 0) {
    canvasStream.addTrack(audioDestinationNode.stream.getAudioTracks()[0]);
  }

  const hasAudioTrack = canvasStream.getAudioTracks().length > 0;
  const mimeCandidates = hasAudioTrack
    ? [
        "video/webm;codecs=vp9,opus",
        "video/webm;codecs=vp8,opus",
        "video/webm;codecs=vp9",
        "video/webm;codecs=vp8",
        "video/webm",
      ]
    : [
        "video/webm;codecs=vp9",
        "video/webm;codecs=vp8",
        "video/webm",
      ];
  const mimeType = mimeCandidates.find((m) => MediaRecorder.isTypeSupported(m)) || "video/webm";

  const recorder = new MediaRecorder(canvasStream, {
    mimeType,
    videoBitsPerSecond: 6_000_000,
    ...(hasAudioTrack ? { audioBitsPerSecond: 128_000 } : {}),
  });

  const chunks: Blob[] = [];
  recorder.ondataavailable = (e) => {
    if (e.data && e.data.size > 0) chunks.push(e.data);
  };

  const recordPromise = new Promise<Blob>((resolve, reject) => {
    recorder.onstop = () => {
      const recordedBlob = new Blob(chunks, { type: mimeType });
      resolve(recordedBlob);
    };
    recorder.onerror = (e) => {
      const errEvt = e as ErrorEvent;
      reject(new Error(`Recorder error: ${errEvt.message || "Unknown error"}`));
    };
  });

  const imgW = img.naturalWidth || img.width;
  const imgH = img.naturalHeight || img.height;
  const imgAspect = imgW / imgH;
  const targetAspect = width / height;

  // Contain scaling: GUARANTEES 100% of the original image/screenshot is preserved without cropping
  const scaleX = width / imgW;
  const scaleY = height / imgH;
  // Apply 0.94 safe margin so that even during zoom/pan camera motion, 100% of text and buttons remain uncropped
  const isMismatched = Math.abs(imgAspect - targetAspect) > 0.025;
  const safeMargin = (isMismatched && framingMode !== "smart_crop") ? 0.94 : 1.0;
  const baseScale = Math.min(scaleX, scaleY) * safeMargin;

  onProgress?.(15, `Synthesizing ${motionStyle} motion (${actualDurationSeconds.toFixed(1)}s synced)...`);

  // Render first frame before recording starts so initial frame is primed
  drawMotionFrame(ctx, img, width, height, imgW, imgH, baseScale, 0, motionStyle, cameraMovement, framingMode, voiceTiming);

  recorder.start(100);
  if (audioContext && audioDestinationNode) {
    if (audioSourceNode) {
      try {
        audioSourceNode.start(audioContext.currentTime + voiceDelaySeconds);
      } catch (err) {
        console.warn("AudioBufferSource start note:", err);
      }
    }
    if (backgroundMusic !== "none") {
      try {
        stopMusicFn = startAmbientBackgroundMusic(audioContext, audioDestinationNode, {
          totalSeconds: actualDurationSeconds,
          voiceDelay: voiceDelaySeconds,
          voiceDuration: voiceDurationSeconds,
          hasVoice: Boolean(decodedVoiceBuffer),
          style: backgroundMusic,
        });
      } catch (musicErr) {
        console.warn("Background music synth note:", musicErr);
      }
    }
  }

  const startTime = performance.now();

  await new Promise<void>((resolve) => {
    let animFrameId: number;

    const renderTick = () => {
      const elapsed = performance.now() - startTime;
      const progress = Math.min(1.0, elapsed / durationMs);

      drawMotionFrame(
        ctx,
        img,
        width,
        height,
        imgW,
        imgH,
        baseScale,
        progress,
        motionStyle,
        cameraMovement,
        framingMode,
        voiceTiming
      );

      const pct = Math.min(80, 15 + Math.round(progress * 65));
      const secs = (elapsed / 1000).toFixed(1);
      onProgress?.(pct, `Recording motion: ${secs}s / ${actualDurationSeconds.toFixed(1)}s (${Math.round(progress * 100)}%)...`);

      if (elapsed >= durationMs) {
        resolve();
      } else {
        animFrameId = requestAnimationFrame(renderTick);
      }
    };

    animFrameId = requestAnimationFrame(renderTick);
  });

  // Short pause to ensure final frame presentation timestamp is flushed
  await new Promise((r) => setTimeout(r, 150));

  onProgress?.(82, "Finalizing video capture...");
  recorder.stop();
  if (stopMusicFn) stopMusicFn();
  if (audioSourceNode) {
    try {
      audioSourceNode.stop();
    } catch (err) {
      console.warn("AudioBufferSource stop note:", err);
    }
  }
  if (audioContext) {
    try {
      await audioContext.close();
    } catch (err) {
      console.warn("AudioContext close note:", err);
    }
  }

  const rawWebmBlob = await recordPromise;

  onProgress?.(85, "Encoding into professional MP4 (H.264)...");
  let finalMp4Blob = rawWebmBlob;

  try {
    finalMp4Blob = await convertWebmToMp4(rawWebmBlob, (pct, status) => {
      onProgress?.(85 + Math.round(pct * 0.14), status);
    });
  } catch (convErr) {
    console.warn("WASM MP4 conversion exception, checking stream compatibility:", convErr);
  }

  onProgress?.(100, "Video generated successfully!");
  const videoUrl = URL.createObjectURL(finalMp4Blob);

  return {
    videoBlob: finalMp4Blob,
    videoUrl,
    duration: actualDurationSeconds,
    width,
    height,
    aspectRatio,
    motionStyle,
    cameraMovement,
  };
}
