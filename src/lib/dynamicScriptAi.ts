/**
 * Dynamic Promotional Script & Motion Prompt AI Service
 *
 * Understands uploaded visuals + optional Custom Instructions dynamically
 * for any business, product, service, POS app, festival, or campaign.
 * Supports Gemini (Multimodal/Text), NVIDIA Nemotron/StepFun, and Edge Functions.
 * Zero fixed business templates or hardcoded industry scripts.
 */

import { supabase } from "@/integrations/supabase/client";
import { generateNvidiaChatCompletion } from "@/lib/nvidiaAccess";
import { SUPPORTED_LANGUAGES, getScriptPromptGuidance, type VideoDuration } from "@/types/ai.types";
import {
  DURATION_WORD_BOUNDS,
  analyzeScriptTiming,
  pickBucketForSpeechDuration,
  type FixedVideoDuration,
  type VideoDurationSelection,
} from "@/lib/voiceTiming";

export interface DynamicScriptGenerationParams {
  customInstructions?: string;
  videoMotionPrompt?: string;
  imageUrl?: string;
  textProvider: "gemini" | "nvidia";
  languageId: string;
  voiceGender: "male" | "female";
  durationSelection: VideoDurationSelection;
  aspectRatio: string;
}

export interface DynamicScriptGenerationResult {
  script: string;
  motionPrompt: string;
  recommendedDuration: FixedVideoDuration;
  providerUsed: string;
}

export interface ShortenScriptParams {
  currentScript: string;
  targetDuration: FixedVideoDuration;
  languageId: string;
  textProvider: "gemini" | "nvidia";
}

async function getStoredGeminiKey(): Promise<string> {
  if (typeof window !== "undefined") {
    const local = localStorage.getItem("gemini_api_key")?.trim();
    if (local) return local;
  }
  try {
    const { data: { user } } = await supabase.auth.getUser();
    if (user) {
      const { data } = await supabase
        .from("api_credentials")
        .select("gemini_api_key")
        .eq("user_id", user.id)
        .maybeSingle();
      const k = (data as { gemini_api_key?: string } | null)?.gemini_api_key?.trim();
      if (k) {
        if (typeof window !== "undefined") localStorage.setItem("gemini_api_key", k);
        return k;
      }
    }
  } catch (err) {
    console.warn("Unable to read gemini_api_key from api_credentials:", err);
  }
  return "";
}

/**
 * Downscales an uploaded image/screenshot/photo to <= 640px JPEG base64 for fast
 * multimodal vision analysis without oversized payloads.
 */
async function prepareCompactImageForVision(imageUrl?: string): Promise<{
  dataUrl: string;
  base64: string;
  mimeType: "image/jpeg";
} | null> {
  if (!imageUrl) return null;
  try {
    const img = await Promise.race([
      new Promise<HTMLImageElement>((resolve, reject) => {
        const el = new Image();
        el.crossOrigin = "anonymous";
        el.onload = () => resolve(el);
        el.onerror = () => reject(new Error("Image load failed for vision"));
        el.src = imageUrl;
      }),
      new Promise<never>((_, reject) =>
        setTimeout(() => reject(new Error("Vision image load timeout")), 4000)
      ),
    ]);

    const w = img.naturalWidth || img.width;
    const h = img.naturalHeight || img.height;
    if (!w || !h) return null;

    const maxSide = 640;
    const scale = Math.min(1, maxSide / Math.max(w, h));
    const targetW = Math.max(1, Math.round(w * scale));
    const targetH = Math.max(1, Math.round(h * scale));

    const canvas = document.createElement("canvas");
    canvas.width = targetW;
    canvas.height = targetH;
    const ctx = canvas.getContext("2d");
    if (!ctx) return null;

    ctx.drawImage(img, 0, 0, targetW, targetH);
    const dataUrl = canvas.toDataURL("image/jpeg", 0.8);
    const base64 = dataUrl.split(",")[1] || "";
    if (!base64) return null;
    return { dataUrl, base64, mimeType: "image/jpeg" };
  } catch (err) {
    console.warn("Vision image compression skipped (text-only fallback):", err);
    return null;
  }
}

/**
 * Calls Google Gemini REST API directly (with optional multimodal image).
 */
async function callGeminiDirect(params: {
  apiKey: string;
  systemPrompt: string;
  userPrompt: string;
  compactImage?: { base64: string; mimeType: "image/jpeg" } | null;
}): Promise<string> {
  const { apiKey, systemPrompt, userPrompt, compactImage } = params;
  const models = ["gemini-2.5-flash", "gemini-2.0-flash", "gemini-2.5-flash-lite"];

  const parts: Array<
    | { text: string }
    | { inlineData: { mimeType: string; data: string } }
  > = [{ text: `${systemPrompt}\n\n${userPrompt}` }];

  if (compactImage?.base64) {
    parts.push({
      inlineData: {
        mimeType: compactImage.mimeType,
        data: compactImage.base64,
      },
    });
  }

  let lastErr = "";
  for (const model of models) {
    try {
      const controller = new AbortController();
      const timeoutId = setTimeout(() => controller.abort(), 12000);
      const res = await fetch(
        `https://generativelanguage.googleapis.com/v1beta/models/${model}:generateContent?key=${encodeURIComponent(apiKey)}`,
        {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            contents: [{ role: "user", parts }],
            generationConfig: {
              temperature: 0.7,
              maxOutputTokens: 2048,
            },
          }),
          signal: controller.signal,
        }
      );
      clearTimeout(timeoutId);

      if (res.ok) {
        const data = await res.json();
        const resParts: Array<{ text?: string; thought?: boolean }> =
          data?.candidates?.[0]?.content?.parts || [];
        const text = resParts
          .filter((p) => !p.thought && typeof p.text === "string")
          .map((p) => p.text)
          .join("\n")
          .trim();
        if (text) return text;
      } else {
        lastErr = await res.text();
        if (res.status === 401 || res.status === 403) break;
      }
    } catch (err) {
      lastErr = err instanceof Error ? err.message : String(err);
    }
  }

  throw new Error(lastErr || "Direct Gemini request failed");
}

export function parseScriptAndMotionResponse(raw: string): {
  script: string;
  motionPrompt: string;
} {
  const cleaned = raw
    .replace(/<think>[\s\S]*?<\/think>/gi, "")
    .replace(/^```(?:json|text|markdown)?\s*/i, "")
    .replace(/```$/i, "")
    .trim();

  const normalized = cleaned
    .replace(/^\s*(?:#{1,4}\s*)?\*{0,2}(?:VOICE_SCRIPT|PROMOTIONAL VOICE SCRIPT|SCRIPT|TEMPLATE)\*{0,2}\s*:\*{0,2}/gim, "VOICE_SCRIPT:")
    .replace(/^\s*(?:#{1,4}\s*)?\*{0,2}(?:MOTION_PROMPT|VIDEO MOTION PROMPT|IMAGE_PROMPT)\*{0,2}\s*:\*{0,2}/gim, "MOTION_PROMPT:");

  const scriptMatch = normalized.match(/VOICE_SCRIPT:\s*([\s\S]*?)(?=MOTION_PROMPT:|$)/i);
  const motionMatch = normalized.match(/MOTION_PROMPT:\s*([\s\S]*?)$/i);

  const script = (scriptMatch ? scriptMatch[1] : normalized.split(/MOTION_PROMPT:/i)[0])
    .replace(/^["'`]+|["'`]+$/g, "")
    .trim();
  const motionPrompt = (motionMatch ? motionMatch[1] : "")
    .replace(/^["'`]+|["'`]+$/g, "")
    .trim();

  return { script, motionPrompt };
}

function buildDynamicSystemPrompt(opts: {
  languageId: string;
  voiceGender: "male" | "female";
  durationSelection: VideoDurationSelection;
}): string {
  const langObj = SUPPORTED_LANGUAGES.find(
    (l) => l.id === opts.languageId || l.code === opts.languageId
  ) || SUPPORTED_LANGUAGES[0];

  const personaTone =
    opts.voiceGender === "male"
      ? "confident, engaging, natural commercial male voiceover actor"
      : "warm, vibrant, natural commercial female voiceover actor";

  const durationRule =
    opts.durationSelection === "auto"
      ? `AUTO DURATION SELECTION:
- Choose the natural length that best conveys every key point in the user's instructions and visual context without rushing or adding empty filler.
  - Very brief slogan / single-line offer -> 8–12 words (~5s video)
  - Standard promo / product highlight -> 24–36 words (~15s video)
  - Detailed multi-feature walkthrough / SaaS or POS demo -> 50–70 words (~30s video)
  - Comprehensive story or full product tour -> 100–135 words (~60s video)`
      : (() => {
          const bounds = DURATION_WORD_BOUNDS[opts.durationSelection];
          return `STRICT FIXED DURATION CONSTRAINT (${opts.durationSelection} SECONDS):
- Spoken words MUST be strictly between ${bounds.minWords} and ${bounds.maxWords} words (ideal target: ~${bounds.targetWords} words).
- Natural speech rate is ~2.3 words per second. NEVER exceed ${bounds.maxWords} words so the speaker finishes cleanly without rushing or cutting off the final words.`;
        })();

  const nativeScriptGuidance =
    opts.durationSelection === "auto"
      ? getScriptPromptGuidance(langObj.id, 30)
          .replace(/VOICEOVER SCRIPT TIMING & LENGTH RULES:[\s\S]*?Keep it punchy, engaging, festive, and clear\.\n*/i, "")
          .trim()
      : getScriptPromptGuidance(langObj.id, opts.durationSelection as VideoDuration);

  return `You are an expert commercial video copywriter, creative director, and multilingual voiceover producer.
You analyze uploaded product/app visuals and optional user instructions dynamically for ANY industry (SaaS, POS systems, retail, food, fashion, healthcare, electronics, local services, festivals, events, etc.).
Voice Actor Persona: ${personaTone}.

${durationRule}

LANGUAGE & SCRIPT QUALITY RULES:
- Language: Genuine natural ${langObj.label} (${langObj.nativeName}).
- ${nativeScriptGuidance}
- Write natural, conversational spoken copy with punchy hooks, clear product/service value, and a compelling call-to-action.
- Include 1–3 tasteful emojis for visual flair (do not overuse emojis or read them out).
- Preserve all specific brand names, product names, offers, numbers, or features supplied by the user or visible in the image.
- Never insert unrelated industry clichés or generic filler.

OUTPUT FORMAT (follow this exact two-section format):
VOICE_SCRIPT:
[Only the exact spoken voiceover script, no stage directions, no timestamps, no quotes]

MOTION_PROMPT:
[A concise, 4K commercial video motion & camera prompt tailored specifically to the subject, matching the selected pacing and visual layout]`;
}

/**
 * Generates a dynamic, non-templated voiceover script + synchronized motion prompt
 * using Multimodal AI (seeing uploaded image) and/or optional Custom Instructions.
 */
export async function generateDynamicVoiceScript(
  params: DynamicScriptGenerationParams
): Promise<DynamicScriptGenerationResult> {
  const {
    customInstructions = "",
    videoMotionPrompt = "",
    imageUrl,
    textProvider,
    languageId,
    voiceGender,
    durationSelection,
    aspectRatio,
  } = params;

  const trimmedInstructions = customInstructions.trim();
  const trimmedMotion = videoMotionPrompt.trim();

  const systemPrompt = buildDynamicSystemPrompt({
    languageId,
    voiceGender,
    durationSelection,
  });

  const compactImage = await prepareCompactImageForVision(imageUrl);

  const userPrompt = `Create a dynamic promotional voiceover script and camera motion prompt for a ${aspectRatio} video.

${trimmedInstructions ? `USER CUSTOM INSTRUCTIONS:\n"${trimmedInstructions}"\n` : "USER CUSTOM INSTRUCTIONS: None provided (analyze the uploaded image visually to craft a tailored commercial promo for what is shown)."}
${trimmedMotion && !trimmedInstructions ? `\nCURRENT VISUAL MOTION CONTEXT:\n"${trimmedMotion}"\n` : ""}
${compactImage ? "\nAn image/screenshot of the product or campaign is attached—incorporate visible brand names, text, UI elements, or visual highlights naturally." : ""}

Generate VOICE_SCRIPT and MOTION_PROMPT now.`;

  let rawResponse = "";
  let providerUsed = "";

  // 1. NVIDIA Provider (supports multimodal StepFun Vision + Nemotron Reasoning)
  if (textProvider === "nvidia") {
    try {
      if (compactImage?.dataUrl) {
        const res = await generateNvidiaChatCompletion({
          model: "stepfun-ai/step-5-preview",
          messages: [
            { role: "system", content: systemPrompt },
            {
              role: "user",
              content: [
                { type: "text", text: userPrompt },
                { type: "image_url", image_url: { url: compactImage.dataUrl } },
              ],
            },
          ],
          temperature: 0.65,
          maxTokens: 1500,
        });
        rawResponse = res.content || "";
        providerUsed = res.model || "nvidia-vision";
      } else {
        const res = await generateNvidiaChatCompletion({
          model: "nvidia/nemotron-3-nano-omni-30b-a3b-reasoning",
          messages: [
            { role: "system", content: systemPrompt },
            { role: "user", content: userPrompt },
          ],
          temperature: 0.65,
          maxTokens: 1500,
        });
        rawResponse = res.content || "";
        providerUsed = res.model || "nvidia-nemotron";
      }
    } catch (err) {
      console.warn("NVIDIA dynamic script generation fallback:", err);
    }
  }

  // 2. Direct Gemini API (supports multimodal image + text natively!)
  if (!rawResponse) {
    try {
      const geminiKey = await getStoredGeminiKey();
      if (geminiKey) {
        rawResponse = await callGeminiDirect({
          apiKey: geminiKey,
          systemPrompt,
          userPrompt,
          compactImage,
        });
        providerUsed = "gemini-direct";
      }
    } catch (err) {
      console.warn("Direct Gemini script generation fallback:", err);
    }
  }

  // 3. Supabase Edge Function `generate-template` (works via server-side GOOGLE_API_KEY / Lovable AI)
  if (!rawResponse) {
    try {
      const targetDurationForEdge: VideoDuration =
        durationSelection === "auto" ? 15 : durationSelection;
      const timeoutPromise = new Promise<{ data: null }>((resolve) =>
        setTimeout(() => resolve({ data: null }), 15000)
      );

      const response = await Promise.race([
        supabase.functions.invoke("generate-template", {
          body: {
            type: "video_template",
            systemPrompt,
            customPrompt: userPrompt,
            businessType: trimmedInstructions ? "Dynamic Campaign" : "Visual Product Showcase",
            productCategory: trimmedInstructions.slice(0, 120) || "Featured Product",
            textProvider: textProvider === "nvidia" ? "gemini" : textProvider,
            voiceoverLanguage: languageId,
            voiceGender,
            videoDuration: targetDurationForEdge,
            videoAspectRatio: aspectRatio,
          },
        }),
        timeoutPromise,
      ]);

      if (response?.data?.template) {
        const edgeTemplate = String(response.data.template).trim();
        const edgeMotion = String(response.data.imagePrompt || "").trim();
        const edgeParsed = parseScriptAndMotionResponse(edgeTemplate);
        rawResponse = edgeParsed.motionPrompt
          ? edgeTemplate
          : `VOICE_SCRIPT:\n${edgeParsed.script || edgeTemplate}\n\nMOTION_PROMPT:\n${edgeMotion}`;
        providerUsed = "edge-ai";
      }
    } catch (err) {
      console.warn("Edge generate-template fallback:", err);
    }
  }

  let parsed = rawResponse ? parseScriptAndMotionResponse(rawResponse) : { script: "", motionPrompt: "" };

  // 4. Neutral, non-templated dynamic linguistic fallback if all AI endpoints are unreachable or returned empty/invalid
  const hasRealContent = /[\p{L}\p{N}]{2,}/u.test(parsed.script);
  if (!parsed.script || !hasRealContent) {
    providerUsed = "dynamic-local";
    parsed = buildNeutralDynamicFallback({
      customInstructions: trimmedInstructions,
      videoMotionPrompt: trimmedMotion,
      languageId,
      durationSelection,
      aspectRatio,
    });
  }

  // Ensure motionPrompt is populated dynamically
  if (!parsed.motionPrompt) {
    const subjectDesc = trimmedInstructions
      ? trimmedInstructions.slice(0, 120)
      : "uploaded visual subject";
    parsed.motionPrompt = `Cinematic 4K commercial video showcase highlighting ${subjectDesc}, smooth camera movement, balanced studio lighting, and clean uncropped composition (${aspectRatio}).`;
  }

  // Measure actual estimated timing of generated script
  const timing = analyzeScriptTiming(parsed.script, languageId);
  const recommendedDuration =
    durationSelection === "auto"
      ? timing.autoBucketDuration
      : durationSelection;

  return {
    script: parsed.script,
    motionPrompt: parsed.motionPrompt,
    recommendedDuration,
    providerUsed,
  };
}

/**
 * Dynamically condenses/shortens an overly long promotional voice script to fit cleanly
 * inside the user's selected fixed duration without cutting words or speaking too fast.
 */
export async function shortenVoiceScriptWithAi(
  params: ShortenScriptParams
): Promise<string> {
  const { currentScript, targetDuration, languageId, textProvider } = params;
  const trimmed = currentScript.trim();
  if (!trimmed) return "";

  const bounds = DURATION_WORD_BOUNDS[targetDuration];
  const langObj = SUPPORTED_LANGUAGES.find(
    (l) => l.id === languageId || l.code === languageId
  ) || SUPPORTED_LANGUAGES[0];

  const systemPrompt = `You are an expert commercial voiceover editor.
Rewrite and condense the user's promotional voiceover script so it fits naturally within ${targetDuration} seconds when spoken at normal commercial speed (~2.3 words per second).
STRICT RULES:
- Word count MUST be between ${bounds.minWords} and ${bounds.maxWords} words (target: ~${bounds.targetWords} words).
- Keep the exact same language and native writing system: ${langObj.label} (${langObj.nativeName}).
- Preserve the core brand/product name, strongest benefit/offer, and call-to-action.
- Make sentences crisp, smooth, and natural to speak aloud — NEVER cut a sentence mid-thought.
- Return ONLY the shortened voiceover script text (no labels, quotes, or commentary).`;

  const userPrompt = `Shorten this promotional voiceover script to ~${bounds.targetWords} words (max ${bounds.maxWords} words) for a ${targetDuration}-second video:\n\n"${trimmed}"`;

  let shortened = "";

  if (textProvider === "nvidia") {
    try {
      const res = await generateNvidiaChatCompletion({
        model: "nvidia/nemotron-3-nano-omni-30b-a3b-reasoning",
        messages: [
          { role: "system", content: systemPrompt },
          { role: "user", content: userPrompt },
        ],
        temperature: 0.4,
        maxTokens: 600,
      });
      shortened = (res.content || "").replace(/^["'`]+|["'`]+$/g, "").trim();
    } catch (err) {
      console.warn("NVIDIA shorten fallback:", err);
    }
  }

  if (!shortened) {
    try {
      const geminiKey = await getStoredGeminiKey();
      if (geminiKey) {
        shortened = (
          await callGeminiDirect({
            apiKey: geminiKey,
            systemPrompt,
            userPrompt,
          })
        )
          .replace(/^["'`]+|["'`]+$/g, "")
          .trim();
      }
    } catch (err) {
      console.warn("Gemini direct shorten fallback:", err);
    }
  }

  if (!shortened) {
    try {
      const response = await supabase.functions.invoke("generate-template", {
        body: {
          type: "video_template",
          systemPrompt,
          customPrompt: userPrompt,
          textProvider: "gemini",
          voiceoverLanguage: languageId,
          videoDuration: targetDuration,
        },
      });
      if (response?.data?.template) {
        shortened = String(response.data.template)
          .replace(/^(VOICE_SCRIPT|TEMPLATE)\s*:/i, "")
          .trim();
      }
    } catch (err) {
      console.warn("Edge shorten fallback:", err);
    }
  }

  // Deterministic smart sentence trimmer fallback if offline/unreachable
  if (!shortened || analyzeScriptTiming(shortened, languageId).estimatedSpeechSeconds > targetDuration - 0.6) {
    shortened = smartSentenceTrim(trimmed, bounds.maxWords, languageId);
  }

  return shortened;
}

function smartSentenceTrim(text: string, maxWords: number, languageId: string): string {
  const sentences = text
    .split(/(?<=[.!?।۔\n])\s+/)
    .map((s) => s.trim())
    .filter(Boolean);

  if (sentences.length > 1) {
    // Keep opening hook + closing CTA first, then fill middle clauses up to maxWords
    const first = sentences[0];
    const last = sentences[sentences.length - 1];
    const firstWords = first.split(/\s+/).length;
    const lastWords = last.split(/\s+/).length;

    if (firstWords + lastWords <= maxWords) {
      const middle: string[] = [];
      let count = firstWords + lastWords;
      for (let i = 1; i < sentences.length - 1; i++) {
        const wCount = sentences[i].split(/\s+/).length;
        if (count + wCount <= maxWords) {
          middle.push(sentences[i]);
          count += wCount;
        }
      }
      return [first, ...middle, last].join(" ");
    }
  }

  // Fallback: clause-aware word boundary trim with clean terminal punctuation
  const words = text.split(/\s+/).filter(Boolean);
  if (words.length <= maxWords) return text;
  const sliced = words.slice(0, Math.max(4, maxWords - 1)).join(" ").replace(/[,;:\-–]+$/, "");
  const terminalPunct = languageId.startsWith("hi") ? "।" : ".";
  return /[.!?।۔]$/.test(sliced) ? sliced : `${sliced}${terminalPunct}`;
}

function buildNeutralDynamicFallback(opts: {
  customInstructions: string;
  videoMotionPrompt: string;
  languageId: string;
  durationSelection: VideoDurationSelection;
  aspectRatio: string;
}): { script: string; motionPrompt: string } {
  const sourceText = opts.customInstructions || opts.videoMotionPrompt || "";
  const targetBucket: FixedVideoDuration =
    opts.durationSelection === "auto"
      ? sourceText.split(/\s+/).length > 18
        ? 30
        : 15
      : opts.durationSelection;

  const langCode = opts.languageId.split("-")[0].toLowerCase();
  const cleanTopic = sourceText
    .replace(/\s+/g, " ")
    .trim()
    .slice(0, targetBucket >= 30 ? 180 : 90);

  let script = "";
  if (langCode === "hi") {
    if (!cleanTopic) {
      script =
        targetBucket === 5
          ? "खास पेशकश! आज ही देखें और जुड़ें! ✨"
          : "शानदार गुणवत्ता और बेहतरीन अनुभव का संगम। आज ही अपनाएं और खास ऑफर का लाभ उठाएं! ✨";
    } else if (targetBucket === 5) {
      script = `पेश है ${cleanTopic.slice(0, 40)}! आज ही जुड़ें! ✨`;
    } else {
      script = `पेश है ${cleanTopic}। बेहतरीन क्वालिटी, तेज गति और शानदार अनुभव के साथ। अधिक जानकारी के लिए आज ही संपर्क करें! ✨`;
    }
  } else if (langCode === "gu") {
    script = cleanTopic
      ? `પ્રસ્તુત છે ${cleanTopic}. શ્રેષ્ઠ ગુણવત્તા અને સ્માર્ટ અનુભવ માટે આજે જ સંપર્ક કરો! ✨`
      : `ખાસ ઓફર! શ્રેષ્ઠ ગુણવત્તા અને વિશ્વસનીય સેવા માટે આજે જ સંપર્ક કરો! ✨`;
  } else if (langCode === "ur") {
    script = cleanTopic
      ? `پیش ہے ${cleanTopic}۔ بہترین معیار اور شاندار تجربے کے لیے آج ہی رابطہ کریں! ✨`
      : `خاص پیشکش! بہترین معیار اور فوری سروس کے لیے آج ہی رابطہ کریں! ✨`;
  } else if (langCode === "ar") {
    script = cleanTopic
      ? `نقدم لكم ${cleanTopic}. جودة استثنائية وتجربة متكاملة. تواصلوا معنا اليوم! ✨`
      : `عرض مميز! اكتشف الجودة والابتكار وتواصل معنا اليوم! ✨`;
  } else {
    // English dynamic composition built directly from the user's own topic without hardcoded industries
    if (!cleanTopic) {
      script =
        targetBucket === 5
          ? "Discover quality and innovation today! ✨"
          : "Discover smart performance, effortless reliability, and standout quality crafted for you. Connect with us today to get started! ✨";
    } else if (targetBucket === 5) {
      script = `Discover ${cleanTopic.slice(0, 45)}! Get started today! ✨`;
    } else if (targetBucket === 15) {
      script = `Introducing ${cleanTopic}. Designed for speed, precision, and effortless results every day. Connect with us today to learn more! ✨`;
    } else {
      script = `Discover ${cleanTopic} — engineered for standout performance, effortless workflow, and dependable results. Save time and elevate your everyday experience. Contact us today to get started! ✨`;
    }
  }

  // Clamp if fixed duration requires tight word budget
  if (opts.durationSelection !== "auto") {
    const recommended = pickBucketForSpeechDuration(
      analyzeScriptTiming(script, opts.languageId).estimatedSpeechSeconds
    );
    if (recommended > opts.durationSelection) {
      script = smartSentenceTrim(
        script,
        DURATION_WORD_BOUNDS[opts.durationSelection].maxWords,
        opts.languageId
      );
    }
  }

  return {
    script,
    motionPrompt: `Cinematic 4K commercial showcase for ${cleanTopic || "featured visual"}, smooth camera motion and balanced studio lighting (${opts.aspectRatio}).`,
  };
}
