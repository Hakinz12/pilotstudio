import { ACCENT_PRESETS } from "../preview/look";

export interface LookValue {
  accent: string | undefined;
  tagline: string;
  logo: string;
}

interface Props {
  value: LookValue;
  onChange(next: Partial<{ accent: string | undefined; tagline: string; logo: string }>): void;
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
