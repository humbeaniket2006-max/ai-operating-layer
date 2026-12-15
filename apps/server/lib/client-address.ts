import { subscribe } from "node:diagnostics_channel";
import type { IncomingMessage } from "node:http";

/**
 * Without a trusted proxy anyone can send X-Forwarded-For, so it is replaced with the address of the
 * connection. Route handlers can't see the socket; Node publishes every request on this channel before
 * the server handles it.
 */
export function ignoreForwardedFor(): void {
  subscribe("http.server.request.start", (message) => {
    const { request } = message as { request: IncomingMessage };
    request.headers["x-forwarded-for"] = request.socket.remoteAddress ?? "unknown";
  });
}
