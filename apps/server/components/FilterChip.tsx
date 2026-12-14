import type { ButtonHTMLAttributes } from "react";

/** design/components.md › FilterChip: on, off, with count; aria-pressed. */
export function FilterChip({ on, label, count, ...rest }: { on: boolean; label: string; count?: number } & Omit<ButtonHTMLAttributes<HTMLButtonElement>, "children">) {
  return (
    <button className="chip" type="button" aria-pressed={on} {...rest}>
      {count === undefined ? label : `${label} · ${count}`}
    </button>
  );
}
