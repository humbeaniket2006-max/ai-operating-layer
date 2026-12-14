import { renderToStaticMarkup as html } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";

vi.mock("next/navigation", () => ({ useRouter: () => ({ refresh: () => {} }), usePathname: () => "/" }));
const { Button } = await import("../components/Button");
const { Badge } = await import("../components/Badge");
const { Field } = await import("../components/Field");
const { SegmentedControl } = await import("../components/SegmentedControl");
const { FilterChip } = await import("../components/FilterChip");
const { StatTile } = await import("../components/StatTile");
const { ScoreRing } = await import("../components/ScoreRing");
const { Bar, ColumnChart } = await import("../components/Bar");
const { Table } = await import("../components/Table");
const { CodeBlock } = await import("../components/CodeBlock");
const { Callout } = await import("../components/Callout");
const { StatusDot } = await import("../components/StatusDot");
const { EmptyState, PanelError, EMPTY_IMAGES } = await import("../components/EmptyState");
const { Toast } = await import("../components/Toast");
const { ConfirmDialog } = await import("../components/ConfirmDialog");

describe("Button", () => {
  it("renders primary, secondary, danger and small with an arrow that is decorative", () => {
    expect(html(<Button arrow>Go</Button>)).toBe('<button class="btn" type="button">Go<span class="ar" aria-hidden="true">→</span></button>');
    expect(html(<Button variant="secondary">S</Button>)).toContain('class="btn secondary"');
    expect(html(<Button variant="danger" small>Revoke</Button>)).toContain('class="btn danger sm"');
  });
  it("disabled and loading (spinner class, aria-busy, not clickable)", () => {
    expect(html(<Button disabled>D</Button>)).toContain("disabled");
    expect(html(<Button loading>Saving</Button>)).toBe('<button class="btn loading" type="button" disabled="" aria-busy="true">Saving</button>');
  });
  it("renders a link when given href", () => {
    expect(html(<Button href="/machines" small>Connect a machine</Button>)).toBe('<a class="btn sm" href="/machines">Connect a machine</a>');
  });
});

describe("Badge", () => {
  it.each(["crit", "high", "med", "low", "ok", "off", "neutral"] as const)("%s", (k) => {
    expect(html(<Badge kind={k}>X</Badge>)).toBe(`<span class="badge ${k}">X</span>`);
  });
});

describe("Field", () => {
  it("always has a visible label tied to the control, and help text", () => {
    const out = html(<Field id="m" label="Machine name" type="text" mono help="Letters, numbers and dashes." />);
    expect(out).toContain('<label for="m">Machine name</label>');
    expect(out).toContain('id="m" class="input mono" aria-describedby="m-help" type="text"');
    expect(out).toContain('<span id="m-help" class="help">Letters, numbers and dashes.</span>');
  });
  it("error state: red border class, aria-invalid, message", () => {
    const out = html(<Field id="pw" label="Admin password" type="password" error="Wrong password. 3 attempts left." />);
    expect(out).toContain('class="field error"');
    expect(out).toContain('aria-invalid="true"');
    expect(out).toContain("Wrong password. 3 attempts left.");
  });
  it("search and select", () => {
    expect(html(<Field id="q" label="Search" type="search" placeholder="Server or machine" />)).toContain('type="search"');
    expect(html(<Field id="t" label="Team" type="select"><option>Growth</option></Field>)).toContain('<select id="t" class="select"><option>Growth</option></select>');
  });
});

describe("SegmentedControl and FilterChip", () => {
  it("period group with aria-pressed", () => {
    const out = html(<SegmentedControl label="Period" value={30} onChange={() => {}} options={[{ value: 7, label: "7 days" }, { value: 30, label: "30 days" }, { value: 90, label: "90 days" }]} />);
    expect(out).toContain('role="group" aria-label="Period"');
    expect(out.match(/aria-pressed="true"/g)).toHaveLength(1);
    expect(out).toContain('aria-pressed="true">30 days');
  });
  it("chip on, off, with count", () => {
    expect(html(<FilterChip on label="All" />)).toBe('<button class="chip" type="button" aria-pressed="true">All</button>');
    expect(html(<FilterChip on={false} label="Critical" count={3} />)).toContain('aria-pressed="false">Critical · 3<');
  });
});

describe("StatTile", () => {
  it("light, dark, and note tones", () => {
    expect(html(<StatTile label="Machines" value={8} note="1 stale" />)).toBe('<div class="stat rise"><div class="k">Machines</div><div class="v">8</div><div class="n">1 stale</div></div>');
    expect(html(<StatTile label="AI cost" value="$0" dark />)).toContain('class="stat dark rise"');
    expect(html(<StatTile label="Org grade" value={65} note="Limited by Auth" tone="accent" />)).toContain('style="color:var(--accent-ink)"');
    expect(html(<StatTile label="OpenAI" value="$1" note="Stale · 6 h old" tone="stale" />)).toContain('style="color:var(--accent-ink)"');
  });
});

describe("ScoreRing", () => {
  it("has the grade in its accessible name and an accent arc proportional to the score", () => {
    const out = html(<ScoreRing value={65} caption="headline" />);
    expect(out).toContain('role="img" aria-label="Headline grade 65 of 100"');
    expect(out).toContain('stroke-dasharray="339.3" stroke-dashoffset="118.8"');
    expect(html(<ScoreRing value={140} size={96} />)).toContain('aria-label="Grade 100 of 100"');
  });
});

describe("Bar and ColumnChart", () => {
  it("bar default, accent, thick; share clamped", () => {
    expect(html(<Bar share={0.8} />)).toBe('<div class="bar"><i style="width:80%"></i></div>');
    expect(html(<Bar share={2} accent thick />)).toBe('<div class="bar thick"><i class="accent" style="width:100%"></i></div>');
  });
  it("columns scale to the max and accent one item", () => {
    const out = html(<ColumnChart label="Daily cost" values={[1, 4, 2]} accentIndex={1} />);
    expect(out).toContain('role="img" aria-label="Daily cost"');
    expect(out).toContain('<i style="height:25%"></i><i class="accent" style="height:100%"></i><i style="height:50%"></i>');
    expect(html(<ColumnChart label="x" values={[0, 0]} />)).toContain('height:0%');
  });
});

describe("Table", () => {
  it("wraps in horizontal scroll, right-aligns numeric headers", () => {
    const out = html(
      <Table columns={[{ label: "Machine" }, { label: "Grade", num: true }]}>
        <tr className="stale"><td className="mono">m</td><td className="num grade-low">65</td></tr>
      </Table>,
    );
    expect(out).toMatch(/^<div class="tbl-wrap"><table class="tbl"><thead><tr><th>Machine<\/th><th class="num">Grade<\/th>/);
    expect(out).toContain('<tr class="stale">');
  });
});

describe("CodeBlock", () => {
  it("prompt in accent, comment in faint, optional copy button", () => {
    const lines = [{ comment: "# machine setup" }, { cmd: "orgroot doctor --upload https://x" }];
    expect(html(<CodeBlock lines={lines} />)).toBe('<div class="code"><div class="c"># machine setup</div><div><span class="p">$</span> orgroot doctor --upload https://x</div></div>');
    expect(html(<CodeBlock lines={lines} copy="x" />)).toContain('<button class="btn secondary sm" type="button">Copy</button>');
  });
});

describe("Callout", () => {
  it("warn/ok are status, danger is alert, code in mono", () => {
    expect(html(<Callout tone="warn">Shown once.</Callout>)).toBe('<div class="callout warn" role="status">Shown once.</div>');
    expect(html(<Callout tone="ok">Fine.</Callout>)).toContain('role="status"');
    const d = html(<Callout tone="danger" title="Anthropic rejected ANTHROPIC_ADMIN_KEY." code="ORG-COST-401">Replace it.</Callout>);
    expect(d).toContain('class="callout danger" role="alert"');
    expect(d).toContain('<span class="mono">ORG-COST-401</span>');
  });
});

describe("StatusDot", () => {
  it.each([["ok", "dot"], ["wait", "dot wait"], ["off", "dot off"], ["failed", "dot failed"]] as const)("%s is paired with text", (s, cls) => {
    const out = html(<StatusDot state={s}>Label</StatusDot>);
    expect(out).toContain(`<span class="${cls}" aria-hidden="true"></span>Label`);
  });
});

describe("EmptyState", () => {
  it.each([
    ["no-machines", "/images/glass-box.png"],
    ["cost-off", "/images/glass-gauge.png"],
    ["no-findings", "/images/glass-folder.png"],
  ] as const)("%s shows %s at 96px, decorative, with title, one line and at most one action", (image, src) => {
    expect(EMPTY_IMAGES[image]).toBe(src);
    const out = html(<EmptyState image={image} title="T" action={<a href="/m">Go</a>}>Line.</EmptyState>);
    expect(out).toContain(`src="${src}"`);
    expect(out).toMatch(/<img alt="" [^>]*width="96" height="96"[^>]*class="glass"/);
    expect(out).toContain("<h3>T</h3><p>Line.</p><a href=\"/m\">Go</a>");
  });
  it("panel error (ORG-UI-500): terminal image at 88px, request ID, retry", () => {
    const out = html(<PanelError requestId="req_7f3a91" />);
    expect(out).toContain('src="/images/glass-terminal.png"');
    expect(out).toMatch(/width="88" height="88"/);
    expect(out).toContain('<span class="mono">req_7f3a91</span>');
    expect(out).toContain("ORG-UI-500");
    expect(out).toContain(">Try again</button>");
  });
});

describe("Toast", () => {
  it("success is a status with a dot; failure is an alert with code and a dismiss button", () => {
    expect(html(<Toast tone="success" onClose={() => {}}>Mapping saved</Toast>)).toContain('<div class="toast" role="status"><span class="dot" aria-hidden="true"></span>Mapping saved</div>');
    const f = html(<Toast tone="failure" code="ORG-UI-500" onClose={() => {}}>Couldn&apos;t save. Nothing changed.</Toast>);
    expect(f).toContain('class="toast failure" role="alert"');
    expect(f).toContain('aria-label="Dismiss"');
  });
});

describe("ConfirmDialog", () => {
  it("is a labelled dialog with Cancel first and the danger button on the right", () => {
    const out = html(<ConfirmDialog open title="Revoke token for m?" confirmLabel="Revoke token" onConfirm={() => {}} onCancel={() => {}}>Uploads stop.</ConfirmDialog>);
    expect(out).toMatch(/^<dialog class="modal" aria-labelledby="([^"]+)"><h3 id="\1"/);
    expect(out.indexOf(">Cancel<")).toBeLessThan(out.indexOf('class="btn danger"'));
  });
});
