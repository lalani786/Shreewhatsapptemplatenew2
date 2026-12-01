import { useState, useRef, useEffect, useMemo } from "react";
import AspectRatioSelector from "@/components/ai-template/AspectRatioSelector";
import { IMAGE_ASPECT_RATIOS, type ImageAspectRatio } from "@/lib/imageAspectRatio";
import {
  UploadCloud,
  Image as ImageIcon,
  Video as VideoIcon,
  Sparkles,
  Download,
  Share2,
  RefreshCw,
  Trash2,
  Sliders,
  CheckCircle2,
  AlertCircle,
  Play,
  RotateCw,
  Eye,
  Film,
  Camera,
  Layers,
  History,
  FileCheck,
  Maximize2,
  Minimize2,
  ZoomIn,
  ZoomOut,
  Clipboard,
  Crop,
  Globe,
  Volume2,
  Copy,
  Loader2,
  Clock,
  Mic,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { Badge } from "@/components/ui/badge";
import { Card, CardContent, CardHeader, CardTitle, CardDescription } from "@/components/ui/card";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Progress } from "@/components/ui/progress";
import { toast } from "sonner";
import { supabase } from "@/integrations/supabase/client";
import {
  generateVideoFromImage,
  type MotionStyle,
  type CameraMovement,
  type BackgroundMusicStyle,
} from "@/lib/imageToVideoEngine";
import {
  type FramingMode,
  FRAMING_MODE_OPTIONS,
  composeFramedImage,
} from "@/lib/imageFramingEngine";
import {
  saveVideoGeneration,
  uploadCustomImageToStorage,
  fetchVideoGenerationsHistory,
  type VideoGenerationRecord,
} from "@/lib/videoGenerations";
import DirectSocialPostDialog from "@/components/social/DirectSocialPostDialog";
import {
  SUPPORTED_LANGUAGES,
  getVoicesForLanguage,
  isRtlLanguage,
} from "@/types/ai.types";
import { synthesizeVoiceAudio, validateScriptForLanguage } from "@/lib/voiceSynthesis";
import { base64ToAudioBlob, detectAudioMimeType, toAudioDataUri } from "@/lib/voiceGenderProcessor";
import { createPromoVideoWithAudio } from "@/lib/createPromoVideoWithAudio";
import {
  FIXED_DURATION_OPTIONS,
  DURATION_WORD_BOUNDS,
  analyzeScriptTiming,
  evaluateDurationFit,
  measureAudioBlobDuration,
  pickBucketForSpeechDuration,
  type FixedVideoDuration,
  type VideoDurationSelection,
} from "@/lib/voiceTiming";
import {
  generateDynamicVoiceScript,
  shortenVoiceScriptWithAi,
} from "@/lib/dynamicScriptAi";

function base64ToBlob(base64: string): Blob {
  return base64ToAudioBlob(base64);
}

interface CustomImageToVideoProps {
  onBackToTemplates?: () => void;
  availableKeys?: Record<string, boolean>;
}

const MOTION_STYLES: { id: MotionStyle; label: string; desc: string }[] = [
  { id: "Cinematic", label: "Cinematic", desc: "Film lighting & anamorphic depth" },
  { id: "Realistic", label: "Realistic", desc: "Natural commercial realism" },
  { id: "Smooth Animation", label: "Smooth Animation", desc: "Silk cubic easing transition" },
  { id: "Product Showcase", label: "Product Showcase", desc: "Studio glare & focus sweep" },
  { id: "3D Motion", label: "3D Motion", desc: "Parallax depth & perspective" },
  { id: "Slow Motion", label: "Slow Motion", desc: "Elegant deceleration" },
  { id: "Professional Advertisement", label: "Professional Ad", desc: "High-impact retail commercial" },
];

const CAMERA_MOVEMENTS: { id: CameraMovement; label: string; desc: string }[] = [
  { id: "Zoom In", label: "Zoom In", desc: "Forward push into subject" },
  { id: "Zoom Out", label: "Zoom Out", desc: "Reverse reveal shot" },
  { id: "Pan Left", label: "Pan Left", desc: "Glide camera right to left" },
  { id: "Pan Right", label: "Pan Right", desc: "Glide camera left to right" },
  { id: "Rotate", label: "Rotate", desc: "Dynamic cinematic tilt" },
  { id: "Tracking Shot", label: "Tracking Shot", desc: "Curved dolly & crane move" },
  { id: "Static Camera", label: "Static Camera", desc: "Subtle ambient breathing" },
];

const QUICK_PROMPTS = [
  "Cinematic 360 commercial product showcase with dynamic studio lighting and soft shadows",
  "Smooth camera zoom in revealing high-end product details with elegant motion",
  "Modern retail promotion with clean glint highlights and commercial camera tracking",
  "Slow-motion atmospheric product hero shot with luxury commercial lighting",
];

export default function CustomImageToVideo({ onBackToTemplates, availableKeys = {} }: CustomImageToVideoProps) {
  // Image upload state
  const [selectedFile, setSelectedFile] = useState<File | null>(null);
  const [imagePreviewUrl, setImagePreviewUrl] = useState<string>("");
  const [imageUrlInput, setImageUrlInput] = useState<string>("");
  const [isLoadingImageUrl, setIsLoadingImageUrl] = useState<boolean>(false);
  const [imageMetadata, setImageMetadata] = useState<{
    name: string;
    sizeKb: number;
    width: number;
    height: number;
    orientation: "Portrait" | "Landscape" | "Square";
  } | null>(null);
  const [isUploadingImage, setIsUploadingImage] = useState(false);
  const [uploadProgress, setUploadProgress] = useState<number>(0);
  const [isDragOver, setIsDragOver] = useState(false);
  const [previewFitMode, setPreviewFitMode] = useState<"fit" | "original">("fit");
  const [previewZoom, setPreviewZoom] = useState<number>(100);

  // Video generation controls
  const [videoPrompt, setVideoPrompt] = useState<string>(
    "Cinematic commercial product showcase with dynamic lighting and camera motion"
  );
  const [durationMode, setDurationMode] = useState<VideoDurationSelection>("auto");
  const [backgroundMusic, setBackgroundMusic] = useState<BackgroundMusicStyle>("soft_corporate");
  const [aspectRatio, setAspectRatio] = useState<ImageAspectRatio>("1:1");
  const [resolution, setResolution] = useState<"720p" | "1080p">("720p");
  const [framingMode, setFramingMode] = useState<FramingMode>("contain_blur");
  const [compositionPreviewUrl, setCompositionPreviewUrl] = useState<string>("");
  const [compositionFallbackNotice, setCompositionFallbackNotice] = useState<string>("");
  const [isComposingPreview, setIsComposingPreview] = useState<boolean>(false);
  const [motionStyle, setMotionStyle] = useState<MotionStyle>("Cinematic");
  const [cameraMovement, setCameraMovement] = useState<CameraMovement>("Zoom In");
  const [selectedProvider, setSelectedProvider] = useState<string>("auto");

  // Output video state
  const [isGenerating, setIsGenerating] = useState(false);
  const [generationProgress, setGenerationProgress] = useState(0);
  const [generationStatusText, setGenerationStatusText] = useState("");
  const [generatedVideoUrl, setGeneratedVideoUrl] = useState<string | null>(null);
  const [generatedVideoBlob, setGeneratedVideoBlob] = useState<Blob | null>(null);

  // Text AI Provider & Custom Instructions (identical to Poster & AiTemplate flow)
  const [textProvider, setTextProvider] = useState<"gemini" | "nvidia">("gemini");
  const [customInstructions, setCustomInstructions] = useState<string>("");

  // Multilingual Voiceover & Script state
  const [enableVoiceover, setEnableVoiceover] = useState<boolean>(true);
  const [voiceoverLanguage, setVoiceoverLanguage] = useState<string>("hi-IN");
  const [voiceGender, setVoiceGender] = useState<"female" | "male">("female");
  const [selectedVoiceId, setSelectedVoiceId] = useState<string>("hi-female-1");
  const [voiceoverScript, setVoiceoverScript] = useState<string>("");
  const [isGeneratingScript, setIsGeneratingScript] = useState<boolean>(false);
  const [isShorteningScript, setIsShorteningScript] = useState<boolean>(false);
  const [isPreviewingVoice, setIsPreviewingVoice] = useState<boolean>(false);
  const [isDownloadingVoice, setIsDownloadingVoice] = useState<boolean>(false);
  const [voiceAudioBase64, setVoiceAudioBase64] = useState<string | null>(null);
  const [voiceAudioBlob, setVoiceAudioBlob] = useState<Blob | null>(null);
  const [actualVoiceDurationSec, setActualVoiceDurationSec] = useState<number | null>(null);
  const voicePreviewAudioRef = useRef<HTMLAudioElement | null>(null);

  // Real-time script timing & Auto Duration calculation
  const scriptTiming = useMemo(
    () => analyzeScriptTiming(voiceoverScript, voiceoverLanguage),
    [voiceoverScript, voiceoverLanguage]
  );

  const effectiveSpeechSeconds =
    actualVoiceDurationSec && actualVoiceDurationSec > 0
      ? actualVoiceDurationSec
      : scriptTiming.estimatedSpeechSeconds;

  const duration: FixedVideoDuration = useMemo(() => {
    if (durationMode !== "auto") return durationMode;
    if (scriptTiming.isEmpty && !actualVoiceDurationSec) return 15;
    return pickBucketForSpeechDuration(effectiveSpeechSeconds);
  }, [durationMode, scriptTiming.isEmpty, actualVoiceDurationSec, effectiveSpeechSeconds]);

  const durationFit = useMemo(() => {
    if (durationMode === "auto") {
      return {
        fits: true,
        overflowSeconds: 0,
        maxRecommendedWords: DURATION_WORD_BOUNDS[duration].maxWords,
        recommendedDuration: duration,
      };
    }
    return evaluateDurationFit(scriptTiming, durationMode, actualVoiceDurationSec);
  }, [durationMode, duration, scriptTiming, actualVoiceDurationSec]);

  // Social share dialog
  const [isSocialPostOpen, setIsSocialPostOpen] = useState(false);

  // Generation history
  const [historyList, setHistoryList] = useState<VideoGenerationRecord[]>([]);
  const [isHistoryOpen, setIsHistoryOpen] = useState(false);

  const fileInputRef = useRef<HTMLInputElement>(null);
  const videoPlayerRef = useRef<HTMLVideoElement>(null);

  useEffect(() => {
    if (videoPlayerRef.current) {
      videoPlayerRef.current.playbackRate = 1.0;
      videoPlayerRef.current.defaultPlaybackRate = 1.0;
    }
  }, [generatedVideoUrl]);

  useEffect(() => {
    loadHistory();
  }, []);

  // Generate live composition preview whenever image, aspect ratio, or framing mode changes
  useEffect(() => {
    let cancelled = false;
    if (!imagePreviewUrl) {
      setCompositionPreviewUrl("");
      setCompositionFallbackNotice("");
      return;
    }

    setIsComposingPreview(true);
    composeFramedImage(imagePreviewUrl, {
      aspectRatio,
      framingMode,
      resolution: "720p",
    })
      .then((res) => {
        if (!cancelled) {
          setCompositionPreviewUrl(res.dataUrl);
          if (res.isFallbackApplied) {
            setCompositionFallbackNotice(
              `Cropping would cut off ${res.cropLossPct}% of your image. Smart Contain automatically activated with ambient background blur to preserve 100% of text and elements.`
            );
          } else {
            setCompositionFallbackNotice("");
          }
          setIsComposingPreview(false);
        }
      })
      .catch((err) => {
        if (!cancelled) {
          console.warn("Composition preview generation notice:", err);
          setIsComposingPreview(false);
        }
      });

    return () => {
      cancelled = true;
    };
  }, [imagePreviewUrl, aspectRatio, framingMode]);

  // Clipboard paste listener to capture screenshots directly (e.g. Win+Shift+S / PrintScreen)
  useEffect(() => {
    const handlePaste = (e: ClipboardEvent) => {
      if (!e.clipboardData) return;
      const items = e.clipboardData.items;
      for (let i = 0; i < items.length; i++) {
        if (items[i].type.startsWith("image/")) {
          const file = items[i].getAsFile();
          if (file) {
            handleFileSelect(file);
            toast.success("Screenshot captured and loaded from clipboard!");
            break;
          }
        }
      }
    };
    window.addEventListener("paste", handlePaste);
    return () => window.removeEventListener("paste", handlePaste);
  }, []);

  const loadHistory = async () => {
    const list = await fetchVideoGenerationsHistory();
    setHistoryList(list);
  };

  // ---------------------------------------------------------------------------
  // Image Upload, Screenshot Capture & Validation
  // ---------------------------------------------------------------------------
  const handleFileSelect = async (file: File) => {
    // Validate file type
    const validTypes = ["image/jpeg", "image/jpg", "image/png", "image/webp"];
    if (!validTypes.includes(file.type.toLowerCase())) {
      toast.error("Unsupported file type. Please upload a JPG, JPEG, PNG, or WEBP image.");
      return;
    }

    // Validate size (max 25MB)
    const maxBytes = 25 * 1024 * 1024;
    if (file.size > maxBytes) {
      toast.error(`Image is too large (${(file.size / (1024 * 1024)).toFixed(1)} MB). Maximum allowed size is 25 MB.`);
      return;
    }

    setSelectedFile(file);
    setIsUploadingImage(true);
    setUploadProgress(15);
    setPreviewFitMode("fit");
    setPreviewZoom(100);

    try {
      // Local preview & genuine natural dimensions extraction
      const objectUrl = URL.createObjectURL(file);
      const img = new Image();
      img.onload = () => {
        const width = img.naturalWidth || img.width;
        const height = img.naturalHeight || img.height;
        const orientation: "Portrait" | "Landscape" | "Square" =
          height > width * 1.05 ? "Portrait" : width > height * 1.05 ? "Landscape" : "Square";

        setImageMetadata({
          name: file.name.startsWith("blob") ? `Screenshot_${Date.now()}.png` : file.name,
          sizeKb: Math.round(file.size / 1024),
          width,
          height,
          orientation,
        });

        // Set matching aspect ratio automatically if appropriate
        if (orientation === "Portrait" && aspectRatio !== "9:16") {
          setAspectRatio("9:16");
        } else if (orientation === "Landscape" && aspectRatio !== "16:9") {
          setAspectRatio("16:9");
        } else if (orientation === "Square" && aspectRatio !== "1:1") {
          setAspectRatio("1:1");
        }

        setImagePreviewUrl(objectUrl);
        setUploadProgress(100);
        setIsUploadingImage(false);
        toast.success(`Image loaded: ${width} × ${height} px (${orientation})`);
      };
      img.onerror = () => {
        setIsUploadingImage(false);
        toast.error("Failed to read image dimensions. Please try another image.");
      };
      img.src = objectUrl;
    } catch (err: unknown) {
      setIsUploadingImage(false);
      const msg = err instanceof Error ? err.message : String(err);
      toast.error(`Image upload failed: ${msg}`);
    }
  };

  const handlePasteScreenshot = async () => {
    try {
      if (navigator.clipboard && navigator.clipboard.read) {
        const items = await navigator.clipboard.read();
        for (const item of items) {
          const imageType = item.types.find((t) => t.startsWith("image/"));
          if (imageType) {
            const blob = await item.getType(imageType);
            const file = new File([blob], `screenshot_${Date.now()}.${imageType.split("/")[1] || "png"}`, {
              type: imageType,
            });
            await handleFileSelect(file);
            return;
          }
        }
        toast.info("No screenshot found in clipboard. Press PrintScreen or Win+Shift+S, then press Ctrl+V here.");
      } else {
        toast.info("Press Ctrl + V to paste your screenshot directly.");
      }
    } catch {
      toast.info("Press Ctrl + V to paste your screenshot directly.");
    }
  };

  const handleLoadImageUrl = async () => {
    const url = imageUrlInput.trim();
    if (!url) {
      toast.error("Please enter an image URL");
      return;
    }
    if (!/^https?:\/\//i.test(url)) {
      toast.error("Please enter a valid HTTP/HTTPS URL");
      return;
    }

    setIsLoadingImageUrl(true);
    toast.info("Loading image from URL...");

    try {
      // 1. Fetch image as blob
      const res = await fetch(url);
      if (!res.ok) throw new Error(`HTTP error ${res.status}`);
      const blob = await res.blob();
      if (!blob.type.startsWith("image/")) {
        throw new Error("The URL does not point to a valid image file");
      }

      const filename = url.split("/").pop()?.split("?")[0] || `image_${Date.now()}.png`;
      const file = new File([blob], filename, { type: blob.type || "image/png" });
      await handleFileSelect(file);
      setImageUrlInput("");
      toast.success("Image successfully loaded from URL!");
    } catch (err: unknown) {
      console.warn("Direct fetch failed, attempting cross-origin image loading:", err);
      // Fallback: Test loading via Image object
      try {
        const img = new Image();
        img.crossOrigin = "anonymous";
        await new Promise<void>((resolve, reject) => {
          img.onload = () => resolve();
          img.onerror = () => reject(new Error("Image failed to load"));
          img.src = url;
        });

        // Convert to canvas and then blob/file
        const canvas = document.createElement("canvas");
        canvas.width = img.naturalWidth || img.width;
        canvas.height = img.naturalHeight || img.height;
        const ctx = canvas.getContext("2d");
        if (ctx) {
          ctx.drawImage(img, 0, 0);
          canvas.toBlob((b) => {
            if (b) {
              const filename = url.split("/").pop()?.split("?")[0] || `image_${Date.now()}.png`;
              const file = new File([b], filename, { type: "image/png" });
              handleFileSelect(file);
              setImageUrlInput("");
              toast.success("Image successfully loaded from URL!");
            } else {
              // Direct URL preview fallback
              setImagePreviewUrl(url);
              setSelectedFile(null);
              const width = img.naturalWidth || 1080;
              const height = img.naturalHeight || 1080;
              const orientation: "Portrait" | "Landscape" | "Square" =
                height > width * 1.05 ? "Portrait" : width > height * 1.05 ? "Landscape" : "Square";
              setImageMetadata({
                name: url.split("/").pop()?.slice(0, 30) || "Remote Image",
                sizeKb: 0,
                width,
                height,
                orientation,
              });
              if (orientation === "Portrait" && aspectRatio !== "9:16") {
                setAspectRatio("9:16");
              } else if (orientation === "Landscape" && aspectRatio !== "16:9") {
                setAspectRatio("16:9");
              } else if (orientation === "Square" && aspectRatio !== "1:1") {
                setAspectRatio("1:1");
              }
              setImageUrlInput("");
              toast.success("Image successfully loaded!");
            }
          }, "image/png");
        }
      } catch (canvasErr) {
        console.error("Image URL load error:", canvasErr);
        toast.error("Could not load image from URL. Please check the URL or upload the file directly.");
      }
    } finally {
      setIsLoadingImageUrl(false);
    }
  };

  const handleDrop = (e: React.DragEvent) => {
    e.preventDefault();
    setIsDragOver(false);
    if (e.dataTransfer.files && e.dataTransfer.files[0]) {
      handleFileSelect(e.dataTransfer.files[0]);
    }
  };

  const handleRemoveImage = () => {
    setSelectedFile(null);
    setImagePreviewUrl("");
    setImageMetadata(null);
    setPreviewFitMode("fit");
    setPreviewZoom(100);
    if (fileInputRef.current) fileInputRef.current.value = "";
    toast.info("Image removed");
  };

  const handleZoomIn = () => {
    setPreviewZoom((prev) => Math.min(250, prev + 25));
  };

  const handleZoomOut = () => {
    setPreviewZoom((prev) => Math.max(25, prev - 25));
  };

  const handleFitImage = () => {
    setPreviewFitMode("fit");
    setPreviewZoom(100);
    toast.info("Image fitted to preview window");
  };

  const handleOriginalSize = () => {
    setPreviewFitMode("original");
    setPreviewZoom(100);
    toast.info("Displaying at original 1:1 pixel size");
  };

  // ---------------------------------------------------------------------------
  // Voiceover & Promotional Script Handlers
  // ---------------------------------------------------------------------------
  const handleLanguageChange = (newLangId: string) => {
    setVoiceoverLanguage(newLangId);
    if (voicePreviewAudioRef.current) {
      voicePreviewAudioRef.current.pause();
      voicePreviewAudioRef.current = null;
    }
    setVoiceAudioBase64(null);
    setVoiceAudioBlob(null);
    setActualVoiceDurationSec(null);
    const voices = getVoicesForLanguage(newLangId, voiceGender);
    if (voices.length > 0) {
      setSelectedVoiceId(voices[0].id);
    }
    const langObj = SUPPORTED_LANGUAGES.find((l) => l.id === newLangId);
    toast.info(`Voiceover language set to ${langObj?.label || newLangId}`);
  };

  const handleGenderChange = (gender: "female" | "male") => {
    setVoiceGender(gender);
    if (voicePreviewAudioRef.current) {
      voicePreviewAudioRef.current.pause();
      voicePreviewAudioRef.current = null;
    }
    setVoiceAudioBase64(null);
    setVoiceAudioBlob(null);
    setActualVoiceDurationSec(null);
    const voices = getVoicesForLanguage(voiceoverLanguage, gender);
    if (voices.length > 0) {
      setSelectedVoiceId(voices[0].id);
    }
  };

  const handlePreviewVoiceover = async () => {
    const text = voiceoverScript.trim();
    if (!text) {
      toast.error("Please enter or generate a voiceover script first");
      return;
    }

    if (voicePreviewAudioRef.current) {
      voicePreviewAudioRef.current.pause();
      voicePreviewAudioRef.current = null;
    }

    setIsPreviewingVoice(true);
    try {
      const langObj = SUPPORTED_LANGUAGES.find((l) => l.id === voiceoverLanguage);
      const scriptCheck = validateScriptForLanguage(text, voiceoverLanguage);
      if (!scriptCheck.isValid && scriptCheck.warning) {
        toast.info(scriptCheck.warning);
      }

      toast.info(`Synthesizing voiceover (${langObj?.nativeName || voiceoverLanguage})...`);

      const userElevenLabsKey = localStorage.getItem("elevenlabs_api_key") || undefined;
      const synthResult = await synthesizeVoiceAudio({
        text,
        language: voiceoverLanguage,
        voiceGender,
        voiceId: selectedVoiceId,
        elevenLabsKey: userElevenLabsKey,
      });

      if (synthResult.audioBase64) {
        setVoiceAudioBase64(synthResult.audioBase64);
        const blob = base64ToBlob(synthResult.audioBase64);
        setVoiceAudioBlob(blob);

        const realDur = await measureAudioBlobDuration(blob);
        if (realDur > 0) {
          setActualVoiceDurationSec(Number(realDur.toFixed(1)));
        }

        const audio = new Audio(toAudioDataUri(synthResult.audioBase64));
        voicePreviewAudioRef.current = audio;
        audio.onended = () => setIsPreviewingVoice(false);
        audio.onerror = () => {
          setIsPreviewingVoice(false);
          toast.error("Audio playback error");
        };
        await audio.play();
        toast.success(`Playing ${voiceGender === "male" ? "Male" : "Female"} ${langObj?.nativeName || "voice"} preview${realDur > 0 ? ` (${realDur.toFixed(1)}s)` : ""}`);
      } else {
        throw new Error("Unable to synthesize audio. Check network connection or API Setup.");
      }
    } catch (err: unknown) {
      console.warn("Primary voice synthesis error, trying SpeechSynthesis fallback:", err);
      if (typeof window !== "undefined" && "speechSynthesis" in window) {
        window.speechSynthesis.cancel();
        const utterance = new SpeechSynthesisUtterance(text);
        utterance.rate = 1.0;
        utterance.pitch = voiceGender === "male" ? 0.76 : 1.08;
        const voices = window.speechSynthesis.getVoices();
        const langPrefix = voiceoverLanguage.split("-")[0].toLowerCase();
        const matchedVoice = voices.find((v) =>
          v.lang.toLowerCase().startsWith(langPrefix) &&
          (voiceGender === "female" ? /female|woman|girl|swara/i.test(v.name) : /male|man|boy|aarav|madhav/i.test(v.name))
        ) || voices.find((v) => v.lang.toLowerCase().startsWith(langPrefix));

        if (matchedVoice) {
          utterance.voice = matchedVoice;
          utterance.lang = matchedVoice.lang;
        } else {
          utterance.lang = voiceoverLanguage;
        }

        utterance.onend = () => setIsPreviewingVoice(false);
        utterance.onerror = () => setIsPreviewingVoice(false);
        window.speechSynthesis.speak(utterance);
        toast.success(`Playing native voiceover with browser speech engine (${voiceoverLanguage})`);
      } else {
        setIsPreviewingVoice(false);
        const msg = err instanceof Error ? err.message : String(err);
        toast.error(msg || "Failed to generate voice preview");
      }
    }
  };

  const handleDownloadVoice = async () => {
    const text = voiceoverScript.trim();
    if (!text) {
      toast.error("Please generate or enter a voiceover script first");
      return;
    }
    setIsDownloadingVoice(true);
    try {
      let b64 = voiceAudioBase64;
      if (!b64) {
        const userElevenLabsKey = localStorage.getItem("elevenlabs_api_key") || undefined;
        const res = await synthesizeVoiceAudio({
          text,
          language: voiceoverLanguage,
          voiceGender,
          voiceId: selectedVoiceId,
          elevenLabsKey: userElevenLabsKey,
        });
        b64 = res.audioBase64;
        setVoiceAudioBase64(b64);
        const blob = base64ToBlob(b64);
        setVoiceAudioBlob(blob);
        const realDur = await measureAudioBlobDuration(blob);
        if (realDur > 0) setActualVoiceDurationSec(Number(realDur.toFixed(1)));
      }
      const blob = base64ToBlob(b64);
      const ext = detectAudioMimeType(b64) === "audio/wav" ? "wav" : "mp3";
      const url = URL.createObjectURL(blob);
      const a = document.createElement("a");
      a.href = url;
      a.download = `voiceover_${voiceoverLanguage}_${voiceGender}_${Date.now()}.${ext}`;
      document.body.appendChild(a);
      a.click();
      document.body.removeChild(a);
      URL.revokeObjectURL(url);
      toast.success(`Voiceover .${ext} downloaded!`);
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : String(err);
      toast.error(msg || "Failed to download voiceover");
    } finally {
      setIsDownloadingVoice(false);
    }
  };

  const handleGenerateVoiceScript = async () => {
    if (!customInstructions.trim() && !videoPrompt.trim() && !imagePreviewUrl) {
      toast.error("Please upload an image or enter Custom Instructions / Video Prompt first.");
      return;
    }

    setIsGeneratingScript(true);
    const providerLabel = textProvider === "nvidia" ? "NVIDIA AI" : "Google Gemini";
    const durationLabel = durationMode === "auto" ? "Auto duration" : `${durationMode}s`;
    toast.info(`Generating dynamic promotional voice script (${durationLabel}) with ${providerLabel}...`);

    try {
      const result = await generateDynamicVoiceScript({
        customInstructions,
        videoMotionPrompt: videoPrompt,
        imageUrl: imagePreviewUrl || undefined,
        textProvider,
        languageId: voiceoverLanguage,
        voiceGender,
        durationSelection: durationMode,
        aspectRatio,
      });

      setVoiceoverScript(result.script);
      setVoiceAudioBase64(null);
      setVoiceAudioBlob(null);
      setActualVoiceDurationSec(null);

      if (result.motionPrompt) {
        setVideoPrompt(result.motionPrompt);
      }

      const detected = analyzeScriptTiming(result.script, voiceoverLanguage);
      toast.success(
        durationMode === "auto"
          ? `Script ready (~${detected.estimatedSpeechSeconds}s speech) — Auto Duration set to ${detected.autoBucketDuration}s!`
          : `Promotional voice script generated for ${durationMode}s! Click 'Preview' to hear it.`
      );
    } catch (err: unknown) {
      console.error("Generate script error:", err);
      const msg = err instanceof Error ? err.message : String(err);
      toast.error(msg || "Failed to generate promotional voice script");
    } finally {
      setIsGeneratingScript(false);
    }
  };

  const handleShortenVoiceScript = async () => {
    const trimmed = voiceoverScript.trim();
    if (!trimmed || durationMode === "auto") return;

    setIsShorteningScript(true);
    toast.info(`Condensing script cleanly for ${durationMode}s video without rushing...`);
    try {
      const shortened = await shortenVoiceScriptWithAi({
        currentScript: trimmed,
        targetDuration: durationMode,
        languageId: voiceoverLanguage,
        textProvider,
      });

      setVoiceoverScript(shortened);
      setVoiceAudioBase64(null);
      setVoiceAudioBlob(null);
      setActualVoiceDurationSec(null);
      toast.success(`Script condensed to fit ${durationMode}s cleanly!`);
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : String(err);
      toast.error(msg || "Failed to shorten script");
    } finally {
      setIsShorteningScript(false);
    }
  };

  // ---------------------------------------------------------------------------
  // Helper: Retrieve stored Runway API Key
  // ---------------------------------------------------------------------------
  const getStoredRunwayKey = async (): Promise<string> => {
    const local = localStorage.getItem("runway_api_key");
    if (local && local.trim()) return local.trim();
    try {
      const { data: { user } } = await supabase.auth.getUser();
      if (user) {
        const { data } = await supabase
          .from("api_credentials")
          .select("runway_api_key")
          .eq("user_id", user.id)
          .maybeSingle();
        const key = (data as any)?.runway_api_key;
        if (key && typeof key === "string" && key.trim()) {
          return key.trim();
        }
      }
    } catch (err) {
      console.warn("Could not check api_credentials for runway key:", err);
    }
    return "";
  };

  // ---------------------------------------------------------------------------
  // Helper: Direct Runway Gen-4 Turbo Video Generation
  // ---------------------------------------------------------------------------
  const generateRunwayGen4Direct = async (options: {
    apiKey: string;
    imageUrl: string;
    promptText: string;
    durationSeconds: number;
    aspectRatio: string;
    onProgress?: (pct: number, status: string) => void;
  }): Promise<string | null> => {
    const { apiKey, imageUrl, promptText, durationSeconds, aspectRatio, onProgress } = options;
    const cleanKey = apiKey.replace(/^Bearer\s+/i, "").trim();
    const runwayRatio = aspectRatio === "9:16" ? "768:1280" : aspectRatio === "1:1" ? "1024:1024" : "1280:768";
    const runwayDuration = durationSeconds >= 10 ? 10 : 5;

    const isImageToVideo = Boolean(imageUrl && (imageUrl.startsWith("https://") || imageUrl.startsWith("http://")));
    const endpointPath = isImageToVideo ? "/v1/image_to_video" : "/v1/text_to_video";

    const requestBody: Record<string, any> = {
      promptText: promptText || "Cinematic high quality commercial advertisement video",
      model: isImageToVideo ? "gen4_turbo" : "gen4.5",
      duration: runwayDuration,
      ratio: runwayRatio,
    };
    if (isImageToVideo) {
      requestBody.promptImage = imageUrl;
    }

    const candidateBases = import.meta.env.DEV
      ? ["/api/runway-dev", "/api/runway", "https://api.dev.runwayml.com", "https://api.runwayml.com"]
      : ["https://api.dev.runwayml.com", "https://api.runwayml.com"];

    let chosenBase = candidateBases[0];
    let res: Response | null = null;
    let lastError = "";

    for (const base of candidateBases) {
      try {
        const attempt = await fetch(`${base}${endpointPath}`, {
          method: "POST",
          headers: {
            Authorization: `Bearer ${cleanKey}`,
            "Content-Type": "application/json",
            "X-Runway-Version": "2024-09-13",
          },
          body: JSON.stringify(requestBody),
        });

        if (attempt.ok) {
          res = attempt;
          chosenBase = base;
          break;
        }

        const errText = await attempt.text();
        if (errText.includes("Incorrect hostname for API key")) {
          lastError = errText;
          continue;
        }
        lastError = errText;
        break;
      } catch (e: any) {
        lastError = e?.message || String(e);
      }
    }

    if (!res || !res.ok) {
      throw new Error(`Runway Gen-4 API error: ${lastError.slice(0, 160)}`);
    }

    const taskData = await res.json();
    const taskId = taskData.id;
    if (!taskId) throw new Error("Runway did not return a valid task ID");

    onProgress?.(30, "Runway Gen-4 AI animating video frames...");

    for (let i = 0; i < 45; i++) {
      await new Promise((r) => setTimeout(r, 3000));
      try {
        const checkRes = await fetch(`${chosenBase}/v1/tasks/${taskId}`, {
          headers: {
            Authorization: `Bearer ${cleanKey}`,
            "X-Runway-Version": "2024-09-13",
          },
        });

        if (checkRes.ok) {
          const checkData = await checkRes.json();
          if (checkData.status === "SUCCEEDED" && checkData.output?.[0]) {
            return checkData.output[0];
          }
          if (checkData.status === "FAILED") {
            throw new Error(`Runway video failed: ${checkData.failure || "Generation failed"}`);
          }
          if (checkData.progress) {
            const pct = Math.min(95, 30 + Math.round(checkData.progress * 65));
            onProgress?.(pct, `Runway Gen-4 animating... ${Math.round(checkData.progress * 100)}%`);
          }
        }
      } catch (pollErr: any) {
        if (pollErr.message?.includes("Runway video failed")) throw pollErr;
        console.warn("Polling warning:", pollErr);
      }
    }

    throw new Error("Runway video generation timed out");
  };

  // ---------------------------------------------------------------------------
  // Video Generation Handler
  // ---------------------------------------------------------------------------
  const handleGenerateVideo = async () => {
    if (!imagePreviewUrl) {
      toast.error("Please upload an image first.");
      return;
    }

    setIsGenerating(true);
    setGenerationProgress(5);
    setGenerationStatusText("Composing full aspect-ratio frame...");

    try {
      let finalVideoUrl = "";
      let finalBlob: Blob | null = null;
      let usedProvider = selectedProvider;
      let usedModel = "Built-in High-Speed MP4";

      // Prepare voiceover audio blob if script exists & measure real duration
      let audioBlobToAttach: Blob | undefined = voiceAudioBlob || undefined;
      let resolvedDuration = duration;

      if (enableVoiceover && voiceoverScript.trim() && !audioBlobToAttach) {
        try {
          setGenerationStatusText("Synthesizing voiceover audio track...");
          const userElevenLabsKey = localStorage.getItem("elevenlabs_api_key") || undefined;
          const synthResult = await synthesizeVoiceAudio({
            text: voiceoverScript.trim(),
            language: voiceoverLanguage,
            voiceGender,
            voiceId: selectedVoiceId,
            elevenLabsKey: userElevenLabsKey,
          });
          if (synthResult.audioBase64) {
            setVoiceAudioBase64(synthResult.audioBase64);
            audioBlobToAttach = base64ToBlob(synthResult.audioBase64);
            setVoiceAudioBlob(audioBlobToAttach);
          }
        } catch (audioErr) {
          console.warn("Auto voiceover synthesis note:", audioErr);
        }
      }

      if (audioBlobToAttach) {
        const realAudioSec = await measureAudioBlobDuration(audioBlobToAttach);
        if (realAudioSec > 0) {
          setActualVoiceDurationSec(Number(realAudioSec.toFixed(1)));
          if (durationMode === "auto") {
            const autoBucket = pickBucketForSpeechDuration(realAudioSec);
            resolvedDuration = Math.max(autoBucket, Math.ceil(realAudioSec + 0.9));
            if (resolvedDuration <= 60) {
              resolvedDuration = autoBucket;
            }
          } else if (realAudioSec > durationMode - 0.5) {
            toast.warning(
              `Voiceover (${realAudioSec.toFixed(1)}s) is longer than your selected ${durationMode}s duration. Video will finish speaking cleanly without cutting final words; use "Shorten Script with AI" to fit ${durationMode}s.`,
              { duration: 6000 }
            );
          }
        }
      }

      // 1. Compose the exact target framing in full quality (1080p / selected resolution)
      setGenerationStatusText("Pre-rendering full aspect-ratio frame...");
      const framedComp = await composeFramedImage(imagePreviewUrl, {
        aspectRatio,
        framingMode,
        resolution,
      });

      // Upload preprocessed composition to storage so cloud AI models (Runway, Veo, etc.)
      // receive the exact target aspect-ratio frame and NEVER crop left/right content!
      let storedImageUrl = framedComp.dataUrl;
      try {
        setGenerationStatusText("Uploading composition to cloud storage...");
        const compFile = new File(
          [framedComp.blob],
          `framed_${aspectRatio.replace(":", "x")}_${Date.now()}.png`,
          { type: "image/png" }
        );
        storedImageUrl = await uploadCustomImageToStorage(compFile, (p) => {
          setGenerationProgress(Math.min(20, Math.round(p * 0.2)));
        });
      } catch (uploadErr) {
        console.warn("Storage upload note (will continue with composition URL):", uploadErr);
      }

      // 2. Cloud AI Video Generation
      const hasCloudProvider =
        selectedProvider === "runway" ||
        selectedProvider === "veo" ||
        selectedProvider === "leonardo" ||
        selectedProvider === "sora" ||
        selectedProvider === "nvidia" ||
        selectedProvider === "pexels";

      if (hasCloudProvider || selectedProvider === "auto") {
        const runwayKey = await getStoredRunwayKey();

        // 2a. Direct Runway Gen-4 Turbo execution when Runway is selected and key is present
        if ((selectedProvider === "runway" || selectedProvider === "auto") && runwayKey) {
          try {
            setGenerationStatusText("Calling Runway Gen-4 AI engine directly...");
            const directUrl = await generateRunwayGen4Direct({
              apiKey: runwayKey,
              imageUrl: storedImageUrl,
              promptText: videoPrompt,
              durationSeconds: resolvedDuration,
              aspectRatio,
              onProgress: (pct, text) => {
                setGenerationProgress(pct);
                setGenerationStatusText(text);
              },
            });
            if (directUrl) {
              finalVideoUrl = directUrl;
              usedProvider = "runway";
              usedModel = "Runway Gen-4 Turbo";
              setGenerationProgress(100);
            }
          } catch (directRunwayErr) {
            console.warn("Direct Runway Gen-4 call note:", directRunwayErr);
            if (selectedProvider === "runway") {
              toast.info("Direct Runway Gen-4 note: " + (directRunwayErr instanceof Error ? directRunwayErr.message : "check network/quota") + ". Trying cloud gateway...");
            }
          }
        }

        // 2b. If direct Runway was not used or did not produce a URL, invoke edge function
        if (!finalVideoUrl) {
          setGenerationStatusText(`Calling ${selectedProvider.toUpperCase()} image-to-video service...`);
          try {
            const { data: cloudRes, error: edgeErr } = await supabase.functions.invoke("image-to-video", {
              body: {
                prompt: videoPrompt,
                image: storedImageUrl,
                provider: selectedProvider,
                aspectRatio,
                durationSeconds: resolvedDuration,
                motionStyle,
                cameraMovement,
                model: "gen4_turbo",
                apiKey: runwayKey || undefined,
              },
            });

            if (!edgeErr && cloudRes?.success && cloudRes?.videoUrl) {
              finalVideoUrl = cloudRes.videoUrl;
              usedProvider = cloudRes.provider || selectedProvider;
              usedModel = cloudRes.model || "Cloud AI Video";
              setGenerationProgress(100);
            } else {
              const rawError = String(cloudRes?.error || edgeErr?.message || "");
              const isSunsetOrDeprecated =
                rawError.includes("gen3a_turbo") ||
                rawError.includes("deprecated") ||
                rawError.includes("sunset") ||
                rawError.includes("no longer accepts new generations");

              if (isSunsetOrDeprecated) {
                toast.warning(
                  "Runway Gen-3 was sunset by provider (gen3a_turbo retired). Rendering seamlessly with Built-in High-Speed MP4 Engine...",
                  { duration: 6000 }
                );
              } else if (rawError) {
                toast.warning(
                  `${selectedProvider === "veo" ? "Google Veo requires Vertex AI allowlist access" : selectedProvider === "nvidia" ? "NVIDIA Cosmos requires a self-hosted GPU container" : "Cloud video gateway: " + rawError.slice(0, 90)}. Rendering with Built-in High-Speed MP4 Engine...`,
                  { duration: 6000 }
                );
              }
              // Do NOT throw! Fall through to Built-in High-Speed MP4 Engine
            }
          } catch (cloudErr: unknown) {
            console.warn("Cloud video invocation note:", cloudErr);
            toast.warning("Cloud video gateway unavailable. Seamlessly rendering with Built-in High-Speed MP4 Engine...", { duration: 5000 });
            // Do NOT throw! Fall through to Built-in High-Speed MP4 Engine
          }
        }
      }

      // 3. Synchronize audio with cloud video (if returned) OR render via Client-side Motion & Camera Engine
      let actualRenderedDuration = resolvedDuration;
      if (finalVideoUrl && audioBlobToAttach && !finalBlob) {
        try {
          setGenerationStatusText("Synchronizing voiceover audio with AI video...");
          const dlRes = await fetch(finalVideoUrl);
          if (dlRes.ok) {
            const rawCloudBlob = await dlRes.blob();
            const b64 = voiceAudioBase64 || (await new Promise<string>((resolve) => {
              const reader = new FileReader();
              reader.onloadend = () => resolve(String(reader.result || ""));
              reader.readAsDataURL(audioBlobToAttach);
            }));
            const targetW = resolution === "1080p" ? (aspectRatio === "16:9" ? 1920 : 1080) : (aspectRatio === "16:9" ? 1280 : 720);
            const targetH = resolution === "1080p" ? (aspectRatio === "9:16" ? 1920 : 1080) : (aspectRatio === "9:16" ? 1280 : 720);
            const realSec = actualVoiceDurationSec || scriptTiming.estimatedSpeechSeconds;
            const syncedDurMs = Math.max(resolvedDuration, Math.ceil(realSec + 0.9)) * 1000;
            const muxedBlob = await createPromoVideoWithAudio({
              videoBlob: rawCloudBlob,
              voiceAudioBase64: b64,
              width: targetW,
              height: targetH,
              durationMs: syncedDurMs,
              minDurationMs: 5000,
              maxDurationMs: 90000,
              fitMode: "contain",
            });
            finalBlob = muxedBlob;
            finalVideoUrl = URL.createObjectURL(muxedBlob);
            actualRenderedDuration = Math.round(syncedDurMs / 1000);
          }
        } catch (muxErr) {
          console.warn("Cloud video audio sync note (keeping cloud video URL):", muxErr);
        }
      }

      if (!finalVideoUrl) {
        setGenerationStatusText("Generating motion frames synced to voiceover timing...");
        const result = await generateVideoFromImage({
          imageUrl: imagePreviewUrl,
          prompt: videoPrompt,
          durationSeconds: resolvedDuration,
          aspectRatio,
          resolution,
          motionStyle,
          cameraMovement,
          framingMode,
          audioBlob: audioBlobToAttach,
          backgroundMusic,
          onProgress: (pct, text) => {
            setGenerationProgress(pct);
            setGenerationStatusText(text);
          },
        });

        finalBlob = result.videoBlob;
        finalVideoUrl = result.videoUrl;
        actualRenderedDuration = Math.round(result.duration);
        usedProvider = "high_speed_mp4";
        usedModel = `${motionStyle} (${cameraMovement}) • ${framingMode === "contain_blur" ? "Smart Contain" : framingMode === "smart_crop" ? "Smart Crop" : "Letterbox"}`;
      }

      setGeneratedVideoBlob(finalBlob);
      setGeneratedVideoUrl(finalVideoUrl);

      // 4. Persist record to database
      await saveVideoGeneration({
        original_image_url: storedImageUrl,
        generated_video_url: finalVideoUrl,
        video_prompt: videoPrompt,
        provider: usedProvider,
        model: usedModel,
        duration: actualRenderedDuration,
        aspect_ratio: aspectRatio,
        motion_style: motionStyle,
        camera_movement: cameraMovement,
        generation_status: "completed",
      });

      await loadHistory();
      toast.success("Video generated successfully!");
    } catch (err: unknown) {
      console.error("Video generation error:", err);
      const msg = err instanceof Error ? err.message : "Failed to generate video from image.";
      toast.error(msg);
    } finally {
      setIsGenerating(false);
      setGenerationStatusText("");
    }
  };

  const handleDownloadMp4 = () => {
    if (!generatedVideoUrl) return;
    const a = document.createElement("a");
    a.href = generatedVideoUrl;
    const ratioSlug = aspectRatio.replace(":", "x");
    const modeSlug = framingMode.replace("_", "-");
    a.download = `video_${ratioSlug}_${modeSlug}_${motionStyle.toLowerCase().replace(/\s+/g, "_")}_${cameraMovement.toLowerCase().replace(/\s+/g, "_")}_${duration}s_${Date.now()}.mp4`;
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    toast.success("MP4 video downloaded!");
  };

  return (
    <div className="space-y-6">
      {/* Top Banner / Navigation */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 pb-2 border-b">
        <div>
          <h2 className="text-xl font-bold flex items-center gap-2 text-foreground">
            <Film className="h-5 w-5 text-purple-600" />
            Custom Image Upload & Image-to-Video Generation
          </h2>
          <p className="text-xs text-muted-foreground">
            Upload your real product photograph or retail poster, configure camera motion, and synthesize a high-definition MP4 promotional video.
          </p>
        </div>
        <div className="flex items-center gap-2">
          <Button
            type="button"
            variant="outline"
            size="sm"
            onClick={() => setIsHistoryOpen(!isHistoryOpen)}
            className="text-xs h-8"
          >
            <History className="h-3.5 w-3.5 mr-1 text-muted-foreground" />
            History ({historyList.length})
          </Button>
          {onBackToTemplates && (
            <Button
              type="button"
              variant="ghost"
              size="sm"
              onClick={onBackToTemplates}
              className="text-xs h-8"
            >
              Back to Templates
            </Button>
          )}
        </div>
      </div>

      {/* Main Grid: Left Panel (Upload & Controls) | Right Panel (Preview & Actions) */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
        
        {/* =================================================================== */}
        {/* LEFT PANEL: Upload & Controls (7 cols on lg) */}
        {/* =================================================================== */}
        <div className="lg:col-span-7 space-y-5">
          
          {/* 1. Custom Image Upload Zone */}
          <Card className="border shadow-sm">
            <CardHeader className="pb-3">
              <CardTitle className="text-sm font-semibold flex items-center justify-between">
                <span className="flex items-center gap-1.5">
                  <UploadCloud className="h-4 w-4 text-primary" />
                  1. Custom Image Upload
                </span>
                {imageMetadata && (
                  <Badge variant="outline" className="text-[10px] text-success border-success/30 font-mono">
                    <FileCheck className="h-3 w-3 mr-1" />
                    {imageMetadata.width} × {imageMetadata.height} px
                  </Badge>
                )}
              </CardTitle>
              <CardDescription className="text-xs">
                Select an image directly from your local computer or mobile device (JPG, JPEG, PNG, WEBP up to 25MB).
              </CardDescription>
            </CardHeader>
            <CardContent className="space-y-3">
              <input
                ref={fileInputRef}
                type="file"
                accept="image/png, image/jpeg, image/jpg, image/webp"
                className="hidden"
                onChange={(e) => {
                  if (e.target.files && e.target.files[0]) {
                    handleFileSelect(e.target.files[0]);
                  }
                }}
              />

              {!imagePreviewUrl ? (
                <div
                  onDragOver={(e) => { e.preventDefault(); setIsDragOver(true); }}
                  onDragLeave={() => setIsDragOver(false)}
                  onDrop={handleDrop}
                  className={`border-2 border-dashed rounded-xl p-8 text-center transition-all flex flex-col items-center justify-center gap-3 ${
                    isDragOver
                      ? "border-primary bg-primary/10 scale-[1.01]"
                      : "border-muted-foreground/25 hover:border-primary/60 hover:bg-muted/40"
                  }`}
                >
                  <div className="p-3 bg-primary/10 rounded-full text-primary">
                    <UploadCloud className="h-7 w-7" />
                  </div>
                  <div className="space-y-1">
                    <p className="text-sm font-semibold text-foreground">Upload or Capture Screenshot Image</p>
                    <p className="text-xs text-muted-foreground max-w-sm">
                      Select JPG, JPEG, PNG, or WEBP from your computer/mobile, or press <kbd className="px-1.5 py-0.5 text-[11px] font-mono bg-muted border rounded">Ctrl+V</kbd> to paste a captured screenshot.
                    </p>
                  </div>
                  <div className="flex items-center gap-2 pt-1 flex-wrap justify-center">
                    <Button
                      type="button"
                      size="sm"
                      variant="default"
                      onClick={() => fileInputRef.current?.click()}
                      className="text-xs gap-1.5 font-medium shadow-xs"
                    >
                      <ImageIcon className="h-3.5 w-3.5" />
                      Browse Image File
                    </Button>
                    <Button
                      type="button"
                      size="sm"
                      variant="outline"
                      onClick={handlePasteScreenshot}
                      className="text-xs gap-1.5"
                    >
                      <Clipboard className="h-3.5 w-3.5" />
                      Paste Screenshot (Ctrl+V)
                    </Button>
                  </div>

                  {/* Public Image URL Loader */}
                  <div className="w-full max-w-md pt-2 border-t border-muted-foreground/15 mt-1">
                    <div className="flex items-center gap-2">
                      <input
                        type="url"
                        value={imageUrlInput}
                        onChange={(e) => setImageUrlInput(e.target.value)}
                        onKeyDown={(e) => {
                          if (e.key === "Enter") {
                            e.preventDefault();
                            handleLoadImageUrl();
                          }
                        }}
                        placeholder="Or paste public image URL..."
                        className="flex h-8 w-full rounded-md border border-input bg-background/80 px-3 py-1 text-xs shadow-xs transition-colors placeholder:text-muted-foreground focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-ring disabled:cursor-not-allowed disabled:opacity-50"
                      />
                      <Button
                        type="button"
                        variant="outline"
                        size="sm"
                        onClick={handleLoadImageUrl}
                        disabled={isLoadingImageUrl || !imageUrlInput.trim()}
                        className="h-8 px-3 text-xs shrink-0 font-medium bg-card hover:bg-accent border-border"
                      >
                        {isLoadingImageUrl ? (
                          <>
                            <Loader2 className="h-3 w-3 animate-spin mr-1" />
                            Loading...
                          </>
                        ) : (
                          "Load URL"
                        )}
                      </Button>
                    </div>
                  </div>
                </div>
              ) : (
                <div className="space-y-3">
                  {/* Image Metadata & Framing Bar */}
                  <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 p-2.5 rounded-lg border bg-muted/30 text-xs">
                    <div className="min-w-0">
                      <p className="font-semibold text-foreground truncate">{imageMetadata?.name || "Uploaded Image"}</p>
                      <p className="text-muted-foreground text-[11px] flex items-center gap-2 mt-0.5">
                        <span>Size: <strong className="font-mono text-foreground">{imageMetadata?.sizeKb || 0} KB</strong></span>
                        <span>•</span>
                        <span>Original: <strong className="font-mono text-foreground">{imageMetadata?.width} × {imageMetadata?.height} px</strong></span>
                        <span>•</span>
                        <span className="text-emerald-500 font-medium">{imageMetadata?.orientation}</span>
                      </p>
                    </div>
                    <div className="flex items-center gap-1.5 self-start sm:self-center">
                      <Badge variant="outline" className="text-[10px] font-mono border-purple-500/30 text-purple-400 bg-purple-500/10">
                        Target: {IMAGE_ASPECT_RATIOS[aspectRatio].label}
                      </Badge>
                      <Badge variant="outline" className="text-[10px] border-emerald-500/30 text-emerald-400 bg-emerald-500/10">
                        Zero Crop (Contain)
                      </Badge>
                    </div>
                  </div>

                  {/* Preview Toolbar with Zoom & Fit Options */}
                  <div className="flex flex-wrap items-center justify-between gap-2 p-2 rounded-lg bg-muted/40 border">
                    <div className="flex items-center gap-1.5 flex-wrap">
                      <Button
                        type="button"
                        size="sm"
                        variant={previewFitMode === "fit" && previewZoom === 100 ? "secondary" : "outline"}
                        onClick={handleFitImage}
                        className="h-7 text-xs px-2.5 gap-1 font-medium"
                        title="Fit entire image inside preview area without cropping"
                      >
                        <Maximize2 className="h-3 w-3" />
                        Fit to Screen
                      </Button>
                      <Button
                        type="button"
                        size="sm"
                        variant={previewFitMode === "original" && previewZoom === 100 ? "secondary" : "outline"}
                        onClick={handleOriginalSize}
                        className="h-7 text-xs px-2.5 gap-1 font-medium"
                        title="Display at natural 100% pixel dimensions"
                      >
                        <Minimize2 className="h-3 w-3" />
                        Original Size (1:1)
                      </Button>
                      <div className="flex items-center gap-1 border rounded px-1 py-0.5 bg-background">
                        <Button
                          type="button"
                          size="icon"
                          variant="ghost"
                          onClick={handleZoomOut}
                          disabled={previewZoom <= 25}
                          className="h-5 w-5 text-muted-foreground hover:text-foreground"
                          title="Reduce display size"
                        >
                          <ZoomOut className="h-3 w-3" />
                        </Button>
                        <span className="text-[11px] font-mono w-10 text-center select-none">{previewZoom}%</span>
                        <Button
                          type="button"
                          size="icon"
                          variant="ghost"
                          onClick={handleZoomIn}
                          disabled={previewZoom >= 250}
                          className="h-5 w-5 text-muted-foreground hover:text-foreground"
                          title="Enlarge display size"
                        >
                          <ZoomIn className="h-3 w-3" />
                        </Button>
                      </div>
                    </div>
                    <div className="flex items-center gap-1.5">
                      <Button
                        type="button"
                        size="sm"
                        variant="outline"
                        className="h-7 text-xs px-2 gap-1"
                        onClick={() => fileInputRef.current?.click()}
                      >
                        <RefreshCw className="h-3 w-3 mr-0.5" />
                        Replace
                      </Button>
                      <Button
                        type="button"
                        size="sm"
                        variant="ghost"
                        className="h-7 text-xs px-2 text-destructive hover:bg-destructive/10 gap-1"
                        onClick={handleRemoveImage}
                      >
                        <Trash2 className="h-3 w-3 mr-0.5" />
                        Remove
                      </Button>
                    </div>
                  </div>

                  {/* Responsive Complete Image Preview Viewport */}
                  <div className="relative rounded-xl border bg-slate-950 overflow-hidden min-h-[300px] max-h-[500px] flex items-center justify-center p-3 select-none">
                    {/* Subtle grid background to clearly delineate transparent or edge-to-edge images */}
                    <div
                      className="absolute inset-0 opacity-15 pointer-events-none"
                      style={{
                        backgroundImage:
                          "radial-gradient(circle at 1px 1px, rgba(255,255,255,0.2) 1px, transparent 0)",
                        backgroundSize: "16px 16px",
                      }}
                    />

                    {/* Centered Image Container with 100% uncropped display */}
                    <div className="w-full h-full flex items-center justify-center overflow-auto max-h-[460px] p-1">
                      <img
                        src={imagePreviewUrl}
                        alt="Original Uploaded Source"
                        className={`transition-all duration-200 select-none shadow-2xl rounded ${
                          previewFitMode === "fit"
                            ? "max-w-full max-h-[450px] object-contain"
                            : "object-contain"
                        }`}
                        style={{
                          transform: `scale(${previewZoom / 100})`,
                          transformOrigin: "center center",
                          maxWidth: previewFitMode === "fit" ? "100%" : undefined,
                          maxHeight: previewFitMode === "fit" ? "450px" : undefined,
                        }}
                      />
                    </div>

                    {/* Corner Metadata Badges */}
                    <div className="absolute top-2.5 left-2.5 flex items-center gap-1.5 pointer-events-none">
                      <Badge variant="secondary" className="bg-black/80 text-white backdrop-blur text-[10px] font-mono border-white/10">
                        {imageMetadata?.width} × {imageMetadata?.height} px
                      </Badge>
                      <Badge variant="outline" className="bg-black/60 text-emerald-400 border-emerald-500/30 text-[10px]">
                        {imageMetadata?.orientation}
                      </Badge>
                    </div>

                    <div className="absolute bottom-2.5 right-2.5 flex items-center gap-1.5 pointer-events-none">
                      <Badge variant="secondary" className="bg-black/80 text-white backdrop-blur text-[10px] font-mono border-white/10">
                        Output: {IMAGE_ASPECT_RATIOS[aspectRatio].label}
                      </Badge>
                    </div>
                  </div>
                </div>
              )}

              {isUploadingImage && (
                <div className="space-y-1 pt-1">
                  <div className="flex justify-between text-xs text-muted-foreground">
                    <span>Processing image...</span>
                    <span>{uploadProgress}%</span>
                  </div>
                  <Progress value={uploadProgress} className="h-1.5" />
                </div>
              )}
            </CardContent>
          </Card>

          {/* Text AI Provider & Custom Instructions (identical to Poster flow) */}
          <Card className="border shadow-sm">
            <CardHeader className="pb-3">
              <CardTitle className="text-sm font-semibold flex items-center gap-1.5">
                <Sparkles className="h-4 w-4 text-primary" />
                Text AI Provider & Custom Instructions
              </CardTitle>
            </CardHeader>
            <CardContent className="space-y-4">
              <div className="space-y-2">
                <Label>Text AI Provider</Label>
                <Select value={textProvider} onValueChange={(v) => setTextProvider(v as "gemini" | "nvidia")}>
                  <SelectTrigger>
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="gemini">
                      Google Gemini {availableKeys.gemini_api_key && <Badge variant="outline" className="ml-1 text-xs">Active</Badge>}
                    </SelectItem>
                    <SelectItem value="nvidia">
                      NVIDIA Nemotron Reasoning {availableKeys.nvidia_api_key && <Badge variant="outline" className="ml-1 text-xs">Active</Badge>}
                    </SelectItem>
                  </SelectContent>
                </Select>
              </div>

              <div className="space-y-2">
                <Label htmlFor="custom-instructions">Custom Instructions (Optional)</Label>
                <Textarea
                  id="custom-instructions"
                  value={customInstructions}
                  onChange={(e) => setCustomInstructions(e.target.value)}
                  placeholder="Add any specific requirements or tone preferences..."
                  rows={3}
                />
              </div>
            </CardContent>
          </Card>

          {/* Add a Voiceover & Script (Optional) */}
          <Card className="border shadow-sm">
            <CardHeader className="pb-3">
              <div className="flex items-center justify-between">
                <CardTitle className="text-sm font-semibold flex items-center gap-1.5">
                  <Mic className="h-4 w-4 text-primary" />
                  Add a Voiceover & Script (Optional)
                </CardTitle>
                <Badge variant="outline" className="text-[10px]">
                  Multilingual AI Voice
                </Badge>
              </div>
              <CardDescription className="text-xs">
                Select your target language, persona, and generate a high-converting promotional voice script.
              </CardDescription>
            </CardHeader>
            <CardContent className="space-y-4">
              {/* Language, Gender, Persona Controls */}
              <div className="space-y-2">
                <div className="flex items-center justify-between">
                  <Label className="text-xs font-medium flex items-center gap-1">
                    <Globe className="h-3.5 w-3.5 text-primary" /> Voiceover Language
                  </Label>
                  {isRtlLanguage(voiceoverLanguage) && (
                    <Badge variant="outline" className="text-[10px] text-amber-600 dark:text-amber-400">
                      RTL Text Direction
                    </Badge>
                  )}
                </div>
                <Select value={voiceoverLanguage} onValueChange={handleLanguageChange}>
                  <SelectTrigger className="h-8 text-xs bg-background">
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    {SUPPORTED_LANGUAGES.map((lang) => (
                      <SelectItem key={lang.id} value={lang.id} className="text-xs">
                        {lang.flagEmoji} {lang.label} ({lang.nativeName})
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>

                <div className="grid grid-cols-2 gap-2 pt-1">
                  <div className="space-y-1">
                    <Label className="text-[10px] text-muted-foreground">Voice Gender</Label>
                    <div className="grid grid-cols-2 gap-1">
                      <button
                        type="button"
                        onClick={() => handleGenderChange("female")}
                        className={`rounded border py-1 text-xs font-medium transition-colors ${
                          voiceGender === "female"
                            ? "border-primary bg-primary/15 text-primary font-semibold"
                            : "border-border text-muted-foreground bg-card"
                        }`}
                      >
                        Female
                      </button>
                      <button
                        type="button"
                        onClick={() => handleGenderChange("male")}
                        className={`rounded border py-1 text-xs font-medium transition-colors ${
                          voiceGender === "male"
                            ? "border-primary bg-primary/15 text-primary font-semibold"
                            : "border-border text-muted-foreground bg-card"
                        }`}
                      >
                        Male
                      </button>
                    </div>
                  </div>

                  <div className="space-y-1">
                    <Label className="text-[10px] text-muted-foreground">Voice Persona</Label>
                    <Select value={selectedVoiceId} onValueChange={setSelectedVoiceId}>
                      <SelectTrigger className="h-7 text-xs bg-background">
                        <SelectValue />
                      </SelectTrigger>
                      <SelectContent>
                        {getVoicesForLanguage(voiceoverLanguage, voiceGender).map((v) => (
                          <SelectItem key={v.id} value={v.id} className="text-xs">
                            {v.name}
                          </SelectItem>
                        ))}
                      </SelectContent>
                    </Select>
                  </div>
                </div>
              </div>

              {/* Generate Voice Script Button */}
              <Button
                type="button"
                onClick={handleGenerateVoiceScript}
                disabled={isGeneratingScript}
                className="w-full font-medium text-xs h-9 gap-1.5 shadow-sm"
              >
                {isGeneratingScript ? (
                  <>
                    <Loader2 className="h-4 w-4 animate-spin" />
                    Generating Promotional Voice Script...
                  </>
                ) : (
                  <>
                    <Sparkles className="h-4 w-4" />
                    Generate Promotional Voice Script
                  </>
                )}
              </Button>

              {/* Voice Script Textarea & Action Bar */}
              <div className="space-y-2 pt-1 border-t">
                <div className="flex items-center justify-between flex-wrap gap-2">
                  <Label className="text-xs font-medium flex items-center gap-1">
                    <FileCheck className="h-3.5 w-3.5 text-primary" />
                    Promotional Voice Script ({SUPPORTED_LANGUAGES.find((l) => l.id === voiceoverLanguage)?.nativeName || voiceoverLanguage})
                  </Label>
                  <div className="flex items-center gap-1.5 flex-wrap">
                    <span className="text-[10px] text-muted-foreground font-mono">
                      {scriptTiming.wordCount} words
                      {!scriptTiming.isEmpty && ` • ~${effectiveSpeechSeconds.toFixed(1)}s voice`}
                    </span>
                    <span className="text-[10px] text-muted-foreground">•</span>
                    {durationMode === "auto" ? (
                      <Badge variant="secondary" className="text-[10px] h-5 px-1.5 font-medium text-primary">
                        Auto Video: {duration}s
                      </Badge>
                    ) : (
                      <span className={`text-[10px] font-medium ${!durationFit.fits ? "text-amber-600 dark:text-amber-400" : "text-primary"}`}>
                        Target: {DURATION_WORD_BOUNDS[durationMode].minWords}–{DURATION_WORD_BOUNDS[durationMode].maxWords} words ({durationMode}s)
                      </span>
                    )}
                    {voiceoverScript.trim() && (
                      <>
                        <Button
                          type="button"
                          variant="ghost"
                          size="sm"
                          className="h-6 px-1.5 text-[10px] gap-1"
                          onClick={handlePreviewVoiceover}
                          disabled={isPreviewingVoice}
                          title="Preview voiceover audio"
                        >
                          {isPreviewingVoice ? (
                            <Loader2 className="h-3 w-3 animate-spin" />
                          ) : (
                            <Volume2 className="h-3 w-3 text-primary" />
                          )}
                          <span>Preview</span>
                        </Button>
                        <Button
                          type="button"
                          variant="outline"
                          size="sm"
                          className="h-6 px-1.5 text-[10px] gap-1 border-primary/40 text-primary hover:bg-primary/10"
                          onClick={handleDownloadVoice}
                          disabled={isDownloadingVoice}
                          title="Download voiceover (.mp3)"
                        >
                          {isDownloadingVoice ? (
                            <Loader2 className="h-3 w-3 animate-spin" />
                          ) : (
                            <Download className="h-3 w-3" />
                          )}
                          <span>Voice .mp3</span>
                        </Button>
                        <Button
                          type="button"
                          variant="ghost"
                          size="sm"
                          className="h-6 w-6 p-0"
                          onClick={() => {
                            navigator.clipboard.writeText(voiceoverScript);
                            toast.success("Voice script copied to clipboard!");
                          }}
                          title="Copy script"
                        >
                          <Copy className="h-3 w-3" />
                        </Button>
                      </>
                    )}
                  </div>
                </div>

                <Textarea
                  value={voiceoverScript}
                  onChange={(e) => {
                    setVoiceoverScript(e.target.value);
                    setVoiceAudioBase64(null);
                    setVoiceAudioBlob(null);
                    setActualVoiceDurationSec(null);
                  }}
                  dir={isRtlLanguage(voiceoverLanguage) ? "rtl" : "ltr"}
                  rows={4}
                  placeholder="Click 'Generate Promotional Voice Script' or type your custom voiceover script here..."
                  className={`text-xs ${
                    isRtlLanguage(voiceoverLanguage) ? "text-right font-sans text-sm" : "font-sans"
                  }`}
                />

                {/* Too Long Script Warning + AI Shortening Offer */}
                {durationMode !== "auto" && !durationFit.fits && (
                  <div className="rounded-md border border-amber-500/40 bg-amber-500/10 p-2.5 text-xs space-y-2">
                    <div className="flex items-start gap-2 text-amber-900 dark:text-amber-200">
                      <AlertCircle className="h-4 w-4 text-amber-500 shrink-0 mt-0.5" />
                      <div className="leading-relaxed">
                        <span className="font-semibold">
                          Script (~{effectiveSpeechSeconds.toFixed(1)}s) is too long for a {durationMode}s video
                        </span>{" "}
                        (exceeds natural pace by ~{durationFit.overflowSeconds}s). To keep natural speech without cutting off words, shorten the script with AI or switch to Auto duration ({durationFit.recommendedDuration}s).
                      </div>
                    </div>
                    <div className="flex flex-wrap gap-1.5 pl-6">
                      <Button
                        type="button"
                        size="sm"
                        variant="default"
                        className="h-6 text-[11px] px-2 gap-1"
                        onClick={handleShortenVoiceScript}
                        disabled={isShorteningScript}
                      >
                        {isShorteningScript ? (
                          <Loader2 className="h-3 w-3 animate-spin" />
                        ) : (
                          <Sparkles className="h-3 w-3" />
                        )}
                        Shorten Script with AI ({durationMode}s)
                      </Button>
                      <Button
                        type="button"
                        size="sm"
                        variant="outline"
                        className="h-6 text-[11px] px-2"
                        onClick={() => setDurationMode("auto")}
                      >
                        Switch to Auto ({durationFit.recommendedDuration}s)
                      </Button>
                    </div>
                  </div>
                )}

                {/* Voice Audio Ready Indicator */}
                {voiceAudioBase64 && (
                  <div className="flex items-center justify-between gap-2 rounded-md bg-emerald-500/10 border border-emerald-500/25 px-2.5 py-1.5 text-xs text-emerald-800 dark:text-emerald-300">
                    <div className="flex items-center gap-1.5">
                      <Volume2 className="h-3.5 w-3.5 text-emerald-600 dark:text-emerald-400" />
                      <span className="font-medium text-[11px]">
                        Voice audio ready ({SUPPORTED_LANGUAGES.find((l) => l.id === voiceoverLanguage)?.nativeName}) — will be embedded into final video
                      </span>
                    </div>
                    <div className="flex items-center gap-1">
                      <Button
                        type="button"
                        variant="ghost"
                        size="sm"
                        className="h-6 px-2 text-[10px]"
                        onClick={() => {
                          try {
                            if (voicePreviewAudioRef.current) voicePreviewAudioRef.current.pause();
                            const audio = new Audio(toAudioDataUri(voiceAudioBase64));
                            voicePreviewAudioRef.current = audio;
                            audio.play();
                          } catch (e) {
                            console.error(e);
                          }
                        }}
                      >
                        Play
                      </Button>
                      <Button
                        type="button"
                        variant="outline"
                        size="sm"
                        className="h-6 px-2 text-[10px]"
                        onClick={handleDownloadVoice}
                      >
                        Save .mp3
                      </Button>
                    </div>
                  </div>
                )}
              </div>
            </CardContent>
          </Card>

          {/* 2. Motion Prompt & Quick Prompts */}
          <Card className="border shadow-sm">
            <CardHeader className="pb-3">
              <CardTitle className="text-sm font-semibold flex items-center gap-1.5">
                <Sparkles className="h-4 w-4 text-purple-600" />
                2. Video Motion Prompt
              </CardTitle>
              <CardDescription className="text-xs">
                Describe how the camera should move, dynamic lighting, or effects you want to see.
              </CardDescription>
            </CardHeader>
            <CardContent className="space-y-2.5">
              <Textarea
                value={videoPrompt}
                onChange={(e) => setVideoPrompt(e.target.value)}
                rows={3}
                placeholder="e.g. Cinematic 360 degree commercial product showcase with dynamic studio lighting and camera tracking..."
                className="text-xs resize-none"
              />
              <div className="space-y-1">
                <Label className="text-[11px] text-muted-foreground">Quick Motion Ideas:</Label>
                <div className="flex flex-wrap gap-1">
                  {QUICK_PROMPTS.map((q, idx) => (
                    <button
                      key={idx}
                      type="button"
                      onClick={() => setVideoPrompt(q)}
                      className="text-[10px] bg-muted/60 hover:bg-muted text-foreground border rounded px-2 py-0.5 text-left transition-colors"
                    >
                      {q.slice(0, 48)}...
                    </button>
                  ))}
                </div>
              </div>
            </CardContent>
          </Card>

          {/* 3. Motion Style & Camera Movement */}
          <Card className="border shadow-sm">
            <CardHeader className="pb-3">
              <CardTitle className="text-sm font-semibold flex items-center gap-1.5">
                <Sliders className="h-4 w-4 text-indigo-600" />
                3. Camera Movement & Motion Style
              </CardTitle>
            </CardHeader>
            <CardContent className="space-y-4">
              {/* Motion Style Selector */}
              <div className="space-y-1.5">
                <div className="flex items-center justify-between">
                  <Label className="text-xs font-medium flex items-center gap-1">
                    <Layers className="h-3.5 w-3.5 text-primary" />
                    Motion Style
                  </Label>
                  <span className="text-[10px] text-muted-foreground font-mono">{motionStyle}</span>
                </div>
                <div className="grid grid-cols-2 sm:grid-cols-3 gap-1.5">
                  {MOTION_STYLES.map((style) => (
                    <button
                      key={style.id}
                      type="button"
                      onClick={() => setMotionStyle(style.id)}
                      className={`text-left p-2 rounded-md border text-xs transition-colors ${
                        motionStyle === style.id
                          ? "border-primary bg-primary/10 text-primary font-semibold shadow-xs"
                          : "border-border hover:border-primary/40 text-muted-foreground bg-card"
                      }`}
                    >
                      <div className="font-medium text-[11px]">{style.label}</div>
                      <div className="text-[9px] opacity-75 truncate">{style.desc}</div>
                    </button>
                  ))}
                </div>
              </div>

              {/* Camera Movement Selector */}
              <div className="space-y-1.5 pt-2 border-t">
                <div className="flex items-center justify-between">
                  <Label className="text-xs font-medium flex items-center gap-1">
                    <Camera className="h-3.5 w-3.5 text-primary" />
                    Camera Movement
                  </Label>
                  <span className="text-[10px] text-muted-foreground font-mono">{cameraMovement}</span>
                </div>
                <div className="grid grid-cols-2 sm:grid-cols-4 gap-1.5">
                  {CAMERA_MOVEMENTS.map((cam) => (
                    <button
                      key={cam.id}
                      type="button"
                      onClick={() => setCameraMovement(cam.id)}
                      className={`text-left p-2 rounded-md border text-xs transition-colors ${
                        cameraMovement === cam.id
                          ? "border-purple-600 bg-purple-500/10 text-purple-600 dark:text-purple-400 font-semibold shadow-xs"
                          : "border-border hover:border-purple-500/40 text-muted-foreground bg-card"
                      }`}
                    >
                      <div className="font-medium text-[11px]">{cam.label}</div>
                      <div className="text-[9px] opacity-75 truncate">{cam.desc}</div>
                    </button>
                  ))}
                </div>
              </div>

              {/* Duration, Resolution and Background Music controls */}
              <div className="space-y-3 pt-2 border-t">
                <div className="space-y-1.5">
                  <div className="flex items-center justify-between">
                    <Label className="text-[11px] text-muted-foreground flex items-center gap-1">
                      <Clock className="h-3 w-3 text-primary" />
                      Video Duration
                    </Label>
                    <span className="text-[10px] text-primary font-medium">
                      {durationMode === "auto"
                        ? scriptTiming.isEmpty
                          ? "Auto (Default • selects from script)"
                          : `Auto → ${duration}s (matches ~${effectiveSpeechSeconds.toFixed(1)}s script)`
                        : `Fixed: ${durationMode}s`}
                    </span>
                  </div>
                  <div className="grid grid-cols-5 gap-1">
                    <button
                      type="button"
                      onClick={() => setDurationMode("auto")}
                      className={`py-1.5 px-1 text-[11px] rounded border text-center font-medium transition-colors ${
                        durationMode === "auto"
                          ? "bg-primary text-primary-foreground border-primary font-semibold shadow-xs"
                          : "border-border text-muted-foreground bg-card hover:border-primary/40"
                      }`}
                    >
                      Auto{durationMode === "auto" ? ` (${duration}s)` : ""}
                    </button>
                    {FIXED_DURATION_OPTIONS.map((d) => (
                      <button
                        key={d}
                        type="button"
                        onClick={() => setDurationMode(d)}
                        className={`py-1.5 text-xs rounded border text-center font-medium transition-colors ${
                          durationMode === d
                            ? "bg-primary text-primary-foreground border-primary font-semibold shadow-xs"
                            : "border-border text-muted-foreground bg-card hover:border-primary/40"
                        }`}
                      >
                        {d}s
                      </button>
                    ))}
                  </div>
                </div>

                <div className="grid grid-cols-2 gap-3">
                  <div className="space-y-1">
                    <Label className="text-[11px] text-muted-foreground">Resolution</Label>
                    <Select value={resolution} onValueChange={(v: "720p" | "1080p") => setResolution(v)}>
                      <SelectTrigger className="h-7 text-xs bg-background">
                        <SelectValue />
                      </SelectTrigger>
                      <SelectContent>
                        <SelectItem value="720p">720p HD (Fast)</SelectItem>
                        <SelectItem value="1080p">1080p Full HD</SelectItem>
                      </SelectContent>
                    </Select>
                  </div>

                  <div className="space-y-1">
                    <Label className="text-[11px] text-muted-foreground">Background Music</Label>
                    <Select
                      value={backgroundMusic}
                      onValueChange={(v: BackgroundMusicStyle) => setBackgroundMusic(v)}
                    >
                      <SelectTrigger className="h-7 text-xs bg-background">
                        <SelectValue />
                      </SelectTrigger>
                      <SelectContent>
                        <SelectItem value="soft_corporate">Soft Ambient (Auto-Ducked)</SelectItem>
                        <SelectItem value="upbeat_promo">Upbeat Promo (Auto-Ducked)</SelectItem>
                        <SelectItem value="none">Voice Only (No Music)</SelectItem>
                      </SelectContent>
                    </Select>
                  </div>
                </div>
              </div>
              <AspectRatioSelector value={aspectRatio} onChange={setAspectRatio} />

              {/* Framing & Composition Mode */}
              <div className="space-y-1.5 pt-2 border-t">
                <div className="flex items-center justify-between">
                  <Label className="text-xs font-medium flex items-center gap-1">
                    <Crop className="h-3.5 w-3.5 text-primary" />
                    Framing & Fitting Mode
                  </Label>
                  <span className="text-[10px] text-muted-foreground font-mono">
                    {framingMode === "contain_blur"
                      ? "Smart Contain"
                      : framingMode === "smart_crop"
                      ? "Smart Auto Crop"
                      : "Clean Letterbox"}
                  </span>
                </div>
                <div className="grid grid-cols-1 sm:grid-cols-3 gap-1.5">
                  {FRAMING_MODE_OPTIONS.map((opt) => (
                    <button
                      key={opt.id}
                      type="button"
                      onClick={() => setFramingMode(opt.id)}
                      className={`text-left p-2 rounded-md border text-xs transition-colors flex flex-col justify-between min-h-[74px] ${
                        framingMode === opt.id
                          ? "border-primary bg-primary/10 text-primary font-semibold shadow-xs"
                          : "border-border hover:border-primary/40 text-muted-foreground bg-card"
                      }`}
                    >
                      <div>
                        <div className="font-medium text-[11px] flex items-center justify-between">
                          <span>{opt.label}</span>
                          {opt.id === "contain_blur" && (
                            <span className="text-[9px] text-emerald-500 font-semibold">Default</span>
                          )}
                        </div>
                        <div className="text-[9px] opacity-75 line-clamp-2 mt-0.5">
                          {opt.description}
                        </div>
                      </div>
                      <Badge
                        variant="outline"
                        className={`text-[9px] w-fit mt-1 px-1 py-0 ${
                          framingMode === opt.id
                            ? "border-primary/50 text-primary bg-primary/10"
                            : "border-muted text-muted-foreground"
                        }`}
                      >
                        {opt.badge}
                      </Badge>
                    </button>
                  ))}
                </div>
              </div>

              {/* Provider Selection */}
              <div className="space-y-1 pt-2 border-t">
                <Label className="text-[11px] text-muted-foreground">AI Video Provider</Label>
                <Select value={selectedProvider} onValueChange={setSelectedProvider}>
                  <SelectTrigger className="h-8 text-xs bg-background">
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="auto">Automatic (Smart Fallback)</SelectItem>
                    <SelectItem value="high_speed_mp4">Built-in High-Speed MP4 Engine (Instant • 1080p)</SelectItem>
                    <SelectItem value="runway">Runway Gen-4 (AI Video • Cloud)</SelectItem>
                    <SelectItem value="veo">Google Veo (Requires Vertex AI Paid Quota)</SelectItem>
                    <SelectItem value="leonardo">Leonardo AI Video (Motion)</SelectItem>
                    <SelectItem value="nvidia">NVIDIA NIM Cosmos (Self-Hosted GPU Container)</SelectItem>
                    <SelectItem value="sora">OpenAI Sora</SelectItem>
                    <SelectItem value="pexels">Pexels Commercial Stock Footage</SelectItem>
                  </SelectContent>
                </Select>
              </div>

              {/* Generate Button */}
              <Button
                type="button"
                className="w-full font-semibold shadow-md gap-2"
                size="lg"
                onClick={handleGenerateVideo}
                disabled={!imagePreviewUrl || isGenerating}
              >
                {isGenerating ? (
                  <>
                    <RefreshCw className="h-4 w-4 animate-spin" />
                    Generating Video ({generationProgress}%)...
                  </>
                ) : (
                  <>
                    <Play className="h-4 w-4 fill-current" />
                    Generate Video from Image
                  </>
                )}
              </Button>
            </CardContent>
          </Card>
        </div>

        {/* =================================================================== */}
        {/* RIGHT PANEL: Generated Video Preview & Actions (5 cols on lg) */}
        {/* =================================================================== */}
        <div className="lg:col-span-5 space-y-5">
          <Card className="border shadow-sm sticky top-4">
            <CardHeader className="pb-3">
              <CardTitle className="text-sm font-semibold flex items-center justify-between">
                <span className="flex items-center gap-1.5">
                  <Film className="h-4 w-4 text-purple-600" />
                  Generated Video Preview
                </span>
                {generatedVideoUrl && (
                  <Badge className="bg-success text-white text-[10px]">
                    <CheckCircle2 className="h-3 w-3 mr-1" />
                    Ready (MP4)
                  </Badge>
                )}
              </CardTitle>
            </CardHeader>
            <CardContent className="space-y-4">
              {/* Video Player or Empty State */}
              <div
                className={`relative rounded-xl overflow-hidden border bg-black flex items-center justify-center transition-all ${
                  aspectRatio === "9:16"
                    ? "aspect-[9/16] max-h-[500px]"
                    : aspectRatio === "16:9"
                    ? "aspect-video"
                    : "aspect-square"
                } mx-auto w-full`}
              >
                {isGenerating ? (
                  <div className="p-6 text-center space-y-3 z-10 max-w-xs">
                    <RefreshCw className="h-8 w-8 text-purple-500 animate-spin mx-auto" />
                    <div className="space-y-1">
                      <p className="text-sm font-semibold text-white">Synthesizing Video</p>
                      <p className="text-xs text-muted-foreground">{generationStatusText}</p>
                    </div>
                    <Progress value={generationProgress} className="h-2 bg-muted/20" />
                    <span className="text-xs font-mono text-purple-400">{generationProgress}%</span>
                  </div>
                ) : generatedVideoUrl ? (
                  <video
                    ref={videoPlayerRef}
                    src={generatedVideoUrl}
                    controls
                    autoPlay
                    loop
                    playsInline
                    className="h-full w-full object-contain"
                  />
                ) : compositionPreviewUrl || imagePreviewUrl ? (
                  <div className="relative h-full w-full flex items-center justify-center group overflow-hidden bg-slate-950">
                    <img
                      src={compositionPreviewUrl || imagePreviewUrl}
                      alt="Composition Preview"
                      className="h-full w-full object-contain select-none transition-all duration-200"
                    />
                    <div className="absolute top-2.5 left-2.5 pointer-events-none flex flex-col gap-1 z-10">
                      <Badge variant="secondary" className="bg-black/85 text-white backdrop-blur text-[10px] font-mono border-white/10 w-fit">
                        {IMAGE_ASPECT_RATIOS[aspectRatio].label} Canvas
                      </Badge>
                      <Badge variant="outline" className={`text-[9px] w-fit ${
                        framingMode === "contain_blur"
                          ? "bg-emerald-950/80 text-emerald-300 border-emerald-500/40"
                          : framingMode === "smart_crop"
                          ? "bg-purple-950/80 text-purple-300 border-purple-500/40"
                          : "bg-slate-900/80 text-slate-300 border-slate-500/40"
                      }`}>
                        {framingMode === "contain_blur" ? "Smart Contain (Zero Crop)" : framingMode === "smart_crop" ? "Smart Auto Crop" : "Clean Letterbox"}
                      </Badge>
                      {compositionFallbackNotice && (
                        <Badge variant="outline" className="bg-amber-950/90 text-amber-300 border-amber-500/50 text-[9px] w-fit">
                          Auto-Fallback Applied
                        </Badge>
                      )}
                    </div>
                    {isComposingPreview && (
                      <div className="absolute top-2.5 right-2.5 z-10">
                        <Badge variant="secondary" className="bg-black/80 text-white text-[9px] flex items-center gap-1 font-mono">
                          <RefreshCw className="h-2.5 w-2.5 animate-spin" />
                          Rendering Frame...
                        </Badge>
                      </div>
                    )}
                    <div className="absolute inset-0 bg-black/40 opacity-0 group-hover:opacity-100 transition-opacity flex flex-col items-center justify-center text-center p-4 z-20">
                      <Button
                        type="button"
                        size="sm"
                        onClick={handleGenerateVideo}
                        disabled={isGenerating}
                        className="bg-primary hover:bg-primary/90 text-primary-foreground shadow-lg gap-1.5 text-xs font-semibold"
                      >
                        <Play className="h-4 w-4 fill-current" />
                        Generate Video from Frame
                      </Button>
                      <p className="text-[11px] text-white font-medium drop-shadow mt-1.5">
                        Preview framing exactly matches final exported MP4
                      </p>
                    </div>
                  </div>
                ) : (
                  <div className="p-8 text-center space-y-2 text-muted-foreground">
                    <ImageIcon className="h-10 w-10 mx-auto opacity-30" />
                    <p className="text-xs">No image uploaded yet</p>
                    <p className="text-[11px] opacity-75">Upload an image on the left to start generating</p>
                  </div>
                )}
              </div>

              {/* Smart Auto Crop Fallback Notice */}
              {compositionFallbackNotice && !generatedVideoUrl && (
                <div className="p-2.5 rounded-lg border border-amber-500/30 bg-amber-500/10 text-amber-200 text-xs flex items-start gap-2">
                  <AlertCircle className="h-4 w-4 text-amber-400 shrink-0 mt-0.5" />
                  <p className="text-[11px] leading-relaxed">
                    {compositionFallbackNotice}
                  </p>
                </div>
              )}

              {/* Actions Toolbar */}
              {generatedVideoUrl && (
                <div className="space-y-2 pt-1">
                  <div className="grid grid-cols-2 gap-2">
                    <Button
                      type="button"
                      variant="default"
                      size="sm"
                      onClick={handleDownloadMp4}
                      className="text-xs gap-1.5 font-semibold"
                    >
                      <Download className="h-3.5 w-3.5" />
                      Download MP4
                    </Button>
                    <Button
                      type="button"
                      variant="secondary"
                      size="sm"
                      onClick={() => setIsSocialPostOpen(true)}
                      className="text-xs gap-1.5"
                    >
                      <Share2 className="h-3.5 w-3.5" />
                      Share to Social
                    </Button>
                  </div>

                  <div className="flex items-center justify-between gap-2 pt-1 border-t text-xs">
                    <Button
                      type="button"
                      variant="ghost"
                      size="sm"
                      onClick={handleGenerateVideo}
                      disabled={isGenerating}
                      className="text-xs h-7 px-2 text-muted-foreground hover:text-foreground"
                    >
                      <RotateCw className="h-3 w-3 mr-1" />
                      Regenerate
                    </Button>
                    <Button
                      type="button"
                      variant="ghost"
                      size="sm"
                      onClick={() => {
                        setGeneratedVideoUrl(null);
                        setGeneratedVideoBlob(null);
                        handleRemoveImage();
                      }}
                      className="text-xs h-7 px-2 text-muted-foreground hover:text-foreground"
                    >
                      Generate Another
                    </Button>
                  </div>
                </div>
              )}
            </CardContent>
          </Card>
        </div>
      </div>

      {/* History Drawer / Modal */}
      {isHistoryOpen && (
        <Card className="border shadow-sm mt-4">
          <CardHeader className="pb-3 flex flex-row items-center justify-between">
            <div>
              <CardTitle className="text-sm font-semibold flex items-center gap-1.5">
                <History className="h-4 w-4 text-primary" />
                Recent Image-to-Video Generations ({historyList.length})
              </CardTitle>
              <CardDescription className="text-xs">
                Previously generated videos saved to your marketing library.
              </CardDescription>
            </div>
            <Button
              type="button"
              variant="outline"
              size="sm"
              onClick={() => setIsHistoryOpen(false)}
              className="text-xs h-7"
            >
              Close
            </Button>
          </CardHeader>
          <CardContent>
            {historyList.length === 0 ? (
              <p className="text-xs text-muted-foreground py-4 text-center">No video generations yet.</p>
            ) : (
              <div className="grid grid-cols-1 sm:grid-cols-2 md:grid-cols-3 gap-3">
                {historyList.slice(0, 6).map((item, idx) => (
                  <div key={item.id || idx} className="rounded-lg border p-2.5 bg-muted/20 space-y-2">
                    <div className="flex items-center gap-2">
                      <img
                        src={item.original_image_url}
                        alt="Original"
                        className="h-12 w-12 rounded object-contain bg-background border"
                      />
                      <div className="flex-1 min-w-0 text-xs">
                        <p className="font-semibold truncate text-[11px]">{item.video_prompt || "Video"}</p>
                        <p className="text-[10px] text-muted-foreground">
                          {item.motion_style || "Cinematic"} • {item.camera_movement || "Zoom"} • {item.duration}s
                        </p>
                      </div>
                    </div>
                    {item.generated_video_url && (
                      <div className="flex items-center gap-1.5">
                        <Button
                          type="button"
                          size="sm"
                          variant="secondary"
                          className="h-6 text-[10px] flex-1"
                          onClick={() => {
                            setGeneratedVideoUrl(item.generated_video_url);
                            setImagePreviewUrl(item.original_image_url);
                            setIsHistoryOpen(false);
                            window.scrollTo({ top: 0, behavior: "smooth" });
                          }}
                        >
                          <Eye className="h-3 w-3 mr-1" />
                          View
                        </Button>
                        <a
                          href={item.generated_video_url}
                          download={`history_video_${item.id || idx}.mp4`}
                          className="inline-flex items-center justify-center h-6 px-2 text-[10px] rounded border bg-background hover:bg-muted"
                        >
                          <Download className="h-3 w-3" />
                        </a>
                      </div>
                    )}
                  </div>
                ))}
              </div>
            )}
          </CardContent>
        </Card>
      )}

      {/* Direct Social Post Dialog Integration */}
      <DirectSocialPostDialog
        open={isSocialPostOpen}
        onOpenChange={setIsSocialPostOpen}
        initialContent={voiceoverScript.trim() || customInstructions.trim() || videoPrompt}
        initialImageUrl={imagePreviewUrl || undefined}
        initialVideoUrl={generatedVideoUrl || undefined}
        initialMediaType="video"
        templateName="Image to Video Promotion"
      />
    </div>
  );
}
