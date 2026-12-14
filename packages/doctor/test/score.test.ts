import { describe, expect, it } from "vitest";
import { score } from "../src/score.js";
import type { Category, Severity } from "../src/types.js";

const f = (severity: Severity, category: Category) => ({ severity, category });

describe("score", () => {
  it("starts every category at 100", () => {
    expect(score([])).toEqual({ security: 100, cost: 100, auth: 100, reliability: 100, headline: 100 });
  });
  it("deducts 25 / 10 / 5 / 2 per severity", () => {
    expect(score([f("critical", "auth")]).auth).toBe(75);
    expect(score([f("high", "security")]).security).toBe(90);
    expect(score([f("medium", "cost")]).cost).toBe(95);
    expect(score([f("low", "reliability")]).reliability).toBe(98);
  });
  it("floors at 0", () => {
    expect(score(Array(5).fill(f("critical", "auth"))).auth).toBe(0);
  });
  it("headline is the lowest sub-score", () => {
    expect(score([f("high", "security"), f("critical", "auth"), f("low", "cost")]).headline).toBe(75);
  });
});
