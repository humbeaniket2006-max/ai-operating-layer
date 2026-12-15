"use client";

/** Send a change to this server. An ended session goes to the login page with its notice. */
export async function send(url: string, init: RequestInit): Promise<{ status: number; body: Record<string, string> }> {
  try {
    const r = await fetch(url, init);
    if (r.status === 401) window.location.assign("/login?expired=1");
    return { status: r.status, body: r.status === 204 ? {} : ((await r.json()) as Record<string, string>) };
  } catch {
    return { status: 0, body: {} };
  }
}
