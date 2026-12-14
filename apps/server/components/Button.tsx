import type { AnchorHTMLAttributes, ButtonHTMLAttributes, ReactNode } from "react";

type Common = { variant?: "primary" | "secondary" | "danger"; small?: boolean; arrow?: boolean; children: ReactNode };
export type ButtonProps =
  | (Common & { href?: undefined; loading?: boolean } & ButtonHTMLAttributes<HTMLButtonElement>)
  | (Common & { href: string } & AnchorHTMLAttributes<HTMLAnchorElement>);

/** design/components.md › Button: primary, secondary, danger, small; disabled; loading (spinner, aria-busy). */
export function Button(props: ButtonProps) {
  const { variant = "primary", small, arrow, children, className, ...rest } = props;
  const loading = !("href" in rest && rest.href !== undefined) && (props as { loading?: boolean }).loading;
  const cls = ["btn", variant !== "primary" && variant, small && "sm", loading && "loading", className].filter(Boolean).join(" ");
  const body = (
    <>
      {children}
      {arrow && (
        <span className="ar" aria-hidden="true">
          →
        </span>
      )}
    </>
  );
  if ("href" in rest && rest.href !== undefined) {
    return (
      <a className={cls} {...(rest as AnchorHTMLAttributes<HTMLAnchorElement>)}>
        {body}
      </a>
    );
  }
  const { loading: _l, type = "button", disabled, ...btn } = rest as ButtonHTMLAttributes<HTMLButtonElement> & { loading?: boolean };
  return (
    <button className={cls} type={type} disabled={disabled || loading} aria-busy={loading || undefined} {...btn}>
      {body}
    </button>
  );
}
