# Components

All values come from `tokens.css`; all classes are in `app.css`. Reference rendering: `screens/components.html`.
Build them as React components in `apps/server/components/` with the same names and states. Add no component that is not listed here.

| Component | Variants and states | Notes |
|---|---|---|
| Button | primary, secondary, danger, small; hover (arrow slides 4px), focus ring, disabled, loading (spinner, `aria-busy`) | 44px min height; square corners |
| Badge | crit, high, med, low (severity); ok, off (status); neutral | Geist Mono 11px uppercase |
| Field | text, password, search, date, select, textarea; help text; error (red border + message, `aria-invalid`) | Every input has a visible `<label>` |
| SegmentedControl | period 7/30/90 days | `role="group"`, buttons with `aria-pressed` |
| FilterChip | on, off, with count | `aria-pressed` |
| StatTile | light, dark; note line in muted, accent-ink or stale | One dark tile per page at most |
| ScoreRing | 0 to 100, accent stroke | `role="img"` with grade in `aria-label` |
| Bar / ColumnChart | default, accent, thick | Accent on the single item needing attention |
| Table | header, hover row, stale row (muted), low grade (accent-ink), numeric columns right-aligned with tabular numbers | Wrap in horizontal scroll on narrow screens |
| CodeBlock | prompt `$` in accent, comment in faint | Copy button where the user must copy |
| Callout | warn, ok, danger | `role="status"` for warn/ok, `role="alert"` for danger |
| StatusDot | ok, waiting (pulse), off, failed | Always paired with text, never colour alone |
| EmptyState | no data, feature off, all clear, panel error | One glass image (96 px), title, one line, one action at most. Image per state in README.md › Images |
| Toast | success, failure | Bottom right, 5 s, failure stays until dismissed |
| ConfirmDialog | destructive confirm | Focus trapped, Esc closes, danger button on the right |
| Sidebar | nav item default, hover, current (`aria-current="page"`), count badge; footer system status | Stacks above content under 760px |

## Motion
Page content rises in over 0.5s; bars grow from the left; waiting dots pulse. All animation and transitions are disabled under `prefers-reduced-motion`.

## Accessibility
WCAG AA contrast (`--faint` only for large text), visible 2px accent focus ring, 44px targets, works at 390px width, real buttons and labels, icons decorative unless labelled.
