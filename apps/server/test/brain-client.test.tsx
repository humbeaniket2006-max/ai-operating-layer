// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { CardForm, Filters } from "../app/(app)/brain/client";
import { AddPerson, EditPerson, Tokens } from "../app/(app)/people/client";

const router = vi.hoisted(() => ({ refresh: vi.fn(), push: vi.fn(), replace: vi.fn() }));
vi.mock("next/navigation", () => ({ useRouter: () => router }));

const fetch = vi.fn();
const answer = (status: number, body?: unknown) => fetch.mockResolvedValueOnce(new Response(body === undefined ? null : JSON.stringify(body), { status }));
const last = () => fetch.mock.calls.at(-1) as [string, RequestInit];
const sent = () => JSON.parse(last()[1].body as string);
const click = (name: string | RegExp) => act(async () => void fireEvent.click(screen.getByRole("button", { name })));
const change = (label: string, value: string) => fireEvent.change(screen.getByLabelText(label), { target: { value } });
const TEAMS = [{ path: "", name: "Whole company" }, { path: "design", name: "Design" }, { path: "sales", name: "Sales" }, { path: "sales.field", name: "Sales › Field" }, { path: "sales_ops", name: "Sales ops" }];
const CARD = { title: "Limits", body: "Up to 12.", path: "sales", label: "internal" as const, shared: ["design"], ownerId: null, validUntil: null };

beforeEach(() => {
  vi.stubGlobal("fetch", fetch);
  fetch.mockReset();
  for (const f of Object.values(router)) f.mockReset();
  HTMLDialogElement.prototype.showModal = function () { this.open = true; };
  HTMLDialogElement.prototype.close = function () { this.open = false; };
});
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
  vi.useRealTimers();
});

it("filters go to the URL; the whole company is not the same as all teams", () => {
  vi.useFakeTimers();
  render(<Filters value={{ label: "public" }} teams={TEAMS} people={[{ id: "7", name: "Meera" }]} />);
  change("Search", "refund");
  change("Team", "");
  expect(router.replace).toHaveBeenLastCalledWith("/brain?team=&label=public&q=refund", { scroll: false });
  change("View as", "7");
  expect(router.replace).toHaveBeenLastCalledWith("/brain?label=public&as=7&q=refund", { scroll: false });
  vi.runAllTimers();
  expect(router.replace).toHaveBeenCalledTimes(2);
});

describe("card editor", () => {
  it("shares only with teams that don't see the card already, and never a restricted card", async () => {
    render(<CardForm id="3" card={CARD} teams={TEAMS} owners={[]} />);
    const chips = () => screen.queryAllByRole("button", { pressed: false }).concat(screen.queryAllByRole("button", { pressed: true })).map((b) => b.textContent);
    expect(chips().sort()).toEqual(["Design", "Sales ops"]);
    await click("Sales ops");
    change("Team", "design");
    answer(200, { id: "3" });
    await click("Save card");
    expect(last()[0]).toBe("/api/cards?id=3");
    expect(sent()).toEqual({ ...CARD, path: "design", shared: ["sales_ops"] });
    expect(router.push).toHaveBeenCalledWith("/brain");
    change("Label", "restricted");
    expect(chips()).toEqual([]);
  });

  it("keeps the text when a save is refused, with the reason on its field or in a toast", async () => {
    render(<CardForm card={{ ...CARD, shared: [] }} teams={TEAMS} owners={[]} />);
    expect(screen.queryByRole("button", { name: "Delete card" })).toBeNull();
    change("Body", "changed");
    answer(422, { message: "This text seems to hold a key or password.", field: "body" });
    await click("Save card");
    expect(screen.getByLabelText<HTMLTextAreaElement>("Body").value).toBe("changed");
    expect(screen.getByLabelText("Body").getAttribute("aria-invalid")).toBe("true");
    expect(screen.queryByRole("alert")).toBeNull();
    answer(503, { message: "Database connection lost.", code: "ORG-DB-503" });
    await click("Save card");
    expect(screen.getByRole("alert").textContent).toContain("ORG-DB-503");
    expect(router.push).not.toHaveBeenCalled();
  });

  it("deletes only after a confirm", async () => {
    render(<CardForm id="3" card={CARD} teams={TEAMS} owners={[]} />);
    await click("Delete card");
    expect(fetch).not.toHaveBeenCalled();
    answer(204);
    await act(async () => void fireEvent.click(screen.getByRole("dialog").querySelector("button.danger")!));
    expect(last()).toMatchObject(["/api/cards?id=3", { method: "DELETE" }]);
    expect(router.push).toHaveBeenCalledWith("/brain");
  });
});

describe("people", () => {
  const ME = { id: "7", name: "Meera", path: "sales", level: 5, status: "active" as const };

  it("adds a person and opens them; a refusal stays on the field", async () => {
    render(<AddPerson teams={TEAMS} />);
    change("New person", "Meera");
    answer(400, { message: "Use a name." });
    await click("Add person");
    expect(screen.getByText("Use a name.")).toBeTruthy();
    change("Team", "sales");
    change("Level", "4");
    answer(201, { id: "7" });
    await click("Add person");
    expect(sent()).toEqual({ name: "Meera", path: "sales", level: 4 });
    expect(router.push).toHaveBeenCalledWith("/people?id=7", { scroll: false });
  });

  it("saves a change at once, but asks before someone exits", async () => {
    render(<EditPerson person={ME} teams={TEAMS} />);
    expect(screen.getByRole<HTMLButtonElement>("button", { name: "Save" }).disabled).toBe(true);
    change("Status", "notice");
    answer(204);
    await click("Save");
    expect(sent()).toEqual({ id: "7", path: "sales", level: 5, status: "notice" });
    change("Status", "exited");
    await click("Save");
    expect(fetch).toHaveBeenCalledTimes(1);
    answer(503, { message: "Database connection lost.", code: "ORG-DB-503" });
    await click("Mark as exited");
    expect(sent()).toMatchObject({ status: "exited" });
    expect(screen.getByRole("alert").textContent).toContain("ORG-DB-503");
  });

  it("shows a new token once and hides it when a token is revoked", async () => {
    const TOKEN = `orgr_pt_${"a".repeat(39)}4k9d`;
    render(<Tokens person={{ id: "7", name: "Meera", exited: false }} tokens={[{ id: "1", created: "3 Nov 2026" }]} publicUrl="https://o.example" />);
    answer(201, { id: "2", token: TOKEN });
    await click("Create token");
    expect(screen.getByText(TOKEN)).toBeTruthy();
    expect(document.body.textContent).toContain('Bearer orgr_pt_…4k9d"');
    await click("Revoke token created 3 Nov 2026");
    answer(204);
    await click("Revoke token");
    expect(last()).toMatchObject(["/api/people/tokens?id=1", { method: "DELETE" }]);
    expect(screen.queryByText(TOKEN)).toBeNull();
    expect(screen.getByRole("status").textContent).toBe("Token revoked");
  });

  it("offers no token to someone who has exited", () => {
    render(<Tokens person={{ id: "7", name: "Meera", exited: true }} tokens={[]} publicUrl="https://o.example" />);
    expect(screen.getByRole<HTMLButtonElement>("button", { name: "Create token" }).disabled).toBe(true);
  });
});
