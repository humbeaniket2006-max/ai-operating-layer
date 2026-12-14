// Token-shaped fake secrets, built at runtime so no token-shaped string is committed
// (secret scanners and push protection match the prefixes). Fixtures hold placeholders instead.
import { cpSync, readdirSync, readFileSync, rmSync, statSync, writeFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { afterAll } from "vitest";

export const FAKE = {
  SK: "s" + "k-FAKEtest0000000000000000aaaa",
  SK2: "s" + "k-FAKEtest0000000000000000bbbb",
  GHP: "gh" + "p_FAKEtest000000000000000000000000bb",
  XOXB: "xo" + "xb-FAKE-0000000000-test",
  AWS_KEY: "AK" + "IAFAKETEST00000000",
  BEARER: "FAKEbearer0000000000",
};

const PLACEHOLDERS: Record<string, string> = {
  __SK_TOKEN__: FAKE.SK,
  __GHP_TOKEN__: FAKE.GHP,
  __XOXB_TOKEN__: FAKE.XOXB,
  __AWS_KEY__: FAKE.AWS_KEY,
  __BEARER_TOKEN__: FAKE.BEARER,
};

const SRC = fileURLToPath(new URL("fixtures/", import.meta.url));
// One copy per worker process (workers run in parallel), inside the gitignored test/.tmp/.
const DEST = fileURLToPath(new URL(`.tmp/fixtures-${process.pid}/`, import.meta.url));
let ready = false;
// Registered at import time, so it attaches to the importing test file.
afterAll(() => {
  rmSync(DEST, { recursive: true, force: true });
  ready = false;
});

/** Copy test/fixtures with placeholders replaced by the fake secrets, once per worker. */
function materialize(): void {
  if (ready) return;
  rmSync(DEST, { recursive: true, force: true });
  cpSync(SRC, DEST, { recursive: true });
  for (const rel of readdirSync(DEST, { recursive: true, encoding: "utf8" })) {
    const file = DEST + rel;
    if (!statSync(file).isFile()) continue;
    const text = readFileSync(file, "utf8");
    const out = text.replace(/__[A-Z0-9]+_(?:TOKEN|KEY)__/g, (m) => PLACEHOLDERS[m] ?? m);
    if (out !== text) writeFileSync(file, out);
  }
  ready = true;
}

/** Absolute path of a fixture with placeholders substituted. */
export const fx = (p: string): string => {
  materialize();
  return DEST + p;
};
