import fs from 'node:fs/promises';
import path from 'node:path';
import type {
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
