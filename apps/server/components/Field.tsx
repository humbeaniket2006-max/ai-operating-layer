import type { InputHTMLAttributes, ReactNode, SelectHTMLAttributes, TextareaHTMLAttributes } from "react";

type Base = { id: string; label: string; help?: ReactNode; error?: ReactNode; mono?: boolean };
export type FieldProps =
  | (Base & { type: "text" | "password" | "search" | "date" } & Omit<InputHTMLAttributes<HTMLInputElement>, "type" | "id">)
  | (Base & { type: "textarea" } & Omit<TextareaHTMLAttributes<HTMLTextAreaElement>, "id">)
  | (Base & { type: "select"; children: ReactNode } & Omit<SelectHTMLAttributes<HTMLSelectElement>, "id">);

/** design/components.md › Field: text, password, search, date, select, textarea; help text; error (aria-invalid). Always a visible label. */
export function Field(props: FieldProps) {
  const { id, label, help, error, mono, className: _c, ...rest } = props;
  const note = error ?? help;
  const noteId = note ? `${id}-help` : undefined;
  const aria = { "aria-invalid": error ? true : undefined, "aria-describedby": noteId };
  return (
    <div className={error ? "field error" : "field"}>
      <label htmlFor={id}>{label}</label>
      {rest.type === "select" ? (
        <select id={id} className="select" {...aria} {...(({ type: _t, ...s }) => s)(rest)} />
      ) : rest.type === "textarea" ? (
        <textarea id={id} className="input area" {...aria} {...(({ type: _t, ...s }) => s)(rest)} />
      ) : (
        <input id={id} className={mono ? "input mono" : "input"} {...aria} {...rest} />
      )}
      {note && (
        <span id={noteId} className="help">
          {note}
        </span>
      )}
    </div>
  );
}
