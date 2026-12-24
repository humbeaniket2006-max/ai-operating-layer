// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { ChangeTeam } from "../app/(app)/machines/[id]/client";
import { Filters } from "../app/(app)/findings/client";
import { Period } from "../app/(app)/period";
import { AddTeam, Mapping, type Source } from "../app/(app)/settings/client";

const router = vi.hoisted(() => ({ refresh: vi.fn(), push: vi.fn(), replace: vi.fn() }));
vi.mock("next/navigation", () => ({ useRouter: () => router }));

const fetch = vi.fn();
const answer = (status: number, body?: unknown) => fetch.mockResolvedValueOnce(new Response(body === undefined ? null : JSON.stringify(body), { status }));
const sent = () => JSON.parse(fetch.mock.calls.at(-1)![1].body as string);
const click = (name: string | RegExp) => act(async () => void fireEvent.click(screen.getByRole("button", { name })));
const TEAMS = [{ id: "1", name: "Engineering" }, { id: "2", name: "Growth" }];

beforeEach(() => {
  vi.stubGlobal("fetch", fetch);
  fetch.mockReset();
  for (const f of Object.values(router)) f.mockReset();
});
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
  vi.useRealTimers();
});

it("Period puts the choice in the URL", async () => {
  render(<Period path="/cost" options={[7, 30, 90]} value={30} />);
  expect(screen.getByRole("button", { name: "30 days" }).getAttribute("aria-pressed")).toBe("true");
  await click("90 days");
  expect(router.push).toHaveBeenCalledWith("/cost?days=90");
});

describe("Findings filters", () => {
  const show = (value = {}) => render(<Filters value={value} counts={{ critical: 3, high: 0, medium: 1, low: 0 }} teams={TEAMS} clients={[{ id: "cursor", name: "Cursor" }]} />);
  const last = () => router.replace.mock.calls.at(-1)![0];

  it("each control changes its part of the URL and keeps the others", async () => {
    show({ team: "2", q: "git" });
    await click("Critical · 3");
    expect(last()).toBe("/findings?severity=critical&team=2&q=git");
    fireEvent.change(screen.getByLabelText("Team"), { target: { value: "" } });
    expect(last()).toBe("/findings?q=git");
    fireEvent.change(screen.getByLabelText("Client"), { target: { value: "cursor" } });
    expect(last()).toBe("/findings?team=2&client=cursor&q=git");
  });

  it("search waits for a pause in typing, and a click meanwhile keeps the text", async () => {
    vi.useFakeTimers();
    show();
    const type = (value: string) => fireEvent.change(screen.getByLabelText("Search"), { target: { value } });
    type("g");
    type("git ");
    expect(router.replace).not.toHaveBeenCalled();
    act(() => void vi.advanceTimersByTime(300));
    expect(router.replace.mock.calls).toEqual([["/findings?q=git", { scroll: false }]]);
    type("slack");
    fireEvent.click(screen.getByRole("button", { name: "All" }));
    act(() => void vi.advanceTimersByTime(1000));
    expect(router.replace).toHaveBeenCalledTimes(2);
    expect(last()).toBe("/findings?q=slack");
  });
});

describe("Change team", () => {
  it("opens in place, saves, says so and reloads", async () => {
    render(<ChangeTeam id="7" teamId="1" teams={TEAMS} />);
    await click("Change team");
    const select = screen.getByLabelText<HTMLSelectElement>("Team");
    expect(select.value).toBe("1");
    fireEvent.change(select, { target: { value: "" } });
    answer(400, { message: "That team no longer exists. Reload the page." });
    await click("Save");
    expect(select.getAttribute("aria-invalid")).toBe("true");
    expect(screen.getByText("That team no longer exists. Reload the page.")).toBeTruthy();
    answer(204);
    await click("Save");
    expect(sent()).toEqual({ id: "7", teamId: null });
    expect(screen.getByRole("status").textContent).toBe("Team changed");
    expect(router.refresh).toHaveBeenCalledTimes(1);
  });
});

describe("Settings", () => {
  it("Add team: posts the name, clears the field; a refusal shows on the field", async () => {
    render(<AddTeam teams={[{ path: "", name: "Whole company" }, { path: "growth", name: "Growth" }]} />);
    const input = screen.getByLabelText<HTMLInputElement>("New team");
    fireEvent.change(input, { target: { value: "Design" } });
    answer(409, { message: "A team with this name already exists." });
    await click("Add team");
    expect(screen.getByText("A team with this name already exists.")).toBeTruthy();
    expect(input.value).toBe("Design");
    answer(201, { id: "3" });
    await click("Add team");
    expect(sent()).toEqual({ name: "Design", parent: "" });
    expect(input.value).toBe("");
    expect(router.refresh).toHaveBeenCalledTimes(1);
  });

  it("mapping: Save sends only what changed, Discard drops it, a failure keeps it", async () => {
    const src = (provider: string, id: string, label: string, teamId: string | null): Source => ({ provider, providerName: provider, id, label, teamId, cost: "$1" });
    render(<Mapping teams={TEAMS} sources={[src("anthropic", "w1", "eng-prod", "1"), src("openai", "p1", "build", null)]} />);
    const eng = screen.getByLabelText<HTMLSelectElement>("Team for eng-prod");
    const build = screen.getByLabelText<HTMLSelectElement>("Team for build");
    const save = screen.getByRole<HTMLButtonElement>("button", { name: "Save mapping" });
    expect(save.disabled).toBe(true);
    fireEvent.change(eng, { target: { value: "2" } });
    await click("Discard");
    expect(eng.value).toBe("1");
    fireEvent.change(eng, { target: { value: "" } });
    fireEvent.change(build, { target: { value: "2" } });
    fireEvent.change(build, { target: { value: "" } }); // back to what it was
    answer(503, { message: "Database connection lost.", code: "ORG-DB-503" });
    await click("Save mapping");
    expect(screen.getByRole("alert").textContent).toContain("The mapping was not saved.ORG-DB-503");
    expect(eng.value).toBe("");
    answer(204);
    await click("Save mapping");
    expect(sent()).toEqual({ mapping: [{ provider: "anthropic", sourceId: "w1", teamId: null }] });
    expect(screen.getByRole("status").textContent).toBe("Mapping saved");
    expect(eng.value).toBe(""); // stays while the page's data catches up
    expect(save.disabled).toBe(true);
  });
});
