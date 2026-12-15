// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import { renderToStaticMarkup } from "react-dom/server";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { utc } from "../lib/cost/read";
import type { MachineRow } from "../lib/grade";

const refresh = vi.hoisted(() => vi.fn());
const data = vi.hoisted(() => ({ machines: [] as unknown[], teams: [] as unknown[], fail: false }));
vi.mock("next/navigation", () => ({ useRouter: () => ({ refresh }) }));
vi.mock("../lib/env", () => ({ env: () => ({ ORGROOT_PUBLIC_URL: "https://orgroot.example.internal/" }) }));
vi.mock("../lib/grade", async (orig) => ({
  ...(await orig<typeof import("../lib/grade")>()),
  listMachines: async () => {
    if (data.fail) throw Object.assign(new Error("VALUE-row"), { code: "57P01" });
    return data.machines;
  },
}));
vi.mock("../lib/tokens", () => ({ listTeams: async () => data.teams }));
const { default: MachinesPage } = await import("../app/(app)/machines/page");
const { Connect, Poll, Revoke } = await import("../app/(app)/machines/client");

const ago = (ms: number) => new Date(Date.now() - ms);
const row = (p: Partial<MachineRow>): MachineRow => ({ id: "1", name: "m", team: null, revoked_at: null, last_scan_at: ago(120_000), last_rejected_at: null, last_rejected_code: null, upload_window_at: ago(0), headline: 65, findings: 7, ...p });
const page = async () => renderToStaticMarkup(await MachinesPage()).replaceAll("&#x27;", "'");
const TOKEN = `orgr_mt_${"a".repeat(39)}7c21`;

beforeEach(() => {
  Object.assign(data, { machines: [], teams: [], fail: false });
  refresh.mockReset();
  // jsdom has no modal dialogs.
  HTMLDialogElement.prototype.showModal = function () { this.open = true; };
  HTMLDialogElement.prototype.close = function () { this.open = false; };
});
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
  vi.useRealTimers();
});

describe("Machines page (design/screens/machines.html)", () => {
  it("has the title, the three numbered cards and the sent / never sent columns", async () => {
    const out = await page();
    expect(out).toContain('Connect a machine. <span class="soft">Doctor scans locally and sends this server results, never secrets.</span>');
    for (const s of ["01</span>Create a machine token", "02</span>Run Doctor on that machine", "03</span>Machines", "Sent to your server", "Scores, findings, client and server names, Doctor version. Config paths are sent, with your home folder shown as ~.", "Never sent", "Secret values, prompts, file contents, anything outside MCP configs."]) expect(out).toContain(s);
    expect(out).toContain('<span class="p">$</span> export ORGROOT_TOKEN=orgr_mt_…</div>');
    expect(out).toContain('<span class="p">$</span> orgroot doctor --upload https://orgroot.example.internal</div>');
  });

  it("empty: no machines yet, and no teams to choose", async () => {
    const out = await page();
    expect(out).toContain("<h3>No machines yet</h3>");
    expect(out).toContain("0 tokens · 0 waiting");
    expect(out).toContain('<option value="">No team</option></select>');
  });

  it("shows every row status with its code, team, last upload and Revoke", async () => {
    const limitedSince = ago(20 * 60_000); // 20 minutes into its hour
    data.teams = [{ id: "1", name: "Growth" }];
    data.machines = [
      row({ id: "1", name: "new-macbook", last_scan_at: null, headline: null, team: "Growth" }),
      row({ id: "2", name: "laptop" }),
      row({ id: "3", name: "runner", last_rejected_at: ago(3_600_000), last_rejected_code: "ORG-INGEST-422", last_scan_at: ago(86_400_000) }),
      row({ id: "4", name: "ipad", last_scan_at: ago(8 * 86_400_000) }),
      row({ id: "5", name: "ci", last_rejected_code: "ORG-INGEST-429", upload_window_at: limitedSince }),
      row({ id: "6", name: "old", revoked_at: ago(0), last_rejected_code: "ORG-INGEST-401" }),
      row({ id: "7", name: "gone", revoked_at: ago(0) }),
      row({ id: "8", name: "one", findings: 1 }),
    ];
    const out = await page();
    expect(out).toContain("6 tokens · 1 waiting");
    expect(out).toContain('<option value="1">Growth</option>');
    const rows = [...out.matchAll(/<tr(?: class="(\w+)")?><td class="mono"><a href="\/machines\/\d+">(\S+?)<\/a><\/td><td>(.*?)<\/td><td>(.*?)<\/td><td class="num">(.*?)<\/td>(.*?)<\/tr>/g)].map(([, cls, name, team, status, last, action]) =>
      [name, cls ?? "", team, status!.replace(/<[^>]+>/g, ""), last, action!.includes("Revoke token for") && action!.includes('class="btn danger sm"')]);
    expect(rows).toEqual([
      ["new-macbook", "", "Growth", "Waiting for first scan", "–", true],
      ["laptop", "", "–", "Grade 65 · 7 findings", "2 min", true],
      ["runner", "", "–", "Last upload rejected · ORG-INGEST-422", "1 h", true],
      ["ipad", "stale", "–", "Not seen in 7 days", "8 d", true],
      ["ci", "", "–", `Upload limit reached (60 per hour). Accepting again at ${utc(new Date(limitedSince.getTime() + 3_600_000))}. · ORG-INGEST-429`, "2 min", true],
      ["old", "stale", "–", "Token revoked. Uploads are refused. · ORG-INGEST-401", "2 min", false],
      ["gone", "stale", "–", "Token revoked", "2 min", false],
      ["one", "", "–", "Grade 65 · 1 finding", "2 min", true],
    ]);
    expect(out).toContain('<span class="dot wait" aria-hidden="true"></span>Waiting for first scan');
  });

  it("ORG-UI-500 in the table panel only, with a request ID that matches the log", async () => {
    const err = vi.spyOn(console, "error").mockImplementation(() => {});
    data.fail = true;
    const out = await page();
    const id = /req_[0-9a-f]{6}/.exec(out)![0];
    expect(out).toContain("ORG-UI-500");
    expect(out).toContain("Create a machine token");
    expect(err.mock.calls).toEqual([[`ORG-UI-500 ${id} Machines panel failed (57P01)`]]);
    err.mockRestore();
  });
});

const answer = (status: number, body?: unknown) => vi.fn(async (_url: string, _init: RequestInit) => new Response(body === undefined ? null : JSON.stringify(body), { status }));
const submit = async (name: string) => {
  fireEvent.change(screen.getByLabelText("Machine name"), { target: { value: name } });
  await act(async () => void fireEvent.submit(screen.getByLabelText("Machine name").closest("form")!));
};

describe("creating a token", () => {
  it("shows it once in the warn callout, copies it, and puts only its last 4 in the command", async () => {
    const fetch = answer(201, { id: "1", name: "laptop", token: TOKEN });
    const writeText = vi.fn(async () => {});
    vi.stubGlobal("fetch", fetch);
    vi.stubGlobal("navigator", { clipboard: { writeText } });
    render(<Connect publicUrl="https://o.example" teams={[{ id: "3", name: "Growth" }]} />);
    fireEvent.change(screen.getByLabelText("Team"), { target: { value: "3" } });
    await submit("laptop");
    expect(fetch.mock.calls[0]![0]).toBe("/api/machines");
    expect(JSON.parse(fetch.mock.calls[0]![1].body as string)).toEqual({ name: "laptop", teamId: "3" });
    expect(screen.getAllByText(TOKEN)).toHaveLength(1);
    expect(screen.getByText("Shown once. Stored only as a hash on this server.").closest(".callout.warn")).toBeTruthy();
    expect(screen.getByText(/export ORGROOT_TOKEN=/).textContent).toBe("$ export ORGROOT_TOKEN=orgr_mt_…7c21");
    expect(refresh).toHaveBeenCalledTimes(1);
    await act(async () => void fireEvent.click(screen.getByText("Copy")));
    expect(writeText).toHaveBeenCalledWith(TOKEN);
    expect(screen.getByText("Copied")).toBeTruthy();
  });

  it("selects the token when the browser has no clipboard access (plain http)", async () => {
    vi.stubGlobal("fetch", answer(201, { token: TOKEN }));
    vi.stubGlobal("navigator", {});
    render(<Connect publicUrl="https://o.example" teams={[]} />);
    await submit("laptop");
    await act(async () => void fireEvent.click(screen.getByText("Copy")));
    expect(window.getSelection()!.toString()).toBe(TOKEN);
    expect(screen.getByText("Selected, now copy")).toBeTruthy();
  });

  it("shows the server's message on the field and no token", async () => {
    vi.stubGlobal("fetch", answer(409, { message: "This machine already has a token. Revoke it first, or use another name." }));
    render(<Connect publicUrl="https://o.example" teams={[]} />);
    await submit("laptop");
    expect(screen.getByLabelText("Machine name").getAttribute("aria-invalid")).toBe("true");
    expect(screen.getByText(/already has a token/)).toBeTruthy();
    expect(screen.queryByText(/Shown once/)).toBeNull();
  });
});

describe("revoking a token", () => {
  const open = () => fireEvent.click(screen.getByRole("button", { name: "Revoke token for laptop" }));
  const confirm = () => act(async () => void fireEvent.click(screen.getByText("Revoke token")));

  it("asks first; confirming sends DELETE and the toast outlives the row's button", async () => {
    const fetch = answer(204);
    vi.stubGlobal("fetch", fetch);
    const r = render(<Revoke id="7" name="laptop" revoked={false} />);
    open();
    expect(screen.getByText("Revoke token for laptop?")).toBeTruthy();
    expect(fetch).not.toHaveBeenCalled();
    await confirm();
    expect(fetch.mock.calls[0]).toEqual(["/api/machines?id=7", { method: "DELETE" }]);
    expect(refresh).toHaveBeenCalledTimes(1);
    r.rerender(<Revoke id="7" name="laptop" revoked />);
    expect(screen.getByRole("status").textContent).toBe("Token for laptop revoked");
    expect(screen.queryByRole("button", { name: "Revoke token for laptop" })).toBeNull();
  });

  it("a failure says nothing changed, with the code", async () => {
    vi.stubGlobal("fetch", answer(503, { code: "ORG-DB-503", message: "x", fix: "y" }));
    render(<Revoke id="7" name="laptop" revoked={false} />);
    open();
    await confirm();
    expect(screen.getByRole("alert").textContent).toContain("Couldn't revoke the token for laptop. Nothing changed.");
    expect(screen.getByRole("alert").textContent).toContain("ORG-DB-503");
    expect(refresh).not.toHaveBeenCalled();
  });
});

it("polls every 5 s while a machine waits", () => {
  vi.useFakeTimers();
  const r = render(<Poll seconds={5} />);
  vi.advanceTimersByTime(15_000);
  expect(refresh).toHaveBeenCalledTimes(3);
  r.unmount();
  vi.advanceTimersByTime(15_000);
  expect(refresh).toHaveBeenCalledTimes(3);
});
