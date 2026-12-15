export interface Call {
  provider: string;
  url: URL;
  headers: Record<string, string>;
  redirect?: string;
}
type Fail = { status: number; headers?: Record<string, string> } | { costs: string };
export function mockFetch(status?: { anthropic?: Fail; openai?: Fail }, calls?: Call[]): typeof fetch;
