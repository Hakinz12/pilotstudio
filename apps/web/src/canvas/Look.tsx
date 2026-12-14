import { FONT_STACKS, ACCENT_PRESETS, PALETTES, RADIUS_VALUES, THEME_CHOICES } from "../preview/look";
import { FONTS, RADII, THEMES, WIDTHS } from "@pilotstudio/blueprint";

type Theme = (typeof THEMES)[number];
type Font = (typeof FONTS)[number];
type Radius = (typeof RADII)[number];
type Width = (typeof WIDTHS)[number];

export interface LookValue {
  accent: string | undefined;
  tagline: string;
  logo: string;
  theme?: Theme | undefined;
  font?: Font | undefined;
  radius?: Radius | undefined;
  width?: Width | undefined;
}

interface Props {
  value: LookValue;
  onChange(next: Partial<{ accent: string | undefined; tagline: string; logo: string; theme: Theme | undefined; font: Font | undefined; radius: Radius | undefined; width: Width | undefined }>): void;
}

const swatch = (theme: Theme) => (theme === "studio" ? undefined : PALETTES[theme]);
const FONT_LABELS: Record<Font, string> = { sans: "Sans", serif: "Serif", rounded: "Rounded", mono: "Mono" };
const RADIUS_LABELS: Record<Radius, string> = { sharp: "Sharp", soft: "Soft", round: "Round" };
const WIDTH_LABELS: Record<Width, string> = { narrow: "Narrow", wide: "Wide" };

function Choice<T extends string>({ label, options, value, onPick, render }: { label: string; options: readonly T[]; value: T | undefined; onPick(next: T): void; render(option: T): { text: string; style?: React.CSSProperties } }) {
  return (
    <div className="space-y-1">
      <span className="muted text-xs">{label}</span>
      <div className="seg flex-wrap" role="group" aria-label={label}>
        {options.map((o) => {
          const { text, style } = render(o);
          return <button key={o} type="button" aria-pressed={value === o} style={style} onClick={() => onPick(o)}>{text}</button>;
        })}
      </div>
    </div>
  );
}

/** Friendly controls for how the finished app looks. They write the same `accent`, `tagline` and `logo` properties the JSON shows. */
export function LookEditor({ value, onChange }: Props) {
  return (
    <fieldset className="space-y-2 rounded-lg border p-2" style={{ borderColor: "var(--line)" }}>
      <legend className="muted px-1 text-xs">Look of the finished app</legend>
      <div className="flex flex-wrap items-center gap-1.5" role="group" aria-label="Brand colour">
        {ACCENT_PRESETS.map((c) => (
          <button
            key={c}
            type="button"
            aria-label={`Use ${c}`}
            aria-pressed={value.accent?.toLowerCase() === c}
            className="h-6 w-6 rounded-full border"
            style={{ background: c, borderColor: value.accent?.toLowerCase() === c ? "var(--ink)" : "var(--line)", outline: value.accent?.toLowerCase() === c ? "2px solid var(--ink)" : undefined, outlineOffset: 1 }}
            onClick={() => onChange({ accent: c })}
          />
        ))}
        <input type="color" aria-label="Custom colour" className="h-6 w-8 cursor-pointer rounded border-0 bg-transparent p-0" value={value.accent ?? "#2dd4bf"} onChange={(e) => onChange({ accent: e.target.value })} />
        {value.accent && <button type="button" className="muted text-xs underline" onClick={() => onChange({ accent: undefined })}>Default</button>}
      </div>
      <div className="space-y-1" role="group" aria-label="Colour scheme">
        <span className="muted text-xs">Colour scheme</span>
        <div className="flex flex-wrap gap-1.5">
          {THEME_CHOICES.map((t) => {
            const p = swatch(t.id);
            const on = (value.theme ?? "studio") === t.id;
            return (
              <button
                key={t.id}
                type="button"
                aria-pressed={on}
                title={t.label}
                className="flex items-center gap-1.5 rounded-md border px-2 py-1 text-xs"
                style={{ borderColor: on ? "var(--ink)" : "var(--line)", outline: on ? "1px solid var(--ink)" : undefined }}
                onClick={() => onChange({ theme: t.id === "studio" ? undefined : t.id })}
              >
                <span className="h-3.5 w-3.5 rounded-full border" style={{ background: p ? `linear-gradient(135deg, ${p.bg} 50%, ${p.accent} 50%)` : "var(--panel-2)", borderColor: "var(--line-strong)" }} />
                {t.label}
              </button>
            );
          })}
        </div>
      </div>
      <Choice label="Font" options={FONTS} value={value.font ?? "sans"} onPick={(f) => onChange({ font: f === "sans" ? undefined : f })} render={(f) => ({ text: FONT_LABELS[f], style: { fontFamily: FONT_STACKS[f] } })} />
      <Choice label="Corners" options={RADII} value={value.radius ?? "soft"} onPick={(r) => onChange({ radius: r === "soft" ? undefined : r })} render={(r) => ({ text: RADIUS_LABELS[r], style: { borderRadius: RADIUS_VALUES[r] } })} />
      <Choice label="Page width" options={WIDTHS} value={value.width ?? "narrow"} onPick={(w) => onChange({ width: w === "narrow" ? undefined : w })} render={(w) => ({ text: WIDTH_LABELS[w] })} />
      <div className="grid grid-cols-[4.5rem_1fr] gap-2">
        <label className="space-y-1">
          <span className="muted text-xs">Logo</span>
          <input className="input text-center" maxLength={8} placeholder="🚀" value={value.logo} onChange={(e) => onChange({ logo: e.target.value })} />
        </label>
        <label className="space-y-1">
          <span className="muted text-xs">Tagline</span>
          <input className="input" maxLength={80} placeholder="Back ideas you believe in" value={value.tagline} onChange={(e) => onChange({ tagline: e.target.value })} />
        </label>
      </div>
    </fieldset>
  );
}
