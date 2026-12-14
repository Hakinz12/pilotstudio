import { updateNode, type Blueprint } from "@pilotstudio/blueprint";
import { useEffect } from "react";
import { LookEditor } from "./Look";

interface Props {
  blueprint: Blueprint;
  onChange(blueprint: Blueprint): void;
  onClose(): void;
}

/** Colour, logo and tagline of the finished app, reachable without finding the Application node first. */
export function LookPopover({ blueprint, onChange, onClose }: Props) {
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && onClose();
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [onClose]);
  const app = Object.values(blueprint.nodes).find((n) => n.type === "application");
  if (!app || app.type !== "application") return null;
  return (
    <>
      <div className="fixed inset-0 z-30" onClick={onClose} aria-hidden="true" />
      <div role="dialog" aria-label="Look of the app" className="card fixed right-3 top-14 z-40 w-[min(20rem,calc(100vw-1.5rem))] space-y-2 shadow-xl">
        <div className="flex items-center justify-between">
          <span className="text-sm font-semibold">Look of the app</span>
          <button className="rail-btn !h-7 !w-7" aria-label="Close look" onClick={onClose}>✕</button>
        </div>
        <LookEditor
          value={{ accent: app.props.accent, tagline: app.props.tagline ?? "", logo: app.props.logo ?? "", theme: app.props.theme, font: app.props.font, radius: app.props.radius, width: app.props.width }}
          onChange={(next) => {
            const clean = Object.fromEntries(Object.entries(next).map(([k, v]) => [k, v === "" ? undefined : v]));
            try {
              onChange(updateNode(blueprint, app.id, { props: clean }));
            } catch {
              /* an invalid value is ignored; the field keeps its old value */
            }
          }}
        />
      </div>
    </>
  );
}
