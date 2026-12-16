import { Type } from 'lucide-react';
import type { CaptionBgMode, CaptionStyleConfig } from '@shared/types';

export const DEFAULT_CAPTION_STYLE: CaptionStyleConfig = {
  textColor: '#FFFFFF',
  backgroundColor: '#1A1B1A',
  backgroundMode: 'dark-translucent',
  backgroundOpacity: 0.8,
};

const TEXT_COLOR_PRESETS: Array<{ label: string; hex: string }> = [
  { label: 'White', hex: '#FFFFFF' },
  { label: 'Yellow', hex: '#FACC15' },
  { label: 'Dark Slate', hex: '#0F172A' },
];

const BG_MODE_PRESETS: Array<{
  mode: CaptionBgMode;
  label: string;
  hex: string;
  opacity: number;
}> = [
  { mode: 'dark-translucent', label: 'Dark Translucent', hex: '#1A1B1A', opacity: 0.8 },
  { mode: 'solid-black', label: 'Solid Black', hex: '#000000', opacity: 1.0 },
  { mode: 'soft-pill', label: 'Soft Pill', hex: '#F2EFE3', opacity: 0.94 },
  { mode: 'transparent', label: 'Transparent', hex: '#000000', opacity: 0 },
];

export function hexToRgba(hex: string, opacity: number): string {
  const normalized = hex.replace('#', '');
  if (normalized.length !== 6) return `rgba(26, 27, 26, ${opacity})`;
  const r = parseInt(normalized.slice(0, 2), 16);
  const g = parseInt(normalized.slice(2, 4), 16);
  const b = parseInt(normalized.slice(4, 6), 16);
  return `rgba(${r}, ${g}, ${b}, ${opacity})`;
}

interface CaptionStyleControlsProps {
  value: CaptionStyleConfig;
  onChange: (next: CaptionStyleConfig) => void;
  disabled?: boolean;
  sampleText?: string;
  compact?: boolean;
}

export function CaptionStyleControls({
  value,
  onChange,
  disabled = false,
  sampleText = 'Meet your product live on stage.',
  compact = false,
}: CaptionStyleControlsProps) {
  const isTransparent = value.backgroundMode === 'transparent' || value.backgroundOpacity <= 0.02;

  return (
    <div
      className={`rounded-2xl border border-[#DDD7C5] bg-[#FAF8F2] p-3.5 space-y-3 ${
        disabled ? 'opacity-50 pointer-events-none' : ''
      }`}
    >
      <div className="flex items-center justify-between gap-2">
        <span className="inline-flex items-center gap-1.5 text-[11px] font-semibold uppercase tracking-wider text-[#4C504E]">
          <Type className="h-3.5 w-3.5 text-[#5EA63B]" aria-hidden="true" />
          Caption Style
        </span>
        <span className="font-mono text-[10px] text-[#4C504E]">
          {value.textColor} · {value.backgroundMode}
        </span>
      </div>

      {/* Text Color Presets + Custom Picker */}
      <div>
        <p className="text-[11px] font-medium text-[#4C504E] mb-1.5">Text Color</p>
        <div className="flex flex-wrap items-center gap-1.5">
          {TEXT_COLOR_PRESETS.map((preset) => {
            const active = value.textColor.toUpperCase() === preset.hex;
            return (
              <button
                key={preset.hex}
                type="button"
                onClick={() => onChange({ ...value, textColor: preset.hex })}
                className={`inline-flex items-center gap-1.5 rounded-full px-2.5 py-1 text-[11px] font-semibold transition-colors cursor-pointer ${
                  active
                    ? 'bg-[#2F3130] text-white'
                    : 'bg-white border border-[#DDD7C5] text-[#2F3130] hover:bg-[#F2EFE3]'
                }`}
              >
                <span
                  aria-hidden="true"
                  className="h-3 w-3 rounded-full border border-[#2F3130]/25"
                  style={{ backgroundColor: preset.hex }}
                />
                <span>{preset.label}</span>
              </button>
            );
          })}

          <label className="inline-flex items-center gap-1.5 rounded-full bg-white border border-[#DDD7C5] px-2 py-0.5 text-[11px] font-medium text-[#2F3130] cursor-pointer">
            <span>Custom</span>
            <input
              type="color"
              aria-label="Custom caption text color"
              value={value.textColor}
              onChange={(e) => onChange({ ...value, textColor: e.target.value.toUpperCase() })}
              className="h-4 w-5 cursor-pointer border-0 bg-transparent p-0"
            />
          </label>
        </div>
      </div>

      {/* Background Color / Mode Presets + Custom Picker */}
      <div>
        <p className="text-[11px] font-medium text-[#4C504E] mb-1.5">Background</p>
        <div className="flex flex-wrap items-center gap-1.5">
          {BG_MODE_PRESETS.map((preset) => {
            const active = value.backgroundMode === preset.mode;
            return (
              <button
                key={preset.mode}
                type="button"
                onClick={() =>
                  onChange({
                    ...value,
                    backgroundMode: preset.mode,
                    backgroundColor: preset.hex,
                    backgroundOpacity: preset.opacity,
                  })
                }
                className={`rounded-full px-2.5 py-1 text-[11px] font-semibold transition-colors cursor-pointer ${
                  active
                    ? 'bg-[#2F3130] text-white'
                    : 'bg-white border border-[#DDD7C5] text-[#2F3130] hover:bg-[#F2EFE3]'
                }`}
              >
                {preset.label}
              </button>
            );
          })}

          <label className="inline-flex items-center gap-1.5 rounded-full bg-white border border-[#DDD7C5] px-2 py-0.5 text-[11px] font-medium text-[#2F3130] cursor-pointer">
            <span>Custom</span>
            <input
              type="color"
              aria-label="Custom caption background color"
              value={value.backgroundColor}
              onChange={(e) =>
                onChange({
                  ...value,
                  backgroundMode: 'custom',
                  backgroundColor: e.target.value.toUpperCase(),
                  backgroundOpacity: 0.88,
                })
              }
              className="h-4 w-5 cursor-pointer border-0 bg-transparent p-0"
            />
          </label>
        </div>
      </div>

      {/* Live Caption Preview Box */}
      {!compact && (
        <div
          data-testid="live-caption-preview"
          className="relative overflow-hidden rounded-xl border border-[#DDD7C5] px-3 py-4 flex items-center justify-center text-center"
          style={{
            background:
              'linear-gradient(135deg, #2D3230 0%, #4E5652 50%, #262A28 100%)',
          }}
        >
          <span
            className="inline-block rounded-lg px-3 py-1.5 text-xs md:text-sm font-semibold leading-snug max-w-[95%]"
            style={{
              color: value.textColor,
              backgroundColor: isTransparent
                ? 'transparent'
                : hexToRgba(value.backgroundColor, value.backgroundOpacity),
              textShadow: isTransparent ? '0 1px 4px rgba(0,0,0,0.85)' : 'none',
            }}
          >
            {sampleText}
          </span>
        </div>
      )}
    </div>
  );
}
