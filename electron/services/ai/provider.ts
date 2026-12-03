import type {
  AiChatRequest,
  AiHealthResult,
  AiModelInfo,
  AiProviderId,
  AiStreamChunk,
  AiUsage,
  AppSettings
} from '../../../src/types/ipc.js';

export interface LLMProvider {
  readonly id: AiProviderId;
  checkHealth(settings: AppSettings, apiKey: string): Promise<AiHealthResult>;
  listModels(settings: AppSettings, apiKey: string): Promise<AiModelInfo[]>;
  streamChat(
    req: AiChatRequest,
    settings: AppSettings,
    apiKey: string,
    onChunk: (chunk: AiStreamChunk) => void,
    signal: AbortSignal
  ): Promise<void>;
}

export function normalizeBaseUrl(raw: string | undefined, fallback: string): string {
  const val = (raw ?? '').trim().replace(/\/+$/, '');
  return val || fallback.replace(/\/+$/, '');
}

export function buildModelsUrl(baseUrl: string): string {
  const clean = baseUrl.replace(/\/+$/, '');
  return /\/v1$/i.test(clean) ? `${clean}/models` : `${clean}/v1/models`;
}

export function buildChatCompletionsUrl(baseUrl: string): string {
  const clean = baseUrl.replace(/\/+$/, '');
  return /\/v1$/i.test(clean) ? `${clean}/chat/completions` : `${clean}/v1/chat/completions`;
}

export function isReasoningModelId(modelId: string): boolean {
  return /reasoner|deepseek-r1|thinking|\bo[134]\b/i.test(modelId);
}

/**
 * Estimate reference CNY cost for DeepSeek API usage.
 * Rates per 1M tokens (CNY):
 * - deepseek-reasoner: cache hit 1, cache miss 4, output 16
 * - deepseek-chat:     cache hit 0.5, cache miss 2, output 8
 */
export function estimateDeepSeekCostCny(model: string, usage: AiUsage): number {
  const isReasoner = /reasoner|r1/i.test(model);
  const hitRate = isReasoner ? 1 : 0.5;
  const missRate = isReasoner ? 4 : 2;
  const outRate = isReasoner ? 16 : 8;

  const hit = usage.cacheHitTokens ?? 0;
  const miss = usage.cacheMissTokens ?? Math.max(0, usage.promptTokens - hit);
  const cost =
    (hit * hitRate + miss * missRate + usage.completionTokens * outRate) / 1_000_000;
  return Number(cost.toFixed(6));
}

export async function extractHttpError(resp: Response): Promise<string> {
  const text = await resp.text().catch(() => '');
  if (!text) return `HTTP ${resp.status} ${resp.statusText}`;
  try {
    const parsed = JSON.parse(text) as { error?: { message?: string }; message?: string };
    const msg = parsed?.error?.message ?? parsed?.message;
    if (msg) return `HTTP ${resp.status}: ${msg}`;
  } catch {
    // non-json error body
  }
  return `HTTP ${resp.status}: ${text.slice(0, 200)}`;
}

export interface ParsedSseDelta {
  content?: string;
  reasoning?: string;
  usage?: AiUsage;
  model?: string;
}

export async function parseOpenAiSseStream(
  body: ReadableStream<Uint8Array>,
  onDelta: (delta: ParsedSseDelta) => void,
  signal?: AbortSignal
): Promise<void> {
  const reader = body.getReader();
  const decoder = new TextDecoder('utf-8');
  let buffer = '';

  const processLine = (rawLine: string): boolean => {
    const line = rawLine.trim();
    if (!line || line.startsWith(':')) return false;
    if (!line.startsWith('data:')) return false;

    const payload = line.slice(5).trim();
    if (!payload) return false;
    if (payload === '[DONE]') return true;

    try {
      const json = JSON.parse(payload) as {
        model?: string;
        choices?: Array<{
          delta?: {
            content?: string | null;
            reasoning_content?: string | null;
            reasoning?: string | null;
          };
        }>;
        usage?: {
          prompt_tokens?: number;
          completion_tokens?: number;
          total_tokens?: number;
          prompt_cache_hit_tokens?: number;
          prompt_cache_miss_tokens?: number;
          prompt_tokens_details?: { cached_tokens?: number };
        };
      };

      const choiceDelta = json.choices?.[0]?.delta;
      const content = choiceDelta?.content ?? undefined;
      const reasoning =
        choiceDelta?.reasoning_content ?? choiceDelta?.reasoning ?? undefined;

      let usage: AiUsage | undefined;
      if (json.usage) {
        const promptTokens = json.usage.prompt_tokens ?? 0;
        const completionTokens = json.usage.completion_tokens ?? 0;
        const totalTokens = json.usage.total_tokens ?? promptTokens + completionTokens;
        const hit =
          json.usage.prompt_cache_hit_tokens ??
          json.usage.prompt_tokens_details?.cached_tokens;
        const miss =
          json.usage.prompt_cache_miss_tokens ??
          (hit !== undefined ? Math.max(0, promptTokens - hit) : undefined);

        usage = {
          promptTokens,
          completionTokens,
          totalTokens,
          cacheHitTokens: hit,
          cacheMissTokens: miss
        };
      }

      if (content || reasoning || usage || json.model) {
        onDelta({
          content: content || undefined,
          reasoning: reasoning || undefined,
          usage,
          model: json.model
        });
      }
    } catch {
      // Ignore malformed SSE JSON fragments
    }
    return false;
  };

  try {
    while (true) {
      if (signal?.aborted) break;
      const { value, done } = await reader.read();
      if (done) break;
      buffer += decoder.decode(value, { stream: true });

      let nlIdx = buffer.indexOf('\n');
      while (nlIdx !== -1) {
        const line = buffer.slice(0, nlIdx);
        buffer = buffer.slice(nlIdx + 1);
        if (processLine(line)) return;
        nlIdx = buffer.indexOf('\n');
      }
    }

    buffer += decoder.decode();
    if (buffer.trim()) {
      for (const rem of buffer.split('\n')) {
        if (processLine(rem)) return;
      }
    }
  } finally {
    reader.releaseLock();
  }
}
