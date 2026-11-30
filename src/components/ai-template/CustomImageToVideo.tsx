import { useState, useRef, useEffect } from "react";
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
  const [duration, setDuration] = useState<number>(5);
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

      // 2. If a cloud provider is selected or auto mode with cloud keys
      const hasCloudProvider =
        selectedProvider === "runway" ||
        selectedProvider === "veo" ||
        selectedProvider === "leonardo" ||
        selectedProvider === "sora" ||
        selectedProvider === "nvidia" ||
        selectedProvider === "pexels";

      if (hasCloudProvider || selectedProvider === "auto") {
        setGenerationStatusText(`Calling ${selectedProvider.toUpperCase()} image-to-video service...`);
        try {
          const { data: cloudRes, error: edgeErr } = await supabase.functions.invoke("image-to-video", {
            body: {
              prompt: videoPrompt,
              image: storedImageUrl,
              provider: selectedProvider,
              aspectRatio,
              durationSeconds: duration,
              motionStyle,
              cameraMovement,
            },
          });

          if (!edgeErr && cloudRes?.success && cloudRes?.videoUrl) {
            finalVideoUrl = cloudRes.videoUrl;
            usedProvider = cloudRes.provider || selectedProvider;
            usedModel = cloudRes.model || "Cloud AI Video";
            setGenerationProgress(100);
          } else if (cloudRes?.error) {
            const errorMsg = String(cloudRes.error);
            const isRestrictedOrSelfHosted =
              errorMsg.includes("allowlist") ||
              errorMsg.includes("self-hosted") ||
              errorMsg.includes("not hosted") ||
              errorMsg.includes("not found for API version") ||
              errorMsg.includes("not supported for predictLongRunning") ||
              errorMsg.includes("404");

            if (isRestrictedOrSelfHosted || selectedProvider === "auto") {
              toast.warning(
                `${selectedProvider === "veo" ? "Google Veo requires Vertex AI allowlist access" : selectedProvider === "nvidia" ? "NVIDIA Cosmos requires a self-hosted GPU container" : "Cloud video service unavailable"}. Rendering with Built-in High-Speed MP4 Engine...`,
                { duration: 6000 }
              );
              // Fall through to Client-side Motion & Camera Engine
            } else {
              throw new Error(cloudRes.error);
            }
          }
        } catch (cloudErr: unknown) {
          const errMsg = cloudErr instanceof Error ? cloudErr.message : String(cloudErr);
          const isRestrictedOrSelfHosted =
            errMsg.includes("allowlist") ||
            errMsg.includes("self-hosted") ||
            errMsg.includes("not hosted") ||
            errMsg.includes("not found for API version") ||
            errMsg.includes("not supported for predictLongRunning") ||
            errMsg.includes("404");

          if (isRestrictedOrSelfHosted || selectedProvider === "auto") {
            toast.warning(
              `${selectedProvider === "veo" ? "Google Veo requires Vertex AI allowlist access" : selectedProvider === "nvidia" ? "NVIDIA Cosmos requires a self-hosted GPU container" : "Cloud video service unavailable"}. Rendering with Built-in High-Speed MP4 Engine...`,
              { duration: 6000 }
            );
          } else {
            throw cloudErr;
          }
        }
      }

      // 3. Client-side Motion & Camera Engine (high reliability fallback or when selected)
      if (!finalVideoUrl) {
        setGenerationStatusText("Generating motion frames with high-speed engine...");
        const result = await generateVideoFromImage({
          imageUrl: imagePreviewUrl,
          prompt: videoPrompt,
          durationSeconds: duration,
          aspectRatio,
          resolution,
          motionStyle,
          cameraMovement,
          framingMode,
          onProgress: (pct, text) => {
            setGenerationProgress(pct);
            setGenerationStatusText(text);
          },
        });

        finalBlob = result.videoBlob;
        finalVideoUrl = result.videoUrl;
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
        duration,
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

              {/* Duration and resolution controls */}
              <div className="grid grid-cols-2 gap-3 pt-2 border-t">
                <div className="space-y-1">
                  <Label className="text-[11px] text-muted-foreground">Duration</Label>
                  <div className="grid grid-cols-3 gap-1">
                    {[5, 10, 15].map((d) => (
                      <button
                        key={d}
                        type="button"
                        onClick={() => setDuration(d)}
                        className={`py-1 text-xs rounded border text-center font-medium ${
                          duration === d
                            ? "bg-primary text-primary-foreground border-primary"
                            : "border-border text-muted-foreground bg-card"
                        }`}
                      >
                        {d}s
                      </button>
                    ))}
                  </div>
                </div>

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
                    <SelectItem value="runway">Runway Gen-3 (AI Video • Cloud)</SelectItem>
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
        initialContent={videoPrompt}
        initialImageUrl={imagePreviewUrl || undefined}
        initialVideoUrl={generatedVideoUrl || undefined}
        initialMediaType="video"
        templateName="Image to Video Promotion"
      />
    </div>
  );
}
