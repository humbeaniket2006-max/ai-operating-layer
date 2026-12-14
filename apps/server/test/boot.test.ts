import { afterEach, describe, expect, it, vi } from "vitest";
import { resetStartupForTests } from "../lib/env";

describe("startup (instrumentation.register)", () => {
  afterEach(() => {
    vi.restoreAllMocks();
    vi.unstubAllEnvs();
    resetStartupForTests();
  });

  it("keeps running with a required variable missing and logs its name, never values", async () => {
    vi.stubEnv("NEXT_RUNTIME", "nodejs");
    vi.stubEnv("ORGROOT_PUBLIC_URL", "https://orgroot.example.internal");
    vi.stubEnv("DATABASE_URL", "postgres://u:VALUE-pw@db/x");
    vi.stubEnv("ORGROOT_SECRET", "");
    vi.stubEnv("ORGROOT_ADMIN_PASSWORD", "VALUE-correct-horse");
    const exit = vi.spyOn(process, "exit");
    const err = vi.spyOn(console, "error").mockImplementation(() => {});
    const { register } = await import("../instrumentation");
    await register();
    expect(exit).not.toHaveBeenCalled();
    const printed = err.mock.calls.flat().join("\n");
    expect(printed).toContain("ORG-CFG-001 ORGROOT_SECRET: Missing");
    expect(printed).not.toContain("VALUE");
  });
});
