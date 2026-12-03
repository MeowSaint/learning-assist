import fs from 'node:fs/promises';
import path from 'node:path';
import type {
  AiProviderId,
  AppSettings,
  AppSettingsPatch,
  DensityMode,
  EditorViewMode,
  HighlightColor,
  OfficeViewPreference,
  TexCompilerPreference,
  ThemeId
} from '../../src/types/ipc.js';

const VALID_THEMES = new Set<ThemeId>(['sky', 'paper', 'sage', 'obsidian', 'forest', 'indigo']);
const VALID_DENSITIES = new Set<DensityMode>(['compact', 'comfortable', 'spacious']);
const VALID_VIEW_MODES = new Set<EditorViewMode>(['source', 'split', 'preview']);
const VALID_HIGHLIGHTS = new Set<HighlightColor>(['yellow', 'green', 'blue', 'pink']);
const VALID_TEX_COMPILERS = new Set<TexCompilerPreference>([
  'auto',
  'latexmk',
  'xelatex',
  'tectonic',
  'pdflatex'
]);
const VALID_OFFICE_VIEWS = new Set<OfficeViewPreference>(['auto', 'fast', 'pdf']);
const VALID_AI_PROVIDERS = new Set<AiProviderId>(['deepseek', 'magpie']);

export const THEME_CANVAS_COLORS: Record<ThemeId, string> = {
  sky: '#eaf0f7',
  paper: '#f3ecdc',
  sage: '#dce9df',
  obsidian: '#0f141c',
  forest: '#101c17',
  indigo: '#131629'
};

export const DEFAULT_APP_SETTINGS: AppSettings = {
  appearance: {
    themeId: 'indigo',
    customCanvasColor: null,
    density: 'comfortable',
    fontSize: 14,
    defaultSplitEnabled: false
  },
  editor: {
    vimEnabled: true,
    defaultViewMode: 'split',
    autoSaveDelayMs: 650,
    wordWrap: true,
    lineNumbers: true,
    pasteImageFolder: 'assets'
  },
  reader: {
    defaultPdfScale: 1.25,
    defaultHighlightColor: 'yellow',
    pomodoroMinutes: 25
  },
  general: {
    restoreLastWorkspace: true,
    confirmBeforeDelete: false
  },
  toolchain: {
    texCompiler: 'auto',
    customTexBinDir: '',
    customSofficePath: '',
    officeDefaultView: 'auto'
  },
  ai: {
    activeProvider: 'deepseek',
    deepseekBaseUrl: 'https://api.deepseek.com',
    deepseekModel: 'deepseek-chat',
    magpieBaseUrl: 'http://127.0.0.1:3425/v1',
    magpieModel: '',
    temperature: 0.7,
    maxTokens: 4096,
    systemPrompt:
      '你是 learningAssist 内置的学术与深度学习助手。请使用清晰的结构化 Markdown 与 LaTeX 数学公式（$...$ / $$...$$）作答，注重推导严谨性与可落地建议。'
  },
  browser: {
    homeUrl: 'https://arxiv.org',
    downloadSubfolder: 'resources',
    clipsSubfolder: 'clips'
  }
};

function clamp(val: number, min: number, max: number, fallback: number): number {
  if (typeof val !== 'number' || Number.isNaN(val)) return fallback;
  return Math.min(max, Math.max(min, val));
}

export function sanitizeFolderName(raw: string | undefined, fallback = 'assets'): string {
  if (!raw) return fallback;
  const cleaned = raw
    .trim()
    .replace(/\\/g, '/')
    .split('/')
    .map((seg) => seg.trim())
    .filter((seg) => seg && seg !== '.' && seg !== '..' && !/[<>:"|?*]/.test(seg))
    .join('/');
  return cleaned || fallback;
}

export function mergeAppSettings(base: AppSettings, patch?: AppSettingsPatch | null): AppSettings {
  const appPatch = patch?.appearance ?? {};
  const edPatch = patch?.editor ?? {};
  const rdPatch = patch?.reader ?? {};
  const genPatch = patch?.general ?? {};
  const tcPatch = patch?.toolchain ?? {};
  const aiPatch = patch?.ai ?? {};
  const brPatch = patch?.browser ?? {};

  const themeId =
    appPatch.themeId && VALID_THEMES.has(appPatch.themeId)
      ? appPatch.themeId
      : base.appearance.themeId;

  const density =
    appPatch.density && VALID_DENSITIES.has(appPatch.density)
      ? appPatch.density
      : base.appearance.density;

  const customCanvasColor =
    appPatch.customCanvasColor === undefined
      ? base.appearance.customCanvasColor
      : typeof appPatch.customCanvasColor === 'string' && /^#[0-9a-fA-F]{6}$/.test(appPatch.customCanvasColor)
      ? appPatch.customCanvasColor
      : null;

  const defaultViewMode =
    edPatch.defaultViewMode && VALID_VIEW_MODES.has(edPatch.defaultViewMode)
      ? edPatch.defaultViewMode
      : base.editor.defaultViewMode;

  const defaultHighlightColor =
    rdPatch.defaultHighlightColor && VALID_HIGHLIGHTS.has(rdPatch.defaultHighlightColor)
      ? rdPatch.defaultHighlightColor
      : base.reader.defaultHighlightColor;

  return {
    appearance: {
      themeId,
      customCanvasColor,
      density,
      fontSize: Math.round(clamp(appPatch.fontSize ?? base.appearance.fontSize, 12, 20, 14)),
      defaultSplitEnabled:
        typeof appPatch.defaultSplitEnabled === 'boolean'
          ? appPatch.defaultSplitEnabled
          : base.appearance.defaultSplitEnabled
    },
    editor: {
      vimEnabled:
        typeof edPatch.vimEnabled === 'boolean' ? edPatch.vimEnabled : base.editor.vimEnabled,
      defaultViewMode,
      autoSaveDelayMs: Math.round(
        clamp(edPatch.autoSaveDelayMs ?? base.editor.autoSaveDelayMs, 0, 10000, 650)
      ),
      wordWrap: typeof edPatch.wordWrap === 'boolean' ? edPatch.wordWrap : base.editor.wordWrap,
      lineNumbers:
        typeof edPatch.lineNumbers === 'boolean' ? edPatch.lineNumbers : base.editor.lineNumbers,
      pasteImageFolder: sanitizeFolderName(
        edPatch.pasteImageFolder ?? base.editor.pasteImageFolder,
        'assets'
      )
    },
    reader: {
      defaultPdfScale: Number(
        clamp(rdPatch.defaultPdfScale ?? base.reader.defaultPdfScale, 0.6, 2.4, 1.25).toFixed(2)
      ),
      defaultHighlightColor,
      pomodoroMinutes: Math.round(
        clamp(rdPatch.pomodoroMinutes ?? base.reader.pomodoroMinutes, 5, 90, 25)
      )
    },
    general: {
      restoreLastWorkspace:
        typeof genPatch.restoreLastWorkspace === 'boolean'
          ? genPatch.restoreLastWorkspace
          : base.general.restoreLastWorkspace,
      confirmBeforeDelete:
        typeof genPatch.confirmBeforeDelete === 'boolean'
          ? genPatch.confirmBeforeDelete
          : base.general.confirmBeforeDelete
    },
    toolchain: {
      texCompiler:
        tcPatch.texCompiler && VALID_TEX_COMPILERS.has(tcPatch.texCompiler)
          ? tcPatch.texCompiler
          : base.toolchain.texCompiler,
      customTexBinDir:
        typeof tcPatch.customTexBinDir === 'string'
          ? tcPatch.customTexBinDir.trim()
          : base.toolchain.customTexBinDir,
      customSofficePath:
        typeof tcPatch.customSofficePath === 'string'
          ? tcPatch.customSofficePath.trim()
          : base.toolchain.customSofficePath,
      officeDefaultView:
        tcPatch.officeDefaultView && VALID_OFFICE_VIEWS.has(tcPatch.officeDefaultView)
          ? tcPatch.officeDefaultView
          : base.toolchain.officeDefaultView
    },
    ai: {
      activeProvider:
        aiPatch.activeProvider && VALID_AI_PROVIDERS.has(aiPatch.activeProvider)
          ? aiPatch.activeProvider
          : base.ai.activeProvider,
      deepseekBaseUrl:
        typeof aiPatch.deepseekBaseUrl === 'string' && aiPatch.deepseekBaseUrl.trim()
          ? aiPatch.deepseekBaseUrl.trim().replace(/\/+$/, '')
          : base.ai.deepseekBaseUrl,
      deepseekModel:
        typeof aiPatch.deepseekModel === 'string' && aiPatch.deepseekModel.trim()
          ? aiPatch.deepseekModel.trim()
          : base.ai.deepseekModel,
      magpieBaseUrl:
        typeof aiPatch.magpieBaseUrl === 'string' && aiPatch.magpieBaseUrl.trim()
          ? aiPatch.magpieBaseUrl.trim().replace(/\/+$/, '')
          : base.ai.magpieBaseUrl,
      magpieModel:
        typeof aiPatch.magpieModel === 'string' ? aiPatch.magpieModel.trim() : base.ai.magpieModel,
      temperature: Number(
        clamp(aiPatch.temperature ?? base.ai.temperature, 0, 2, 0.7).toFixed(2)
      ),
      maxTokens: Math.round(clamp(aiPatch.maxTokens ?? base.ai.maxTokens, 256, 32768, 4096)),
      systemPrompt:
        typeof aiPatch.systemPrompt === 'string' && aiPatch.systemPrompt.trim()
          ? aiPatch.systemPrompt
          : base.ai.systemPrompt
    },
    browser: {
      homeUrl:
        typeof brPatch.homeUrl === 'string' && /^https?:\/\//i.test(brPatch.homeUrl.trim())
          ? brPatch.homeUrl.trim()
          : base.browser.homeUrl,
      downloadSubfolder: sanitizeFolderName(
        brPatch.downloadSubfolder ?? base.browser.downloadSubfolder,
        'resources'
      ),
      clipsSubfolder: sanitizeFolderName(
        brPatch.clipsSubfolder ?? base.browser.clipsSubfolder,
        'clips'
      )
    }
  };
}

export async function loadAppSettings(filePath: string): Promise<AppSettings> {
  try {
    const raw = await fs.readFile(filePath, 'utf8');
    const parsed = JSON.parse(raw) as AppSettingsPatch;
    return mergeAppSettings(DEFAULT_APP_SETTINGS, parsed);
  } catch {
    return mergeAppSettings(DEFAULT_APP_SETTINGS);
  }
}

export async function saveAppSettings(filePath: string, settings: AppSettings): Promise<void> {
  await fs.mkdir(path.dirname(filePath), { recursive: true });
  await fs.writeFile(filePath, JSON.stringify(settings, null, 2), 'utf8');
}

export async function updateAppSettings(
  filePath: string,
  patch: AppSettingsPatch
): Promise<AppSettings> {
  const current = await loadAppSettings(filePath);
  const next = mergeAppSettings(current, patch);
  await saveAppSettings(filePath, next);
  return next;
}

export async function resetAppSettings(filePath: string): Promise<AppSettings> {
  const fresh = mergeAppSettings(DEFAULT_APP_SETTINGS);
  await saveAppSettings(filePath, fresh);
  return fresh;
}
