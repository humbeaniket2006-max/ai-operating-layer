import { cpSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, statSync, writeFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { main } from "../../../packages/doctor/dist/cli.js";

const SRC = fileURLToPath(new URL("../../../packages/doctor/test/fixtures/all/", import.meta.url));
// Token-shaped fakes, built at runtime so no token-shaped string is committed.
export const FAKE_SK = "s" + "k-FAKEtest0000000000000000aaaa";
export const FAKE_GHP = "gh" + "p_FAKEtest000000000000000000000000bb";
const FAKES: Record<string, string> = {
  __SK_TOKEN__: FAKE_SK,
  __GHP_TOKEN__: FAKE_GHP,
  __XOXB_TOKEN__: "xo" + "xb-FAKE-0000000000-test",
  __AWS_KEY__: "AK" + "IAFAKETEST00000000",
  __BEARER_TOKEN__: "FAKEbearer0000000000",
};

export const CLI = fileURLToPath(new URL("../../../packages/doctor/dist/cli.js", import.meta.url));

/** A copy of Doctor's fixture machine (home/ and project/) holding the fake secrets. The caller removes it. */
export function fixtureMachine(): string {
  mkdirSync(new URL(".tmp/", import.meta.url), { recursive: true }); // gitignored, so missing in a fresh clone
  const dir = mkdtempSync(fileURLToPath(new URL(".tmp/doctor-", import.meta.url)));
  cpSync(SRC, dir, { recursive: true });
  for (const f of readdirSync(dir, { recursive: true, encoding: "utf8" })) {
    if (!statSync(`${dir}/${f}`).isFile()) continue;
    writeFileSync(`${dir}/${f}`, readFileSync(`${dir}/${f}`, "utf8").replace(/__[A-Z0-9]+_(?:TOKEN|KEY)__/g, (m) => FAKES[m] ?? m));
  }
  return dir;
}

/** Run the built CLI (`orgroot doctor --json`) on the fixture machine; its folders are shown as /home/dev and /work/app. */
export async function runDoctor(): Promise<string> {
  const dir = fixtureMachine();
  try {
    let out = "";
    const io = { home: `${dir}/home`, cwd: `${dir}/project`, env: {}, platform: "darwin" as const };
    const code = await main({ ...io, argv: ["doctor", "--json"], stdout: { write: (s: string) => (out += s) }, stderr: { write: () => {} } });
    if (code !== 1) throw new Error(`doctor exited ${code}`); // the fixture has critical findings
    return out.replaceAll(`${dir}/home`, "/home/dev").replaceAll(`${dir}/project`, "/work/app");
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}
