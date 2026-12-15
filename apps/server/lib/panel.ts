import { randomBytes } from "node:crypto";
import { within } from "./db";

export type Loaded<T> = { data: T; requestId?: undefined } | { data?: undefined; requestId: string };

/** Load one panel's data. A failure stays inside that panel: ORG-UI-500 with a request ID that is also in the log. */
export async function panel<T>(name: string, work: Promise<T>): Promise<Loaded<T>> {
  try {
    return { data: await within(work, 5000) };
  } catch (err) {
    const requestId = `req_${randomBytes(3).toString("hex")}`;
    console.error(`ORG-UI-500 ${requestId} ${name} panel failed (${(err as { code?: string }).code ?? (err as Error).name})`);
    return { requestId };
  }
}
