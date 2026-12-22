import { afterEach, describe, expect, it, vi } from "vitest";

// Wrap timingSafeEqual so the tests can prove it is the comparison used.
const calls = vi.hoisted(() => ({ n: 0 }));
vi.mock("node:crypto", async (orig) => {
  const real = await orig<typeof import("node:crypto")>();
  return { ...real, timingSafeEqual: (a: NodeJS.ArrayBufferView, b: NodeJS.ArrayBufferView) => (calls.n++, real.timingSafeEqual(a, b)) };
});
const s = await import("../lib/session");

const SECRET = "s".repeat(48);
const T0 = Date.UTC(2026, 11, 14, 9, 0, 0);

describe("passwordMatches", () => {
  afterEach(() => (calls.n = 0));

  it("accepts the right password and rejects others, through timingSafeEqual on HMAC digests", () => {
    expect(s.passwordMatches("correct horse battery", "correct horse battery", SECRET)).toBe(true);
    expect(calls.n).toBe(1);
    for (const wrong of ["", "correct horse batter", "correct horse battery ", "x".repeat(10_000)]) expect(s.passwordMatches(wrong, "correct horse battery", SECRET)).toBe(false);
    expect(calls.n).toBe(5); // different lengths never short-circuit: digests are always 32 bytes
  });
});

describe("session cookie", () => {
  it("signs and verifies; valid until 12 hours, then expired", () => {
    const v = s.signSession(SECRET, T0);
    expect(v).toMatch(/^v1\.\d+\.[\w-]{22}\.[\w-]{43}$/);
    expect(s.verifySession(v, SECRET, T0)).toBe("valid");
    expect(s.verifySession(v, SECRET, T0 + s.SESSION_MS - 1)).toBe("valid");
    expect(s.verifySession(v, SECRET, T0 + s.SESSION_MS)).toBe("expired");
  });

  it("rejects tampering, another secret, future issue times and junk", () => {
    const v = s.signSession(SECRET, T0);
    const [ver, , nonce, sig] = v.split(".");
    expect(s.verifySession(`${ver}.${T0 + 1}.${nonce}.${sig}`, SECRET, T0)).toBe("invalid"); // body changed
    // Flip one decoded byte. Editing base64url text can leave the bytes unchanged (the last character carries unused bits).
    const bad = Buffer.from(sig ?? "", "base64url");
    bad.writeUInt8(bad.readUInt8(0) ^ 0xff, 0);
    expect(s.verifySession(`${ver}.${T0}.${nonce}.${bad.toString("base64url")}`, SECRET, T0)).toBe("invalid"); // signature changed
    expect(s.verifySession(v, "o".repeat(48), T0)).toBe("invalid");
    expect(s.verifySession(s.signSession(SECRET, T0 + 3_600_000), SECRET, T0)).toBe("invalid");
    for (const junk of ["x", "a.b", "v1..", "...."]) expect(s.verifySession(junk, SECRET, T0)).toBe("invalid");
    expect(s.verifySession(undefined, SECRET, T0)).toBe("missing");
    expect(s.verifySession("", SECRET, T0)).toBe("missing");
  });

  it("cookie is HttpOnly, SameSite=Strict, and Secure unless the public URL is localhost", () => {
    expect(s.sessionCookie("https://orgroot.example.internal")).toEqual({ name: "orgroot_session", httpOnly: true, sameSite: "strict", secure: true, path: "/", maxAge: 604_800 });
    for (const u of ["http://localhost:3000", "http://127.0.0.1:3000", "http://[::1]:3000"]) expect(s.sessionCookie(u).secure, u).toBe(false);
    expect(s.sessionCookie("http://orgroot.lan").secure).toBe(true);
  });
});

describe("session cookie lifetime", () => {
  it("outlives the 12 h session, so the browser still sends an expired session and ORG-AUTH-440 can be shown", () => {
    expect(s.sessionCookie("http://localhost:3000").maxAge * 1000).toBeGreaterThan(s.SESSION_MS);
  });
});

describe("LoginLimiter", () => {
  it("allows 5 failures per minute per address, counting down, then locks for 60 s", () => {
    const l = new s.LoginLimiter();
    expect(l.check("a", T0)).toEqual({ locked: false, left: 5 });
    expect([1, 2, 3, 4].map((i) => l.fail("a", T0 + i))).toEqual([4, 3, 2, 1].map((left) => ({ locked: false, left })));
    expect(l.fail("a", T0 + 5)).toEqual({ locked: true, until: T0 + 5 + 60_000 });
    expect(l.check("a", T0 + 60_004).locked).toBe(true);
    expect(l.check("a", T0 + 60_005)).toEqual({ locked: false, left: 5 });
    expect(l.check("b", T0 + 6)).toEqual({ locked: false, left: 5 }); // other addresses unaffected
  });

  it("forgets failures older than a minute, and a correct password clears them", () => {
    const l = new s.LoginLimiter();
    for (let i = 0; i < 4; i++) l.fail("a", T0);
    expect(l.check("a", T0 + 60_000)).toEqual({ locked: false, left: 5 });
    l.fail("a", T0 + 60_000);
    l.succeed("a");
    expect(l.check("a", T0 + 60_001)).toEqual({ locked: false, left: 5 });
  });

  it("locks the whole instance after 50 failures in a minute from any addresses (forged X-Forwarded-For)", () => {
    const l = new s.LoginLimiter();
    for (let i = 0; i < 49; i++) expect(l.fail(`ip${i}`, T0).locked).toBe(false);
    expect(l.fail("ip49", T0)).toEqual({ locked: true, until: T0 + 60_000 });
    expect(l.check("fresh", T0 + 1).locked).toBe(true);
    expect(l.check("fresh", T0 + 60_000).locked).toBe(false);
  });

  it("is one instance per process", () => {
    expect(s.loginLimiter()).toBe(s.loginLimiter());
  });
});

describe("clientIp", () => {
  it("uses the last X-Forwarded-For entry (the one the nearest proxy appended)", () => {
    expect(s.clientIp(new Headers({ "x-forwarded-for": "6.6.6.6, 10.0.0.7" }))).toBe("10.0.0.7");
    expect(s.clientIp(new Headers({ "x-forwarded-for": " 10.0.0.7 " }))).toBe("10.0.0.7");
    expect(s.clientIp(new Headers())).toBe("unknown");
  });
});
