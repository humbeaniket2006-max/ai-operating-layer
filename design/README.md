# Orgroot design kit (app)

Source of truth for the self-hosted Orgroot Server UI: the dashboard and workspace. The marketing site is a separate repo and is not covered here.

## Contents

| Path | What it is |
|---|---|
| `tokens.css` | Colours, type, spacing, shape, motion. Import first. |
| `app.css` | Every class the screens use. Port to CSS modules or global CSS in apps/server. |
| `components.md` | Component list with variants, states and accessibility rules |
| `errors.md` | Error rules, placements, full error catalog and limits |
| `brand/` | Glyph (dark and light), wordmark, favicon (SVG) |
| `images/` | Brand images: glass icons, glass knots, scene photos (see Images below) |
| `screens/` | Static HTML for every screen. Open `screens/index.html` in a browser. |

## Screens

| File | Route in apps/server |
|---|---|
| `login.html` | `/login` |
| `connect.html` | `/oauth/authorize` |
| `config-error.html` | shown instead of the app when required `.env` checks fail at startup |
| `overview.html` | `/` (Overview) |
| `machines.html` | `/machines` |
| `machine.html` | `/machines/[id]` |
| `servers.html` | `/servers` (planned) |
| `findings.html` | `/findings` |
| `cost.html` | `/cost` |
| `brain.html` | `/brain` |
| `brain-card.html` | `/brain/[id]`, and `/brain/new` for a new card |
| `people.html` | `/people` |
| `settings.html` | `/settings` (teams and workspace mapping) |
| `errors.html` | reference only: every error placement and the catalog |
| `components.html` | reference only: every component and state |

All numbers in the screens are sample data for layout. The real app shows only real data and uses empty states when there is none.

## Rules
- Keys and configuration come only from `.env`. No screen collects, edits or displays a key.
- Team-level cost only. No per-person usage, no prompt text.
- Square corners, 1px lines, one accent colour used only for what needs attention.

## Images

| File | Size | Used for |
|---|---|---|
| `glass-box.png` | 200 px | Empty state: no machines yet, no servers |
| `glass-gauge.png` | 200 px | Empty state: AI cost is off |
| `glass-folder.png` | 200 px | Empty state: no open findings, no cards |
| `glass-terminal.png` | 200 px | Panel error (ORG-UI-500) |
| `glass-padlock.png` | 200 px | Configuration error page |
| `glass-key.png` | 200 px | Spare, same set |
| `glass-knot-b.jpg` | 800 px | Settings page heading |
| `glass-knot-a.jpg` | 800 px | Spare, same set |
| `scene-wall.jpg` | 1400 px | Login page right panel |
| `scene-tablet.jpg` | 2000 px | README banner |
| `still-life.jpg` | 1000 px | Docs and social only |

Rules: glass images sit on light backgrounds with `mix-blend-mode: multiply` and a radial mask so their off-white background disappears (see the screens). Show glass icons at 96 px or smaller: the 200 px files are not sharp beyond that. Images are decorative (`alt=""`) unless they carry meaning. Never put an image inside a data panel or table.
