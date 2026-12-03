import type {
  AiChatRequest,
  AiHealthResult,
  AiModelInfo,
  AiProviderId,
  AiStreamChunk,
  AppSettings
} from '../../../src/types/ipc.js';
import type { SecretStore } from '../secretService.js';
import { DeepSeekProvider } from './deepseekProvider.js';
import { MagpieProvider } from './magpieProvider.js';
import type { LLMProvider } from './provider.js';

export class AiService {
  private readonly secretStore: SecretStore;
  private readonly providers: Record<AiProviderId, LLMProvider>;
  private readonly activeControllers = new Map<string, AbortController>();

  constructor(secretStore: SecretStore) {
    this.secretStore = secretStore;
    this.providers = {
      deepseek: new DeepSeekProvider(),
      magpie: new MagpieProvider()
    };
  }

  private getProvider(providerId: AiProviderId): LLMProvider {
    return this.providers[providerId] ?? this.providers.deepseek;
  }

  async checkHealth(providerId: AiProviderId, settings: AppSettings): Promise<AiHealthResult> {
    const key = await this.secretStore.getSecret(providerId);
    return this.getProvider(providerId).checkHealth(settings, key);
  }

  async listModels(providerId: AiProviderId, settings: AppSettings): Promise<AiModelInfo[]> {
    const key = await this.secretStore.getSecret(providerId);
    return this.getProvider(providerId).listModels(settings, key);
  }

  async startStream(
    req: AiChatRequest,
    settings: AppSettings,
    onChunk: (chunk: AiStreamChunk) => void
  ): Promise<void> {
    const prev = this.activeControllers.get(req.requestId);
    if (prev) prev.abort();

    const controller = new AbortController();
    this.activeControllers.set(req.requestId, controller);

    try {
      const apiKey = await this.secretStore.getSecret(req.provider);
      await this.getProvider(req.provider).streamChat(
        req,
        settings,
        apiKey,
        onChunk,
        controller.signal
      );
      onChunk({ requestId: req.requestId, done: true });
    } catch (err) {
      if (controller.signal.aborted) {
        onChunk({ requestId: req.requestId, done: true });
      } else {
        onChunk({
          requestId: req.requestId,
          error: err instanceof Error ? err.message : String(err),
          done: true
        });
      }
    } finally {
      if (this.activeControllers.get(req.requestId) === controller) {
        this.activeControllers.delete(req.requestId);
      }
    }
  }

  abortStream(requestId: string): void {
    const ctrl = this.activeControllers.get(requestId);
    if (ctrl) {
      ctrl.abort();
      this.activeControllers.delete(requestId);
    }
  }
}
