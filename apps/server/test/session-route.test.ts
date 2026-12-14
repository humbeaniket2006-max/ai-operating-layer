import { describe, expect, it, vi } from "vitest";

const ENV = vi.hoisted(() => ({
  ORGROOT_PUBLIC_URL: "https://orgroot.example.internal",
  ORGROOT_SECRET: "s".repeat(48),
  ORGROOT_ADMIN_PASSWORD: "VALUE-correct-horse",
}));
vi.mock("../lib/env", () => ({ env: () => ENV }));
const { POST } = await import("../app/api/session/route");
const { verifySession } = await import("../lib/session");

let n = 0;
const post = (body: string, init: { ip?: string; origin?: string | null } = {}) => {
  const headers = new Headers({ "content-type": "application/x-www-form-urlencoded", "x-forwarded-for": init.ip ?? `10.0.0.${++n}`, host: "orgroot.example.internal" });
  if (init.origin !== null) headers.set("origin", init.origin ?? "https://orgroot.example.internal");
  return POST(new Request("https://orgroot.example.internal/api/session", { method: "POST", headers, body }));
};
const pw = (p: string) => `password=${encodeURIComponent(p)}`;
const text = async (r: Response) => [...r.headers.entries()].join("\n") + (await r.text());

describe("POST /api/session", () => {
  it("signs in with the admin password: 303 to / with a signed HttpOnly, SameSite=Strict, Secure, 12 h cookie", async () => {
    const r = await post(pw(ENV.ORGROOT_ADMIN_PASSWORD));
    expect(r.status).toBe(303);
    expect(r.headers.get("location")).toBe("/");
    const cookie = r.headers.get("set-cookie")!;
    expect(cookie).toMatch(/^orgroot_session=v1\.[^;]+; Path=\/; Max-Age=43200; HttpOnly; SameSite=Strict; Secure$/);
    expect(verifySession(cookie.split(";")[0]!.split("=")[1], ENV.ORGROOT_SECRET)).toBe("valid");
    expect(await text(r)).not.toContain("VALUE");
  });

  it("wrong password: back to /login with attempts left, no cookie, nothing echoed", async () => {
    const r = await post(pw("VALUE-guess"), { ip: "10.1.0.1" });
    expect(r.status).toBe(303);
    expect(r.headers.get("location")).toBe("/login?error=1&left=4");
    expect(r.headers.get("set-cookie")).toBeNull();
    expect(await text(r)).not.toContain("VALUE");
  });

  it("locks the address after 5 wrong passwords, even for the right one, and other addresses still work", async () => {
    const ip = "10.2.0.1";
    const left = [];
    for (let i = 0; i < 5; i++) left.push((await post(pw("nope"), { ip })).headers.get("location"));
    expect(left).toEqual(["/login?error=1&left=4", "/login?error=1&left=3", "/login?error=1&left=2", "/login?error=1&left=1", "/login?locked=1"]);
    const locked = await post(pw(ENV.ORGROOT_ADMIN_PASSWORD), { ip });
    expect(locked.headers.get("location")).toBe("/login?locked=1");
    expect(locked.headers.get("set-cookie")).toBeNull();
    expect((await post(pw(ENV.ORGROOT_ADMIN_PASSWORD), { ip: "10.2.0.2" })).headers.get("location")).toBe("/");
  });

  it("missing password counts as a wrong one", async () => {
    expect((await post("", { ip: "10.3.0.1" })).headers.get("location")).toBe("/login?error=1&left=4");
  });

  it("signs out: clears the cookie and goes to /login", async () => {
    const r = await post("intent=logout");
    expect(r.status).toBe(303);
    expect(r.headers.get("location")).toBe("/login");
    expect(r.headers.get("set-cookie")).toBe("orgroot_session=; Path=/; Max-Age=0; HttpOnly; SameSite=Strict; Secure");
  });

  it("refuses cross-site posts (403) and accepts requests without Origin", async () => {
    expect((await post(pw(ENV.ORGROOT_ADMIN_PASSWORD), { origin: "https://evil.example" })).status).toBe(403);
    expect((await post("intent=logout", { origin: "https://evil.example" })).status).toBe(403);
    expect((await post(pw(ENV.ORGROOT_ADMIN_PASSWORD), { origin: null })).status).toBe(303);
    expect((await post(pw(ENV.ORGROOT_ADMIN_PASSWORD), { origin: "null" })).status).toBe(403);
  });

  it("accepts the host the browser used, e.g. 127.0.0.1, even when the public URL names another", async () => {
    const headers = new Headers({ "content-type": "application/x-www-form-urlencoded", "x-forwarded-for": "10.4.0.1", host: "127.0.0.1:3000", origin: "http://127.0.0.1:3000" });
    const r = await POST(new Request("http://localhost:3000/api/session", { method: "POST", headers, body: pw(ENV.ORGROOT_ADMIN_PASSWORD) }));
    expect(r.status).toBe(303);
    const spoof = new Headers({ "content-type": "application/x-www-form-urlencoded", host: "127.0.0.1:3000", origin: "http://127.0.0.1:4000" });
    expect((await POST(new Request("http://localhost:3000/api/session", { method: "POST", headers: spoof, body: "intent=logout" }))).status).toBe(403);
  });

  it("refuses bodies over 4 KB with or without Content-Length (413)", async () => {
    const big = pw("x".repeat(5000));
    expect((await post(big)).status).toBe(413);
    const stream = new ReadableStream({
      start(c) {
        c.enqueue(new TextEncoder().encode(big));
        c.close();
      },
    });
    const r = await POST(new Request("https://orgroot.example.internal/api/session", { method: "POST", body: stream, duplex: "half" } as RequestInit));
    expect(r.status).toBe(413);
  });
});
