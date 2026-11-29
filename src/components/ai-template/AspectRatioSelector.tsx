import { IMAGE_ASPECT_RATIOS, IMAGE_ASPECT_RATIO_OPTIONS, type ImageAspectRatio } from "@/lib/imageAspectRatio";
import { Label } from "@/components/ui/label";

interface AspectRatioSelectorProps {
  value: ImageAspectRatio;
  onChange: (value: ImageAspectRatio) => void;
}

export default function AspectRatioSelector({ value, onChange }: AspectRatioSelectorProps) {
  return (
    <div className="space-y-2">
      <div className="flex items-center justify-between">
        <Label className="text-xs font-medium">Output Video Aspect Ratio</Label>
        <span className="text-[10px] text-muted-foreground font-mono">
          {IMAGE_ASPECT_RATIOS[value].label} ({IMAGE_ASPECT_RATIOS[value].width} × {IMAGE_ASPECT_RATIOS[value].height})
        </span>
      </div>
      <div className="grid grid-cols-3 gap-1.5">
        {IMAGE_ASPECT_RATIO_OPTIONS.map((ratio) => {
          const config = IMAGE_ASPECT_RATIOS[ratio];
          return (
            <button
              key={ratio}
              type="button"
              aria-pressed={value === ratio}
              onClick={() => onChange(ratio)}
              className={`flex min-h-[76px] flex-col items-center justify-center gap-1 rounded-md border p-2 text-xs transition-colors ${
                value === ratio
                  ? "border-primary bg-primary/10 font-semibold text-primary shadow-xs"
                  : "border-border bg-card text-muted-foreground hover:border-primary/50"
              }`}
            >
              <span className="flex h-7 items-center justify-center">
                <span
                  aria-hidden="true"
                  className="rounded-[2px] border-2 border-current"
                  style={{
                    aspectRatio: ratio.replace(":", " / "),
                    width: ratio === "9:16" ? 16 : ratio === "16:9" ? 30 : 22,
                  }}
                />
              </span>
              <span className="font-medium text-[11px]">{config.label}</span>
              <span className="text-[10px] font-mono opacity-80">
                {config.width} × {config.height}
              </span>
            </button>
          );
        })}
      </div>
    </div>
  );
}
