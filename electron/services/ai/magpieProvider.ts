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
  extractHttpError,
  isReasoningModelId,
  normalizeBaseUrl,
  parseOpenAiSseStream,
  type LLMProvider
} from './provider.js';

export class MagpieProvider implements LLMProvider {
  readonly id = 'magpie' as const;

  private buildHeaders(apiKey: string, extra?: Record<string, string>): Record<string, string> {
    const headers: Record<string, string> = { ...(extra ?? {}) };
    if (apiKey.trim()) {
      headers.Authorization = `Bearer ${apiKey.trim()}`;
    }
    return headers;
  }

  async checkHealth(settings: AppSettings, apiKey: string): Promise<AiHealthResult> {
    const baseUrl = normalizeBaseUrl(settings.ai.magpieBaseUrl, 'http://127.0.0.1:3425/v1');
    const started = Date.now();
    const ctrl = new AbortController();
    const timer = setTimeout(() => ctrl.abort(), 3500);

    try {
      const resp = await fetch(buildModelsUrl(baseUrl), {
        headers: this.buildHeaders(apiKey),
        signal: ctrl.signal
      });
      const latencyMs = Date.now() - started;
      if (!resp.ok) {
        return {
          ok: false,
          provider: 'magpie',
          endpoint: baseUrl,
          latencyMs,
          error: await extractHttpError(resp)
        };
      }
      const data = (await resp.json().catch(() => ({}))) as { data?: Array<{ id: string }> };
      return {
        ok: true,
        provider: 'magpie',
        endpoint: baseUrl,
        latencyMs,
        modelsCount: Array.isArray(data.data) ? data.data.length : 0
      };
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      return {
        ok: false,
        provider: 'magpie',
        endpoint: baseUrl,
        latencyMs: Date.now() - started,
        error: `Magpie 本地网关未连接 (${baseUrl})：${msg}`
      };
    } finally {
      clearTimeout(timer);
    }
  }

  async listModels(settings: AppSettings, apiKey: string): Promise<AiModelInfo[]> {
    const baseUrl = normalizeBaseUrl(settings.ai.magpieBaseUrl, 'http://127.0.0.1:3425/v1');
    const ctrl = new AbortController();
    const timer = setTimeout(() => ctrl.abort(), 4500);

    try {
      const resp = await fetch(buildModelsUrl(baseUrl), {
        headers: this.buildHeaders(apiKey),
        signal: ctrl.signal
      });
      if (!resp.ok) {
        throw new Error(await extractHttpError(resp));
      }
      const json = (await resp.json()) as { data?: Array<{ id: string; owned_by?: string }> };
      const rows = Array.isArray(json.data) ? json.data : [];
      const seen = new Set<string>();
      const models: AiModelInfo[] = [];
      for (const item of rows) {
        if (!item?.id || seen.has(item.id)) continue;
        seen.add(item.id);
        models.push({
          id: item.id,
          name: item.owned_by ? `${item.id} (${item.owned_by})` : item.id,
          provider: 'magpie',
          supportsReasoning: isReasoningModelId(item.id)
        });
      }
      models.sort((a, b) => a.id.localeCompare(b.id));
      return models;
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
    const baseUrl = normalizeBaseUrl(settings.ai.magpieBaseUrl, 'http://127.0.0.1:3425/v1');
    const model = req.model.trim() || settings.ai.magpieModel.trim();
    if (!model) {
      throw new Error('请先拉取并选择一个 Magpie 模型或路由组');
    }

    const payload: Record<string, unknown> = {
      model,
      messages: req.messages,
      stream: true,
      stream_options: { include_usage: true },
      max_tokens: req.maxTokens ?? settings.ai.maxTokens
    };
    if (!isReasoningModelId(model)) {
      payload.temperature = req.temperature ?? settings.ai.temperature;
    }

    const resp = await fetch(buildChatCompletionsUrl(baseUrl), {
      method: 'POST',
      headers: this.buildHeaders(apiKey, { 'Content-Type': 'application/json' }),
      body: JSON.stringify(payload),
      signal
    });

    if (!resp.ok) {
      throw new Error(await extractHttpError(resp));
    }
    if (!resp.body) {
      throw new Error('Magpie 网关返回空响应流');
    }

    await parseOpenAiSseStream(
      resp.body,
      (delta) => {
        onChunk({
          requestId: req.requestId,
          deltaContent: delta.content,
          deltaReasoning: delta.reasoning,
          usage: delta.usage,
          model: delta.model ?? model
        });
      },
      signal
    );
  }
}
