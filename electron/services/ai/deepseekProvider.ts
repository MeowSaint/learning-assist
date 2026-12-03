import type {
  AiChatRequest,
  AiHealthResult,
  AiModelInfo,
  AiStreamChunk,
  AppSettings
} from '../../../src/types/ipc.js';
import {
  buildChatCompletionsUrl,
  buildModelsUrl,
  estimateDeepSeekCostCny,
  extractHttpError,
  isReasoningModelId,
  normalizeBaseUrl,
  parseOpenAiSseStream,
  type LLMProvider
} from './provider.js';

const DEFAULT_DEEPSEEK_MODELS: AiModelInfo[] = [
  {
    id: 'deepseek-chat',
    name: 'DeepSeek Chat (V3 · 通用问答)',
    provider: 'deepseek',
    supportsReasoning: false
  },
  {
    id: 'deepseek-reasoner',
    name: 'DeepSeek Reasoner (R1 · 深度推理)',
    provider: 'deepseek',
    supportsReasoning: true
  }
];

export class DeepSeekProvider implements LLMProvider {
  readonly id = 'deepseek' as const;

  async checkHealth(settings: AppSettings, apiKey: string): Promise<AiHealthResult> {
    const baseUrl = normalizeBaseUrl(settings.ai.deepseekBaseUrl, 'https://api.deepseek.com');
    const started = Date.now();
    if (!apiKey.trim()) {
      return {
        ok: false,
        provider: 'deepseek',
        endpoint: baseUrl,
        latencyMs: 0,
        error: '未配置 DeepSeek API Key，请先在「软件设置 -> AI 通道」保存密钥'
      };
    }

    const ctrl = new AbortController();
    const timer = setTimeout(() => ctrl.abort(), 6000);
    try {
      const resp = await fetch(buildModelsUrl(baseUrl), {
        headers: { Authorization: `Bearer ${apiKey.trim()}` },
        signal: ctrl.signal
      });
      const latencyMs = Date.now() - started;
      if (!resp.ok) {
        return {
          ok: false,
          provider: 'deepseek',
          endpoint: baseUrl,
          latencyMs,
          error: await extractHttpError(resp)
        };
      }
      const data = (await resp.json().catch(() => ({}))) as { data?: Array<{ id: string }> };
      return {
        ok: true,
        provider: 'deepseek',
        endpoint: baseUrl,
        latencyMs,
        modelsCount: Array.isArray(data.data) ? data.data.length : DEFAULT_DEEPSEEK_MODELS.length
      };
    } catch (err) {
      return {
        ok: false,
        provider: 'deepseek',
        endpoint: baseUrl,
        latencyMs: Date.now() - started,
        error: err instanceof Error ? err.message : String(err)
      };
    } finally {
      clearTimeout(timer);
    }
  }

  async listModels(settings: AppSettings, apiKey: string): Promise<AiModelInfo[]> {
    const baseUrl = normalizeBaseUrl(settings.ai.deepseekBaseUrl, 'https://api.deepseek.com');
    if (!apiKey.trim()) return DEFAULT_DEEPSEEK_MODELS;

    const ctrl = new AbortController();
    const timer = setTimeout(() => ctrl.abort(), 5000);
    try {
      const resp = await fetch(buildModelsUrl(baseUrl), {
        headers: { Authorization: `Bearer ${apiKey.trim()}` },
        signal: ctrl.signal
      });
      if (!resp.ok) return DEFAULT_DEEPSEEK_MODELS;
      const json = (await resp.json()) as { data?: Array<{ id: string }> };
      const remote = Array.isArray(json.data) ? json.data : [];
      if (remote.length === 0) return DEFAULT_DEEPSEEK_MODELS;

      const known = new Map(DEFAULT_DEEPSEEK_MODELS.map((m) => [m.id, m]));
      for (const item of remote) {
        if (!item?.id) continue;
        if (!known.has(item.id)) {
          known.set(item.id, {
            id: item.id,
            name: item.id,
            provider: 'deepseek',
            supportsReasoning: isReasoningModelId(item.id)
          });
        }
      }
      return Array.from(known.values());
    } catch {
      return DEFAULT_DEEPSEEK_MODELS;
    } finally {
      clearTimeout(timer);
    }
  }

  async streamChat(
    req: AiChatRequest,
    settings: AppSettings,
    apiKey: string,
    onChunk: (chunk: AiStreamChunk) => void,
    signal: AbortSignal
  ): Promise<void> {
    if (!apiKey.trim()) {
      throw new Error('未配置 DeepSeek API Key，请先前往设置保存密钥');
    }

    const baseUrl = normalizeBaseUrl(settings.ai.deepseekBaseUrl, 'https://api.deepseek.com');
    const model = req.model.trim() || settings.ai.deepseekModel || 'deepseek-chat';
    const isReasoner = isReasoningModelId(model);

    const payload: Record<string, unknown> = {
      model,
      messages: req.messages,
      stream: true,
      stream_options: { include_usage: true },
      max_tokens: req.maxTokens ?? settings.ai.maxTokens
    };
    if (!isReasoner) {
      payload.temperature = req.temperature ?? settings.ai.temperature;
    }

    const resp = await fetch(buildChatCompletionsUrl(baseUrl), {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${apiKey.trim()}`
      },
      body: JSON.stringify(payload),
      signal
    });

    if (!resp.ok) {
      throw new Error(await extractHttpError(resp));
    }
    if (!resp.body) {
      throw new Error('DeepSeek 响应流为空');
    }

    await parseOpenAiSseStream(
      resp.body,
      (delta) => {
        const usage = delta.usage
          ? {
              ...delta.usage,
              estimatedCostCny: estimateDeepSeekCostCny(delta.model ?? model, delta.usage)
            }
          : undefined;
        onChunk({
          requestId: req.requestId,
          deltaContent: delta.content,
          deltaReasoning: delta.reasoning,
          usage,
          model: delta.model ?? model
        });
      },
      signal
    );
  }
}
