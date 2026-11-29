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
        <Label>Aspect Ratio</Label>
        <span className="text-[10px] text-muted-foreground">
          {IMAGE_ASPECT_RATIOS[value].width} × {IMAGE_ASPECT_RATIOS[value].height}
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
              className={`flex min-h-[72px] flex-col items-center justify-center gap-1 rounded-md border p-2 text-xs transition-colors ${
                value === ratio
                  ? "border-primary bg-primary/10 font-semibold text-primary"
                  : "border-border bg-card text-muted-foreground hover:border-primary/50"
              }`}
            >
              <span className="flex h-8 items-center justify-center">
                <span
                  aria-hidden="true"
                  className="rounded-[2px] border-2 border-current"
                  style={{
                    aspectRatio: ratio.replace(":", " / "),
                    width: ratio === "9:16" ? 18 : ratio === "16:9" ? 32 : 24,
                  }}
                />
              </span>
              <span>{config.label}</span>
              <span className="text-[10px] font-normal opacity-75">
                {config.width} × {config.height}
              </span>
            </button>
          );
        })}
      </div>
    </div>
  );
}
