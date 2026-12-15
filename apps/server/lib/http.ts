/**
 * Cross-site requests are refused: Origin must be the public URL, or name the Host the browser sent.
 * (request.url is not used: Next.js rewrites loopback hosts such as 127.0.0.1 to "localhost" in it.)
 */
export function sameOrigin(request: Request, publicUrl: string): boolean {
  const origin = request.headers.get("origin");
  if (origin === null) return true; // non-browser clients; SameSite=Strict still protects the cookie
  if (origin === new URL(publicUrl).origin) return true;
  try {
    return new URL(origin).host === request.headers.get("host");
  } catch {
    return false; // "null" or malformed
  }
}

/** Read at most `max` bytes of the body; null if it is longer. Works with or without Content-Length. */
export async function readLimited(request: Request, max: number): Promise<string | null> {
  if (!request.body) return "";
  const reader = request.body.getReader();
  const chunks: Uint8Array[] = [];
  let size = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    size += value.byteLength;
    if (size > max) {
      await reader.cancel();
      return null;
    }
    chunks.push(value);
  }
  return Buffer.concat(chunks).toString("utf8");
}
