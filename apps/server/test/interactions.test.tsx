// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, beforeAll, describe, expect, it, vi } from "vitest";

const refresh = vi.fn();
vi.mock("next/navigation", () => ({ useRouter: () => ({ refresh }) }));
const { ConfirmDialog } = await import("../components/ConfirmDialog");
const { Toast, TOAST_MS } = await import("../components/Toast");
const { CodeBlock } = await import("../components/CodeBlock");
const { Callout } = await import("../components/Callout");

beforeAll(() => {
  // jsdom has <dialog> but not its modal methods.
  HTMLDialogElement.prototype.showModal ??= function (this: HTMLDialogElement) {
    this.setAttribute("open", "");
  };
  HTMLDialogElement.prototype.close ??= function (this: HTMLDialogElement) {
    this.removeAttribute("open");
  };
});
afterEach(() => {
  cleanup();
  vi.useRealTimers();
  refresh.mockReset();
});

describe("ConfirmDialog", () => {
  const setup = () => {
    const onCancel = vi.fn();
    const onConfirm = vi.fn();
    render(
      <ConfirmDialog open title="Revoke token for m?" confirmLabel="Revoke token" onConfirm={onConfirm} onCancel={onCancel}>
        Uploads stop.
      </ConfirmDialog>,
    );
    return { onCancel, onConfirm, dialog: screen.getByRole("dialog"), cancel: screen.getByText("Cancel"), revoke: screen.getByText("Revoke token") };
  };

  it("opens as a modal labelled by its title, with focus on Cancel", () => {
    const { dialog, cancel } = setup();
    expect(dialog.hasAttribute("open")).toBe(true);
    expect(dialog.getAttribute("aria-labelledby")).toBe(screen.getByText("Revoke token for m?").id);
    expect(document.activeElement).toBe(cancel);
  });

  it("traps focus: Tab from the last button wraps to the first, Shift+Tab from the first wraps to the last", () => {
    const { dialog, cancel, revoke } = setup();
    revoke.focus();
    fireEvent.keyDown(dialog, { key: "Tab" });
    expect(document.activeElement).toBe(cancel);
    fireEvent.keyDown(dialog, { key: "Tab", shiftKey: true });
    expect(document.activeElement).toBe(revoke);
  });

  it("Esc cancels; the danger button confirms", () => {
    const { dialog, revoke, onCancel, onConfirm } = setup();
    fireEvent.keyDown(dialog, { key: "Escape" });
    expect(onCancel).toHaveBeenCalledTimes(1);
    fireEvent.click(revoke);
    expect(onConfirm).toHaveBeenCalledTimes(1);
  });
});

describe("Toast", () => {
  it("success closes itself after 5 seconds", () => {
    vi.useFakeTimers();
    const onClose = vi.fn();
    render(<Toast tone="success" onClose={onClose}>Mapping saved</Toast>);
    act(() => vi.advanceTimersByTime(TOAST_MS - 1));
    expect(onClose).not.toHaveBeenCalled();
    act(() => vi.advanceTimersByTime(1));
    expect(onClose).toHaveBeenCalledTimes(1);
    expect(TOAST_MS).toBe(5000);
  });

  it("failure stays until dismissed", () => {
    vi.useFakeTimers();
    const onClose = vi.fn();
    render(<Toast tone="failure" code="ORG-UI-500" onClose={onClose}>Couldn&apos;t save.</Toast>);
    act(() => vi.advanceTimersByTime(60_000));
    expect(onClose).not.toHaveBeenCalled();
    fireEvent.click(screen.getByLabelText("Dismiss"));
    expect(onClose).toHaveBeenCalledTimes(1);
  });
});

describe("CodeBlock copy", () => {
  it("copies exactly the given text and confirms", async () => {
    const writeText = vi.fn(async () => {});
    Object.defineProperty(navigator, "clipboard", { value: { writeText }, configurable: true });
    render(<CodeBlock lines={[{ cmd: "export ORGROOT_TOKEN=orgr_mt_…" }]} copy="export ORGROOT_TOKEN=orgr_mt_abc" />);
    await act(async () => fireEvent.click(screen.getByText("Copy")));
    expect(writeText).toHaveBeenCalledWith("export ORGROOT_TOKEN=orgr_mt_abc");
    expect(screen.getByText("Copied")).toBeTruthy();
  });
});

describe("Global banner retry (ORG-DB-503)", () => {
  it("refreshes every 10 seconds and on Retry now", () => {
    vi.useFakeTimers();
    render(<Callout tone="danger" title="Database connection lost." code="ORG-DB-503" retryEvery={10}>Nothing new is being saved.</Callout>);
    act(() => vi.advanceTimersByTime(10_000));
    expect(refresh).toHaveBeenCalledTimes(1);
    fireEvent.click(screen.getByText("Retry now"));
    expect(refresh).toHaveBeenCalledTimes(2);
  });
});
