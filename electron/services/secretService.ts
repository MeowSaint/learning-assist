import crypto from 'node:crypto';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import type { AiProviderId, AiSecretStatus } from '../../src/types/ipc.js';

export interface CryptoAdapter {
  isEncryptionAvailable: () => boolean;
  encryptString: (plainText: string) => Buffer;
  decryptString: (encrypted: Buffer) => string;
}

interface StoredSecretRecord {
  backend: 'safeStorage' | 'fallback';
  value: string;
}

type SecretMap = Partial<Record<AiProviderId, StoredSecretRecord>>;

function maskSecret(raw: string): string {
  if (!raw) return '';
  if (raw.length <= 6) return '••••••';
  return `${raw.slice(0, 3)}••••${raw.slice(-4)}`;
}

export class SecretStore {
  private readonly filePath: string;
  private readonly adapter?: CryptoAdapter;

  constructor(filePath: string, adapter?: CryptoAdapter) {
    this.filePath = filePath;
    this.adapter = adapter;
  }

  private isSafeStorageReady(): boolean {
    try {
      return Boolean(this.adapter && this.adapter.isEncryptionAvailable());
    } catch {
      return false;
    }
  }

  private getFallbackKey(): Buffer {
    const seed = `${os.hostname()}|${os.userInfo().username}|${path.dirname(this.filePath)}`;
    return crypto.scryptSync(seed, 'learningAssist-secret-salt-v1', 32);
  }

  private encryptFallback(plain: string): string {
    const iv = crypto.randomBytes(12);
    const cipher = crypto.createCipheriv('aes-256-gcm', this.getFallbackKey(), iv);
    const enc = Buffer.concat([cipher.update(plain, 'utf8'), cipher.final()]);
    const tag = cipher.getAuthTag();
    return `${iv.toString('hex')}:${tag.toString('hex')}:${enc.toString('hex')}`;
  }

  private decryptFallback(payload: string): string {
    const [ivHex, tagHex, dataHex] = payload.split(':');
    if (!ivHex || !tagHex || !dataHex) return '';
    const decipher = crypto.createDecipheriv(
      'aes-256-gcm',
      this.getFallbackKey(),
      Buffer.from(ivHex, 'hex')
    );
    decipher.setAuthTag(Buffer.from(tagHex, 'hex'));
    const dec = Buffer.concat([
      decipher.update(Buffer.from(dataHex, 'hex')),
      decipher.final()
    ]);
    return dec.toString('utf8');
  }

  private async readMap(): Promise<SecretMap> {
    try {
      const raw = await fs.readFile(this.filePath, 'utf8');
      const parsed = JSON.parse(raw) as SecretMap;
      return parsed && typeof parsed === 'object' ? parsed : {};
    } catch {
      return {};
    }
  }

  private async writeMap(map: SecretMap): Promise<void> {
    await fs.mkdir(path.dirname(this.filePath), { recursive: true });
    await fs.writeFile(this.filePath, JSON.stringify(map, null, 2), 'utf8');
  }

  async getSecret(provider: AiProviderId): Promise<string> {
    const map = await this.readMap();
    const rec = map[provider];
    if (!rec) return '';
    try {
      if (rec.backend === 'safeStorage') {
        if (!this.isSafeStorageReady() || !this.adapter) return '';
        return this.adapter.decryptString(Buffer.from(rec.value, 'base64'));
      }
      return this.decryptFallback(rec.value);
    } catch {
      return '';
    }
  }

  async setSecret(provider: AiProviderId, plainText: string): Promise<AiSecretStatus> {
    const map = await this.readMap();
    const trimmed = plainText.trim();
    if (!trimmed) {
      delete map[provider];
    } else if (this.isSafeStorageReady() && this.adapter) {
      const buf = this.adapter.encryptString(trimmed);
      map[provider] = {
        backend: 'safeStorage',
        value: buf.toString('base64')
      };
    } else {
      map[provider] = {
        backend: 'fallback',
        value: this.encryptFallback(trimmed)
      };
    }
    await this.writeMap(map);
    return this.getStatus();
  }

  async getStatus(): Promise<AiSecretStatus> {
    const [ds, mp] = await Promise.all([this.getSecret('deepseek'), this.getSecret('magpie')]);
    return {
      deepseekHasKey: Boolean(ds),
      deepseekMasked: maskSecret(ds),
      magpieHasKey: Boolean(mp),
      magpieMasked: maskSecret(mp),
      encryptionBackend: this.isSafeStorageReady() ? 'safeStorage' : 'fallback'
    };
  }
}
