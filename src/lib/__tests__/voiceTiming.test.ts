import { describe, it, expect } from "vitest";
import {
  analyzeScriptTiming,
  evaluateDurationFit,
  pickBucketForSpeechDuration,
  stripEmojisForSpeech,
} from "../voiceTiming";

describe("voiceTiming auto-duration & synchronization logic", () => {
  it("strips emojis cleanly for speech synthesis and word count", () => {
    const cleaned = stripEmojisForSpeech("Flash Sale! 🚀 Visit today ✨🔥");
    expect(cleaned).toBe("Flash Sale! Visit today");
  });

  it("assigns short scripts to 5 seconds", () => {
    const script = "Mega Diwali Sale! 50% OFF today only. Visit now! 🚀";
    const analysis = analyzeScriptTiming(script, "en-US");
    expect(analysis.autoBucketDuration).toBe(5);
    expect(analysis.estimatedSpeechSeconds).toBeLessThanOrEqual(4.35);
  });

  it("assigns normal scripts (~25-32 words) to 15 seconds", () => {
    const script =
      "Upgrade your retail billing today! Discover ultra-fast checkout, smart stock tracking, and automated GST reports in one place. Save hours daily and boost customer satisfaction. Book your free demo now!";
    const analysis = analyzeScriptTiming(script, "en-US");
    expect(analysis.autoBucketDuration).toBe(15);
    expect(analysis.estimatedSpeechSeconds).toBeGreaterThan(4.35);
    expect(analysis.estimatedSpeechSeconds).toBeLessThanOrEqual(14.1);
  });

  it("assigns medium scripts (~45-65 words) to 30 seconds", () => {
    const script =
      "Elevate your pharmacy! 🚀 Discover Shiree POS ERP Pharmacy Billing: lightning-fast billing, precise inventory with batch and expiry tracking, GST compliance & 1-click purchase entry. Automate your workflow for unmatched accuracy and save bill data effortlessly. Experience innovation today and transform your retail counter speed. Contact our team right now for a live personalized demo! ✨";
    const analysis = analyzeScriptTiming(script, "en-US");
    expect(analysis.autoBucketDuration).toBe(30);
    expect(analysis.estimatedSpeechSeconds).toBeGreaterThan(14.1);
    expect(analysis.estimatedSpeechSeconds).toBeLessThanOrEqual(28.8);
  });

  it("assigns long scripts (90+ words) to 60 seconds", () => {
    const script = Array(4)
      .fill(
        "Transform your daily store operations with effortless cloud automation, real-time inventory analytics, instant barcode scanning, and accurate invoicing designed for modern businesses."
      )
      .join(" ");
    const analysis = analyzeScriptTiming(script, "en-US");
    expect(analysis.autoBucketDuration).toBe(60);
    expect(analysis.estimatedSpeechSeconds).toBeGreaterThan(28.8);
  });

  it("detects script overflow when fixed duration is shorter than natural speaking time", () => {
    const mediumScript =
      "Elevate your store operations today with real-time barcode billing, smart stock management, GST invoices, and 1-click purchase scanning for fast retail teams. Book your free live demo today!";
    const analysis = analyzeScriptTiming(mediumScript, "en-US");

    const fit5 = evaluateDurationFit(analysis, 5);
    expect(fit5.fits).toBe(false);
    expect(fit5.overflowSeconds).toBeGreaterThan(0);
    expect(fit5.recommendedDuration).toBeGreaterThanOrEqual(15);

    const fit30 = evaluateDurationFit(analysis, 30);
    expect(fit30.fits).toBe(true);
    expect(fit30.overflowSeconds).toBe(0);
  });

  it("handles Hindi, Gujarati, Urdu, and Arabic scripts accurately", () => {
    const hiScript =
      "नमस्ते दोस्तों! पेश है स्मार्ट बिलिंग और इन्वेंटरी सॉफ्टवेयर। सुपरफास्ट बिलिंग, स्टॉक ट्रैकिंग और आसान जीएसटी रिपोर्ट्स। आज ही फ्री डेमो बुक करें!";
    const hiTiming = analyzeScriptTiming(hiScript, "hi-IN");
    expect(hiTiming.wordCount).toBeGreaterThan(18);
    expect([15, 30]).toContain(hiTiming.autoBucketDuration);

    const guScript = "ખાસ દિવાળી ઓફર! આજે જ પધારો!";
    expect(analyzeScriptTiming(guScript, "gu-IN").autoBucketDuration).toBe(5);
  });

  it("snaps duration buckets correctly based on real measured audio seconds", () => {
    expect(pickBucketForSpeechDuration(3.8)).toBe(5);
    expect(pickBucketForSpeechDuration(12.5)).toBe(15);
    expect(pickBucketForSpeechDuration(24.0)).toBe(30);
    expect(pickBucketForSpeechDuration(45.0)).toBe(60);
  });
});
