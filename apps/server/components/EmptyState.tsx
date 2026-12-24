"use client";

import Image from "next/image";
import { useRouter } from "next/navigation";
import type { ReactNode } from "react";

/** Glass image per state, from design/README.md › Images. */
export const EMPTY_IMAGES = {
  "no-machines": "/images/glass-box.png",
  "cost-off": "/images/glass-gauge.png",
  "no-cards": "/images/glass-folder.png",
  "no-findings": "/images/glass-folder.png",
} as const;

export type EmptyImage = keyof typeof EMPTY_IMAGES;

function Glass({ src, size }: { src: string; size: number }) {
  // Decorative; served unchanged from public/images (no resize or re-encode).
  return <Image className="glass" src={src} alt="" width={size} height={size} unoptimized />;
}

/** design/components.md › EmptyState: no data, feature off, all clear. Glass image (96 px), title, one line, one action at most. */
export function EmptyState({ image, title, children, action }: { image: EmptyImage; title: string; children: ReactNode; action?: ReactNode }) {
  return (
    <div className="empty">
      <Glass src={EMPTY_IMAGES[image]} size={96} />
      <h3>{title}</h3>
      <p>{children}</p>
      {action}
    </div>
  );
}

/** design/components.md › EmptyState › panel error (ORG-UI-500): retry and a request ID that matches the server log. */
export function PanelError({ requestId }: { requestId: string }) {
  const router = useRouter();
  return (
    <div className="empty" role="alert">
      <Glass src="/images/glass-terminal.png" size={88} />
      <h3>This panel didn&apos;t load</h3>
      <p>
        The rest of the dashboard is fine. Request ID <span className="mono">{requestId}</span> matches the server log. <span className="mono">ORG-UI-500</span>
      </p>
      <button className="btn secondary sm" type="button" onClick={() => router.refresh()}>
        Try again
      </button>
    </div>
  );
}
