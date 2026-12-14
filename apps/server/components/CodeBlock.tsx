"use client";

import { useState } from "react";

export type CodeLine = { comment: string } | { cmd: string };

/** design/components.md › CodeBlock: prompt "$" in accent, comment in faint; Copy button where the user must copy. */
export function CodeBlock({ lines, copy }: { lines: readonly CodeLine[]; copy?: string }) {
  const [copied, setCopied] = useState(false);
  const block = (
    <div className="code" style={copy ? { flex: 1, minWidth: 0 } : undefined}>
      {lines.map((l, i) =>
        "comment" in l ? (
          <div key={i} className="c">
            {l.comment}
          </div>
        ) : (
          <div key={i}>
            <span className="p">$</span> {l.cmd}
          </div>
        ),
      )}
    </div>
  );
  if (copy === undefined) return block;
  return (
    <div className="code-row">
      {block}
      <button
        className="btn secondary sm"
        type="button"
        onClick={() => void navigator.clipboard.writeText(copy).then(() => setCopied(true))}
      >
        {copied ? "Copied" : "Copy"}
      </button>
    </div>
  );
}
