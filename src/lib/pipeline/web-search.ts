import "server-only";
import Anthropic from "@anthropic-ai/sdk";
import { estimateCostUsd, WEB_SEARCH_USD_PER_SEARCH } from "@/config/ai";
import { ConnectorConfigError, type WebSearchBlock, type WebSearchRequest, type WebSearchResponse } from "@/connectors/types";
import type { AiUsage } from "./classify-ai";

export type WebSearchUsage = AiUsage & { searches: number };

/**
 * Claude + Anthropic's server-side web_search tool. Searches run on Anthropic's servers; this only
 * sends the prompt and reads back the result blocks, citations and usage. `allowed_callers: direct`
 * keeps results as plain web_search_tool_result blocks so every returned URL can be checked.
 */
export function createWebSearch(options: {
  apiKey: string;
  model: string;
  deadline: number;
  onUsage: (usage: WebSearchUsage) => Promise<void>;
}): (request: WebSearchRequest) => Promise<WebSearchResponse> {
  return async (request) => {
    const client = new Anthropic({ apiKey: options.apiKey, maxRetries: 0 });
    const messages: Anthropic.MessageParam[] = [{ role: "user", content: request.prompt }];
    const tool = {
      type: "web_search_20260318" as const,
      name: "web_search" as const,
      max_uses: request.maxSearches,
      blocked_domains: request.blockedDomains,
      allowed_callers: ["direct" as const],
      ...(request.country ? { user_location: { type: "approximate" as const, country: request.country } } : {}),
    };

    const blocks: WebSearchBlock[] = [];
    const total: WebSearchUsage = {
      model: options.model,
      inputTokens: 0,
      outputTokens: 0,
      cacheReadTokens: 0,
      cacheWriteTokens: 0,
      costUsd: 0,
      searches: 0,
    };
    let stopReason: string | null = null;

    try {
      // A long server-side search loop can pause; resume it (at most twice) with the same messages.
      for (let round = 0; round < 3; round++) {
        const timeout = options.deadline - Date.now() - 1_500;
        if (timeout < 5_000) break;
        const response = await client.messages.create(
          {
            model: options.model,
            max_tokens: 4096,
            system: request.system,
            messages,
            tools: [tool],
            output_config: { effort: "low" },
          },
          { timeout },
        );

        const u = response.usage;
        const searches = u.server_tool_use?.web_search_requests ?? 0;
        total.inputTokens += u.input_tokens + (u.cache_read_input_tokens ?? 0) + (u.cache_creation_input_tokens ?? 0);
        total.outputTokens += u.output_tokens;
        total.cacheReadTokens += u.cache_read_input_tokens ?? 0;
        total.cacheWriteTokens += u.cache_creation_input_tokens ?? 0;
        total.searches += searches;
        total.costUsd +=
          estimateCostUsd(options.model, u.input_tokens, u.output_tokens) +
          estimateCostUsd(options.model, (u.cache_read_input_tokens ?? 0) * 0.1, 0) +
          estimateCostUsd(options.model, (u.cache_creation_input_tokens ?? 0) * 1.25, 0) +
          searches * WEB_SEARCH_USD_PER_SEARCH;

        for (const block of response.content) {
          if (block.type === "web_search_tool_result" && Array.isArray(block.content)) {
            blocks.push({
              type: "results",
              results: block.content.map((r) => ({ url: r.url, title: r.title, pageAge: r.page_age ?? null })),
            });
          } else if (block.type === "text") {
            blocks.push({
              type: "text",
              text: block.text,
              citations: (block.citations ?? []).flatMap((c) =>
                c.type === "web_search_result_location" ? [{ url: c.url, title: c.title ?? null, citedText: c.cited_text }] : [],
              ),
            });
          }
        }

        stopReason = response.stop_reason;
        if (response.stop_reason !== "pause_turn") break;
        messages.push({ role: "assistant", content: response.content });
      }
    } catch (err) {
      if (err instanceof Anthropic.AuthenticationError || err instanceof Anthropic.PermissionDeniedError) {
        throw new ConnectorConfigError("Anthropic rejected the API key (check ANTHROPIC_API_KEY in Vercel).");
      }
      if (err instanceof Anthropic.APIError) throw new Error(`Claude web search failed: ${err.message}`);
      throw err;
    } finally {
      if (total.inputTokens || total.searches) await options.onUsage(total);
    }

    return { blocks, searches: total.searches, costUsd: total.costUsd, stopReason };
  };
}
