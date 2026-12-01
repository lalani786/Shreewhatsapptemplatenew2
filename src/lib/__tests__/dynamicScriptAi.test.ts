import { describe, it, expect, vi, beforeEach } from "vitest";
import { parseScriptAndMotionResponse, generateDynamicVoiceScript } from "../dynamicScriptAi";

vi.mock("@/integrations/supabase/client", () => ({
  supabase: {
    auth: { getUser: vi.fn().mockResolvedValue({ data: { user: null } }) },
    functions: { invoke: vi.fn().mockResolvedValue({ data: null, error: null }) },
  },
}));

vi.mock("@/lib/nvidiaAccess", () => ({
  generateNvidiaChatCompletion: vi.fn().mockRejectedValue(new Error("offline")),
}));

describe("dynamicScriptAi response parsing & fallback script generation", () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it("parses <think> tags and markdown-bolded VOICE_SCRIPT / MOTION_PROMPT headers cleanly", () => {
    const raw = `<think>Thinking through timing and features...</think>

**VOICE_SCRIPT:**
Elevate your store! 🚀 Experience instant billing today! ✨

**MOTION_PROMPT:**
Cinematic 4K commercial dolly showcase.`;

    const parsed = parseScriptAndMotionResponse(raw);
    expect(parsed.script).toBe("Elevate your store! 🚀 Experience instant billing today! ✨");
    expect(parsed.motionPrompt).toBe("Cinematic 4K commercial dolly showcase.");
  });

  it("generates a non-empty dynamic script even with empty custom instructions & offline AI", async () => {
    const res = await generateDynamicVoiceScript({
      customInstructions: "",
      videoMotionPrompt: "",
      textProvider: "gemini",
      languageId: "hi-IN",
      voiceGender: "female",
      durationSelection: "auto",
      aspectRatio: "9:16",
    });

    expect(res.script.trim().length).toBeGreaterThan(15);
    expect(res.motionPrompt.trim().length).toBeGreaterThan(15);
    expect([5, 15, 30, 60]).toContain(res.recommendedDuration);
  });

  it("generates dynamic English script respecting custom instructions for any topic", async () => {
    const res = await generateDynamicVoiceScript({
      customInstructions: "Sunrise Artisan Bakery - fresh sourdough & pastries every morning",
      textProvider: "gemini",
      languageId: "en-US",
      voiceGender: "female",
      durationSelection: "auto",
      aspectRatio: "1:1",
    });

    expect(res.script).toContain("Sunrise Artisan Bakery");
    expect([5, 15, 30, 60]).toContain(res.recommendedDuration);
  });
});
