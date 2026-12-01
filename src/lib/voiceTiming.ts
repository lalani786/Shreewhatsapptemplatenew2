/**
 * Voiceover Timing & Automatic Video Duration Engine
 *
 * Estimates natural commercial speaking time across multiple languages
 * (English, Hindi, Gujarati, Urdu, Arabic), measures actual synthesized
 * audio duration, and recommends/validates video duration buckets
 * (5s, 15s, 30s, 60s) without cutting off words or rushing speech.
 */

export type FixedVideoDuration = 5 | 15 | 30 | 60;
export type VideoDurationSelection = "auto" | FixedVideoDuration;

export const FIXED_DURATION_OPTIONS: FixedVideoDuration[] = [5, 15, 30, 60];

export interface DurationWordBounds {
  minWords: number;
  maxWords: number;
  targetWords: number;
  maxSpeechSeconds: number;
}

export const DURATION_WORD_BOUNDS: Record<FixedVideoDuration, DurationWordBounds> = {
  5: { minWords: 6, maxWords: 12, targetWords: 10, maxSpeechSeconds: 4.35 },
  15: { minWords: 20, maxWords: 40, targetWords: 32, maxSpeechSeconds: 14.1 },
  30: { minWords: 45, maxWords: 75, targetWords: 65, maxSpeechSeconds: 28.8 },
  60: { minWords: 90, maxWords: 150, targetWords: 130, maxSpeechSeconds: 58.5 },
};

export interface ScriptTimingAnalysis {
  wordCount: number;
  spokenUnits: number;
  characterCount: number;
  estimatedSpeechSeconds: number;
  recommendedTotalSeconds: number;
  autoBucketDuration: FixedVideoDuration;
  isEmpty: boolean;
}

export interface DurationFitResult {
  fits: boolean;
  overflowSeconds: number;
  maxRecommendedWords: number;
  recommendedDuration: FixedVideoDuration;
}

/**
 * Removes emojis and decorative Unicode symbols so they are not counted as
 * spoken words or read aloud awkwardly by TTS engines.
 */
export function stripEmojisForSpeech(text: string): string {
  if (!text) return "";
  return text
    .replace(/[\u{1F300}-\u{1FAFF}\u{2600}-\u{27BF}\u{FE00}-\u{FE0F}\u{200D}]/gu, " ")
    .replace(/\s+/g, " ")
    .trim();
}

function getBaseLanguageCode(languageId: string, text: string): "en" | "hi" | "gu" | "ur" | "ar" {
  const lower = (languageId || "").toLowerCase();
  if (lower.startsWith("hi")) return "hi";
  if (lower.startsWith("gu")) return "gu";
  if (lower.startsWith("ur")) return "ur";
  if (lower.startsWith("ar")) return "ar";
  if (lower.startsWith("en")) return "en";

  if (/[\u0A80-\u0AFF]/.test(text)) return "gu";
  if (/[\u0679\u067E\u0686\u0688\u0691\u0698\u06A9\u06AF\u06BA\u06BE\u06CC\u06D2]/.test(text)) return "ur";
  if (/[\u0600-\u06FF]/.test(text)) return "ar";
  if (/[\u0900-\u097F]/.test(text)) return "hi";
  return "en";
}

const PRONOUNCEABLE_UPPER_WORDS = new Set([
  "OFF", "FREE", "NOW", "NEW", "SALE", "BUY", "GET", "TOP", "BEST", "LIVE",
  "APP", "SAVE", "PRO", "MAX", "DAY", "SHOP", "DEAL", "MEGA", "FAST", "ALL",
  "ONE", "ONLY", "HERE", "YOUR", "FOR", "YES", "WIN", "TRY", "HOT", "BIG",
]);

/**
 * Counts realistic spoken units (breaking hyphenated/slashed compounds and
 * accounting for true letter-by-letter acronyms such as POS, ERP, GST, AI).
 */
function calculateSpokenUnits(cleanText: string, langCode: "en" | "hi" | "gu" | "ur" | "ar"): {
  wordCount: number;
  spokenUnits: number;
} {
  if (!cleanText) return { wordCount: 0, spokenUnits: 0 };

  const rawWords = cleanText.split(/\s+/).filter(Boolean);
  const wordCount = rawWords.length;

  let spokenUnits = 0;
  for (const token of rawWords) {
    // Split hyphenated or slashed terms like "1-click" or "batch/expiry" or "lightning-fast"
    const subParts = token
      .replace(/^[^\p{L}\p{N}]+|[^\p{L}\p{N}]+$/gu, "")
      .split(/[-/&_]+/)
      .filter(Boolean);

    if (subParts.length === 0) continue;

    for (const part of subParts) {
      if (langCode === "en") {
        const isInitialism =
          /^[A-Z]{2,5}$/.test(part) &&
          !PRONOUNCEABLE_UPPER_WORDS.has(part) &&
          (!/[AEIOU]/.test(part) || /^(AI|ERP|API|CRM|POS|ROI|KPI|URL|PDF|OTP|EMI|COD|SMS|IT|UI|UX)$/i.test(part));

        if (isInitialism) {
          spokenUnits += Math.max(1.3, part.length * 0.48);
        } else if (part.length >= 11) {
          spokenUnits += 1.25;
        } else if (part.length >= 8) {
          spokenUnits += 1.1;
        } else {
          spokenUnits += 1.0;
        }
      } else {
        // Devanagari / Gujarati / Urdu / Arabic words
        if (part.length >= 9) {
          spokenUnits += 1.25;
        } else if (part.length >= 6) {
          spokenUnits += 1.08;
        } else {
          spokenUnits += 1.0;
        }
      }
    }
  }

  return { wordCount, spokenUnits: Math.max(wordCount, spokenUnits) };
}

/**
 * Estimates natural speaking time in seconds + recommended Auto duration bucket.
 * Intro (0.25s) + Outro (0.65s) buffers guarantee final words finish before video ends.
 */
export function analyzeScriptTiming(
  scriptText: string,
  languageId = "en-US"
): ScriptTimingAnalysis {
  const cleanText = stripEmojisForSpeech(scriptText || "");
  if (!cleanText) {
    return {
      wordCount: 0,
      spokenUnits: 0,
      characterCount: 0,
      estimatedSpeechSeconds: 0,
      recommendedTotalSeconds: 0,
      autoBucketDuration: 15,
      isEmpty: true,
    };
  }

  const langCode = getBaseLanguageCode(languageId, cleanText);
  const { wordCount, spokenUnits } = calculateSpokenUnits(cleanText, langCode);

  // Natural comfortable commercial speaking pace (~2.6 wps English, ~2.45 wps Indic/Arabic)
  const unitsPerSecond =
    langCode === "en"
      ? 2.68
      : langCode === "hi"
      ? 2.48
      : langCode === "gu"
      ? 2.38
      : 2.32;

  // Only count internal sentence stops & commas for mid-speech breaths (final stop leads into outro buffer)
  const totalStops = (cleanText.match(/[.!?।۔\n]+/g) || []).length;
  const internalStops = Math.max(0, totalStops - (/[.!?।۔]$/.test(cleanText) ? 1 : 0));
  const minorPauses = (cleanText.match(/[,;:–—]+/g) || []).length;
  const pauseSeconds = internalStops * 0.22 + minorPauses * 0.12;

  const speechByUnits = spokenUnits / unitsPerSecond + pauseSeconds;
  const charCount = cleanText.replace(/\s+/g, "").length;
  const charsPerSecond = langCode === "en" ? 15.2 : 12.6;
  const speechByChars = charCount / charsPerSecond + pauseSeconds * 0.8;

  // Blend unit-based and character-based timing for balanced cross-language accuracy
  const estimatedSpeechSeconds = Number(
    Math.max(1.2, speechByUnits * 0.72 + speechByChars * 0.28).toFixed(1)
  );

  // Add 0.25s start breath + 0.65s outro padding so final words never clip
  const recommendedTotalSeconds = Number((estimatedSpeechSeconds + 0.9).toFixed(1));

  const autoBucketDuration = pickBucketForSpeechDuration(estimatedSpeechSeconds);

  return {
    wordCount,
    spokenUnits: Math.round(spokenUnits),
    characterCount: charCount,
    estimatedSpeechSeconds,
    recommendedTotalSeconds,
    autoBucketDuration,
    isEmpty: false,
  };
}

/**
 * Maps speech duration (seconds) to the best-fitting standard video length
 * (5s, 15s, 30s, 60s) with room for clean intro & outro padding.
 */
export function pickBucketForSpeechDuration(speechSeconds: number): FixedVideoDuration {
  if (speechSeconds <= 0) return 15;
  if (speechSeconds <= DURATION_WORD_BOUNDS[5].maxSpeechSeconds) return 5;
  if (speechSeconds <= DURATION_WORD_BOUNDS[15].maxSpeechSeconds) return 15;
  if (speechSeconds <= DURATION_WORD_BOUNDS[30].maxSpeechSeconds) return 30;
  return 60;
}

/**
 * Evaluates whether a script fits cleanly inside a user-selected fixed duration.
 */
export function evaluateDurationFit(
  analysis: ScriptTimingAnalysis,
  selectedDuration: FixedVideoDuration,
  actualAudioSeconds?: number | null
): DurationFitResult {
  const effectiveSpeechSec =
    actualAudioSeconds && actualAudioSeconds > 0
      ? actualAudioSeconds
      : analysis.estimatedSpeechSeconds;

  // Leave at least 0.7s breathing margin inside the video so the final word finishes cleanly
  const maxSafeSpeech = selectedDuration - 0.7;
  const overflowSeconds = Number(Math.max(0, effectiveSpeechSec - maxSafeSpeech).toFixed(1));
  const fits = analysis.isEmpty || overflowSeconds <= 0;

  return {
    fits,
    overflowSeconds,
    maxRecommendedWords: DURATION_WORD_BOUNDS[selectedDuration].maxWords,
    recommendedDuration: pickBucketForSpeechDuration(effectiveSpeechSec),
  };
}

/**
 * Measures the exact decoded playback duration (in seconds) of an audio Blob.
 */
export async function measureAudioBlobDuration(blob: Blob): Promise<number> {
  if (!blob || blob.size === 0) return 0;
  let audioCtx: AudioContext | null = null;
  try {
    const AudioCtx =
      window.AudioContext ||
      (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
    if (!AudioCtx) return 0;
    audioCtx = new AudioCtx();
    const buffer = await blob.arrayBuffer();
    const decoded = await audioCtx.decodeAudioData(buffer.slice(0));
    return decoded.duration || 0;
  } catch (err) {
    console.warn("Unable to decode audio blob duration:", err);
    return 0;
  } finally {
    if (audioCtx) {
      try {
        await audioCtx.close();
      } catch {
        // ignore close error
      }
    }
  }
}
