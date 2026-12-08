import { describe, expect, it, vi } from "vitest";
import type { WebSearchRequest } from "@/connectors/types";

vi.mock("server-only", () => ({}));
const { createWebSearch } = await import("./web-search");

type Body = { tools: { user_location?: { country: string }; allowed_domains?: string[]; blocked_domains?: string[] }[] };

const OK = {
  id: "msg_1",
  type: "message",
  role: "assistant",
  model: "claude-haiku-5-5",
  content: [{ type: "text", text: "[]", citations: null }],
  stop_reason: "end_turn",
  stop_sequence: null,
  usage: { input_tokens: 1000, output_tokens: 50, server_tool_use: { web_search_requests: 2 } },
};

const json = (status: number, body: unknown) =>
  new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json", "request-id": "req_test" } });

/** A fake Anthropic API that rejects some countries the way the real one does. */
function fakeApi(rejected: string[], otherError?: string) {
  const sent: Body[] = [];
  const fetchImpl = (async (_url: string, init: RequestInit) => {
    const body = JSON.parse(String(init.body)) as Body;
    sent.push(body);
    if (otherError) return json(400, { type: "error", error: { type: "invalid_request_error", message: otherError } });
    const country = body.tools[0].user_location?.country;
    if (country && rejected.includes(country)) {
      return json(400, { type: "error", error: { type: "invalid_request_error", message: `tools.0.web_search_20260318: Country code ${country} is not supported.` } });
    }
    return json(200, OK);
  }) as unknown as typeof fetch;
  const search = createWebSearch({ apiKey: "test-key", model: "claude-haiku-5-5", deadline: Date.now() + 60_000, onUsage: async () => {}, fetch: fetchImpl });
  return { sent, search };
}

const request = (country: string | null): WebSearchRequest => ({ system: "s", prompt: "p", maxSearches: 2, blockedDomains: ["linkedin.com"], country });

describe("web search location", () => {
  it("searches without a location when the provider doesn't cover the country, and remembers it", async () => {
    const { sent, search } = fakeApi(["SA"]);
    const first = await search(request("SA"));
    expect(sent.map((b) => b.tools[0].user_location?.country ?? null)).toEqual(["SA", null]);
    expect(first.droppedCountry).toBe("SA");
    expect(first.searches).toBe(2);

    const again = await search(request("SA"));
    expect(sent).toHaveLength(3); // no second rejected attempt
    expect(sent[2].tools[0].user_location).toBeUndefined();
    expect(again.droppedCountry).toBe("SA");
  });

  it("never sends the UAE as a location (the provider rejects it), and keeps supported ones", async () => {
    const { sent, search } = fakeApi(["AE"]);
    expect((await search(request("AE"))).droppedCountry).toBe("AE");
    const us = await search(request("US"));
    expect(us.droppedCountry).toBeNull();
    expect(sent.map((b) => b.tools[0].user_location?.country ?? null)).toEqual([null, "US"]);
  });

  it("sends either allowed or blocked sites, never both", async () => {
    const { sent, search } = fakeApi([]);
    await search({ ...request("US"), allowedDomains: ["indeed.com", "bayt.com"] });
    await search(request("US"));
    expect(sent[0].tools[0].allowed_domains).toEqual(["indeed.com", "bayt.com"]);
    expect(sent[0].tools[0].blocked_domains).toBeUndefined();
    expect(sent[1].tools[0].allowed_domains).toBeUndefined();
    expect(sent[1].tools[0].blocked_domains).toEqual(["linkedin.com"]);
  });

  it("does not hide other request errors", async () => {
    const { sent, search } = fakeApi([], "max_tokens: too large");
    await expect(search(request("US"))).rejects.toThrow(/Claude web search failed/);
    expect(sent).toHaveLength(1);
  });
});
