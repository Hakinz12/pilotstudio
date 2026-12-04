import type { ReactNode } from "react";

const base = { width: 18, height: 18, viewBox: "0 0 24 24", fill: "none", stroke: "currentColor", strokeWidth: 1.7, strokeLinecap: "round", strokeLinejoin: "round", "aria-hidden": true } as const;
const icon = (children: ReactNode) => () => <svg {...base}>{children}</svg>;

export const IconSplit = icon(<><rect x="3" y="4" width="18" height="16" rx="2" /><path d="M12 4v16" /></>);
export const IconGraph = icon(<><circle cx="6" cy="6" r="2.5" /><circle cx="18" cy="8" r="2.5" /><circle cx="9" cy="18" r="2.5" /><path d="M8.3 7l7.4.8M7.2 8.3l1.2 7.2M16.7 10.2l-6 6.3" /></>);
export const IconApp = icon(<><rect x="6" y="2.5" width="12" height="19" rx="2.5" /><path d="M10.5 18.5h3" /></>);
export const IconCode = icon(<><path d="M8 7l-5 5 5 5M16 7l5 5-5 5M14 4l-4 16" /></>);
export const IconChat = icon(<><path d="M4 5h16v11H9l-5 4z" /></>);
export const IconSun = icon(<><circle cx="12" cy="12" r="4" /><path d="M12 2v2M12 20v2M2 12h2M20 12h2M5 5l1.5 1.5M17.5 17.5L19 19M5 19l1.5-1.5M17.5 6.5L19 5" /></>);
export const IconMoon = icon(<><path d="M20 14.5A8 8 0 019.5 4 8 8 0 1020 14.5z" /></>);
export const IconDownload = icon(<><path d="M12 4v11M7 11l5 5 5-5M5 20h14" /></>);
export const IconReset = icon(<><path d="M4 4v6h6M4.5 14a8 8 0 101.8-8.2L4 10" /></>);
export const IconMore = icon(<><circle cx="5" cy="12" r="1.2" /><circle cx="12" cy="12" r="1.2" /><circle cx="19" cy="12" r="1.2" /></>);
export const IconLink = icon(<><path d="M10 14a4 4 0 005.7 0l3-3a4 4 0 00-5.7-5.7l-1 1M14 10a4 4 0 00-5.7 0l-3 3a4 4 0 005.7 5.7l1-1" /></>);
export const IconFolder = icon(<><path d="M3 7a2 2 0 012-2h4l2 2h8a2 2 0 012 2v8a2 2 0 01-2 2H5a2 2 0 01-2-2z" /></>);
export const IconInfo = icon(<><circle cx="12" cy="12" r="9" /><path d="M12 11v5M12 7.5v.5" /></>);
export const IconPlay = icon(<><path d="M7 4l13 8-13 8z" /></>);

/** Small PilotStudio mark: a compass-like diamond with a node dot. */
export function Logo({ size = 22 }: { size?: number }) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" aria-hidden="true">
      <rect x="1" y="1" width="22" height="22" rx="6" fill="var(--accent)" />
      <path d="M12 5l5 7-5 7-5-7z" fill="var(--accent-ink)" opacity="0.9" />
      <circle cx="12" cy="12" r="2" fill="var(--accent)" />
    </svg>
  );
}
