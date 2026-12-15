import { gemini } from "@/lib/enterprise/gemini";

export type Provider = "gemini" | "anthropic" | "mock";

export interface LlmInput {
  system: string;
  user: string;
  maxTokens?: number;
  jsonOnly?: boolean;
  mockOutput: string;
  mcpServers?: McpServer[];
  cacheSystem?: boolean;
  model?: "sonnet" | "haiku" | "haiku5" | "opus";
  effort?: "low" | "medium" | "high";
  webSearch?: number;
  timeoutMs?: number;
}

export interface LlmOutput {
  text: string;
  provider: Provider;
  model: string;
  isLive: boolean;
  inputTokens: number;
  outputTokens: number;
  error?: string;
}

interface McpServer {
  type: "url";
  url: string;
  name: string;
  authorization_token?: string;
}

const MODEL_IDS: Record<NonNullable<LlmInput["model"]>, string> = {
  sonnet: "claude-sonnet-4-6",
  haiku: "claude-haiku-4-5-20251001",
  haiku5: "claude-haiku-5-5",
  opus: "claude-opus-4-7",
};
const DEFAULT_MODEL: NonNullable<LlmInput["model"]> = "sonnet";
const GEMINI_MODELS: Record<NonNullable<LlmInput["model"]>, string> = {
  sonnet: "gemini-3.8-flash",
  opus: "gemini-3.8-flash",
  haiku: "gemini-3.5-flash",
  haiku5: "gemini-3.5-flash-lite",
};

function envKey(name: string): string {
  const v = process.env[name];
  return v ? v.trim() : "";
}

export function detectProvider(): Provider {
  if (envKey("GEMINI_API_KEY") || envKey("GEMINI_API_KEY_FREE")) return "gemini";
  if (envKey("ANTHROPIC_API_KEY")) return "anthropic";
  return "mock";
}

export function isLlmLive(): boolean {
  return detectProvider() !== "mock";
}

export async function llm(input: LlmInput): Promise<LlmOutput> {
  const provider: Provider = input.model === "haiku5" && envKey("ANTHROPIC_API_KEY") ? "anthropic" : detectProvider();
  const maxTokens = input.maxTokens ?? 1500;
  const userPrompt = input.jsonOnly
    ? `${input.user}\n\nReturn ONLY valid JSON. No prose, no markdown fences.`
    : input.user;

  if (provider === "mock") {
    return {
      text: input.mockOutput,
      provider: "mock",
      model: "mock",
      isLive: false,
      inputTokens: 0,
      outputTokens: estimateTokens(input.mockOutput),
    };
  }

  if (provider === "gemini") {
    const model = GEMINI_MODELS[input.model || DEFAULT_MODEL];
    const out = await gemini({ system: input.system, user: userPrompt, maxTokens, model, search: !!input.webSearch, json: input.jsonOnly, timeoutMs: input.timeoutMs });
    if (out.error) return { text: input.mockOutput, provider: "gemini", model, isLive: false, inputTokens: 0, outputTokens: 0, error: out.error };
    return { text: out.text, provider: "gemini", model: out.model, isLive: true, inputTokens: out.inputTokens, outputTokens: out.outputTokens };
  }

  try {
    return await callAnthropic(input, userPrompt, maxTokens);
  } catch (err) {
    return {
      text: input.mockOutput,
      provider: "anthropic",
      model: MODEL_IDS[input.model || DEFAULT_MODEL],
      isLive: false,
      inputTokens: 0,
      outputTokens: 0,
      error: err instanceof Error ? err.message : "unknown",
    };
  }
}

async function callAnthropic(input: LlmInput, userPrompt: string, maxTokens: number): Promise<LlmOutput> {
  const modelKey = input.model || DEFAULT_MODEL;
  const modelId = MODEL_IDS[modelKey];

  const systemBlock: Array<Record<string, unknown>> = [{ type: "text", text: input.system }];
  if (input.cacheSystem && input.system.length > 1024) {
    systemBlock[0].cache_control = { type: "ephemeral" };
  }

  const body: Record<string, unknown> = {
    model: modelId,
    max_tokens: maxTokens,
    system: systemBlock,
    messages: [{ role: "user", content: userPrompt }],
  };
  if (input.effort) body.output_config = { effort: input.effort };
  if (input.mcpServers && input.mcpServers.length > 0) {
    body.mcp_servers = input.mcpServers;
  }
  if (input.webSearch) {
    body.tools = [{ type: "web_search_20250305", name: "web_search", max_uses: input.webSearch }];
  }

  const res = await fetch("https://api.anthropic.com/v1/messages", {
    signal: AbortSignal.timeout(input.timeoutMs ?? 180_000),
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      "x-api-key": envKey("ANTHROPIC_API_KEY"),
      "anthropic-version": "2023-06-01",
      "anthropic-beta": "mcp-client-2025-04-04,prompt-caching-2024-07-31",
    },
    body: JSON.stringify(body),
  });
  if (!res.ok) throw new Error(`anthropic ${res.status}: ${(await res.text()).slice(0, 200)}`);
  type Msg = {
    content?: Array<{ type: string; text?: string }>;
    usage?: { input_tokens?: number; output_tokens?: number; cache_creation_input_tokens?: number; cache_read_input_tokens?: number };
    model?: string;
  };
  const data = (await res.json()) as Msg;
  const text = (data.content || []).filter((c) => c.type === "text").map((c) => c.text || "").join("\n\n");
  const cacheRead = data.usage?.cache_read_input_tokens ?? 0;
  const cacheCreate = data.usage?.cache_creation_input_tokens ?? 0;
  const baseIn = data.usage?.input_tokens ?? 0;
  return {
    text,
    provider: "anthropic",
    model: data.model || modelId,
    isLive: true,
    inputTokens: baseIn + cacheRead + cacheCreate,
    outputTokens: data.usage?.output_tokens ?? 0,
  };
}

export function estimateTokens(s: string): number {
  return Math.ceil(s.length / 4);
}

export function extractJson<T>(text: string, fallback: T): T {
  if (!text) return fallback;
  const stripped = text.replace(/```json\s*/gi, "").replace(/```/g, "").trim();
  const start = stripped.indexOf("{");
  const end = stripped.lastIndexOf("}");
  if (start < 0 || end <= start) return fallback;
  try {
    return JSON.parse(stripped.slice(start, end + 1)) as T;
  } catch {
    return fallback;
  }
}
