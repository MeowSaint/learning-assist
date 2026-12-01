import type { ThemeId } from '../types/ipc';

export interface ThemePalette {
  id: ThemeId;
  name: string;
  swatchColor: string;
  isDark: boolean;
  canvas: string;
  surface: string;
  surfaceAlt: string;
  surfaceHover: string;
  text: string;
  textMuted: string;
  textSoft: string;
  border: string;
  borderStrong: string;
  accent: string;
  accentSoft: string;
  accentGlow: string;
  shadow: string;
}

export const THEMES: Record<ThemeId, ThemePalette> = {
  sky: {
    id: 'sky',
    name: '晴空微蓝',
    swatchColor: '#dbeafe',
    isDark: false,
    canvas: '#eaf0f7',
    surface: '#ffffff',
    surfaceAlt: '#f5f8fc',
    surfaceHover: '#edf2fa',
    text: '#182230',
    textMuted: '#5a6a80',
    textSoft: '#8594a8',
    border: 'rgba(24,34,48,0.09)',
    borderStrong: 'rgba(24,34,48,0.16)',
    accent: '#2563eb',
    accentSoft: 'rgba(37,99,235,0.12)',
    accentGlow: 'rgba(37,99,235,0.32)',
    shadow: '0 4px 16px rgba(15,23,42,0.05), 0 1px 3px rgba(15,23,42,0.04)'
  },
  paper: {
    id: 'paper',
    name: '羊皮纸护眼',
    swatchColor: '#f3e5c8',
    isDark: false,
    canvas: '#f3ecdc',
    surface: '#fcf9f2',
    surfaceAlt: '#f6f0e3',
    surfaceHover: '#efe6d4',
    text: '#2c251c',
    textMuted: '#6a5d4d',
    textSoft: '#978977',
    border: 'rgba(65,50,30,0.11)',
    borderStrong: 'rgba(65,50,30,0.2)',
    accent: '#b45309',
    accentSoft: 'rgba(180,83,9,0.12)',
    accentGlow: 'rgba(180,83,9,0.28)',
    shadow: '0 4px 16px rgba(65,50,30,0.06), 0 1px 3px rgba(65,50,30,0.04)'
  },
  sage: {
    id: 'sage',
    name: '豆沙护眼绿',
    swatchColor: '#cde5d2',
    isDark: false,
    canvas: '#dce9df',
    surface: '#f7fbf8',
    surfaceAlt: '#edf5ef',
    surfaceHover: '#e2efe5',
    text: '#17291f',
    textMuted: '#4c6757',
    textSoft: '#7a9485',
    border: 'rgba(23,41,31,0.10)',
    borderStrong: 'rgba(23,41,31,0.18)',
    accent: '#0f766e',
    accentSoft: 'rgba(15,118,110,0.12)',
    accentGlow: 'rgba(15,118,110,0.28)',
    shadow: '0 4px 16px rgba(23,41,31,0.05), 0 1px 3px rgba(23,41,31,0.04)'
  },
  obsidian: {
    id: 'obsidian',
    name: '深空曜石',
    swatchColor: '#141b26',
    isDark: true,
    canvas: '#0f141c',
    surface: '#171e29',
    surfaceAlt: '#1e2736',
    surfaceHover: '#263144',
    text: '#e6edf6',
    textMuted: '#9aa9be',
    textSoft: '#6d7c92',
    border: 'rgba(255,255,255,0.08)',
    borderStrong: 'rgba(255,255,255,0.15)',
    accent: '#60a5fa',
    accentSoft: 'rgba(96,165,250,0.16)',
    accentGlow: 'rgba(96,165,250,0.34)',
    shadow: '0 8px 24px rgba(0,0,0,0.35)'
  },
  forest: {
    id: 'forest',
    name: '森林深苔',
    swatchColor: '#152921',
    isDark: true,
    canvas: '#101c17',
    surface: '#172620',
    surfaceAlt: '#1e3028',
    surfaceHover: '#263c32',
    text: '#e4f0ea',
    textMuted: '#98b4a6',
    textSoft: '#6c877a',
    border: 'rgba(200,240,220,0.09)',
    borderStrong: 'rgba(200,240,220,0.16)',
    accent: '#34d399',
    accentSoft: 'rgba(52,211,153,0.16)',
    accentGlow: 'rgba(52,211,153,0.3)',
    shadow: '0 8px 24px rgba(0,0,0,0.35)'
  },
  indigo: {
    id: 'indigo',
    name: '暮光靛蓝',
    swatchColor: '#1c2142',
    isDark: true,
    canvas: '#131629',
    surface: '#1b1f38',
    surfaceAlt: '#232846',
    surfaceHover: '#2c3257',
    text: '#eceeff',
    textMuted: '#a4abcf',
    textSoft: '#757da3',
    border: 'rgba(220,225,255,0.09)',
    borderStrong: 'rgba(220,225,255,0.17)',
    accent: '#a78bfa',
    accentSoft: 'rgba(167,139,250,0.18)',
    accentGlow: 'rgba(167,139,250,0.35)',
    shadow: '0 8px 24px rgba(0,0,0,0.38)'
  }
};

export const THEME_LIST: ThemePalette[] = Object.values(THEMES);

export function applyThemeCssVars(themeId: ThemeId, customCanvasColor: string | null): void {
  const palette = THEMES[themeId] ?? THEMES.indigo;
  const root = document.documentElement.style;
  root.setProperty('--canvas', customCanvasColor || palette.canvas);
  root.setProperty('--surface', palette.surface);
  root.setProperty('--surface-alt', palette.surfaceAlt);
  root.setProperty('--surface-hover', palette.surfaceHover);
  root.setProperty('--text', palette.text);
  root.setProperty('--text-muted', palette.textMuted);
  root.setProperty('--text-soft', palette.textSoft);
  root.setProperty('--border', palette.border);
  root.setProperty('--border-strong', palette.borderStrong);
  root.setProperty('--accent', palette.accent);
  root.setProperty('--accent-soft', palette.accentSoft);
  root.setProperty('--accent-glow', palette.accentGlow);
  root.setProperty('--shadow', palette.shadow);
  document.body.dataset.themeMode = palette.isDark ? 'dark' : 'light';
}

export function applyAppAppearance(
  themeId: ThemeId,
  customCanvasColor: string | null,
  density: 'compact' | 'comfortable' | 'spacious',
  fontSize: number
): void {
  applyThemeCssVars(themeId, customCanvasColor);
  document.body.dataset.density = density;
  document.documentElement.style.setProperty('--editor-font-size', `${fontSize}px`);
}
