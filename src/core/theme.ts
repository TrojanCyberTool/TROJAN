export type ThemeAppearance = 'dark' | 'light' | 'system'
export type SurfaceContrast = 'standard' | 'higher'
export type InterfaceDensity = 'comfortable' | 'compact'

export type TrojanTheme = {
  accent: string
  appearance: ThemeAppearance
  surfaceContrast: SurfaceContrast
  interfaceDensity: InterfaceDensity
}

export const themePresets = [
  { name: 'Crimson Red', value: '#f02738' },
  { name: 'Electric Blue', value: '#3b82f6' },
  { name: 'Royal Purple', value: '#8b5cf6' },
  { name: 'Emerald Green', value: '#10b981' },
  { name: 'Amber', value: '#f59e0b' },
  { name: 'Cyan', value: '#06b6d4' },
  { name: 'Rose Pink', value: '#f43f5e' },
] as const

const DEFAULT_THEME: TrojanTheme = {
  accent: '#f02738',
  appearance: 'dark',
  surfaceContrast: 'standard',
  interfaceDensity: 'comfortable',
}

export function loadTheme(): TrojanTheme {
  try {
    const saved = JSON.parse(localStorage.getItem('trojan.theme') ?? '{}') as Partial<TrojanTheme>
    return {
      ...DEFAULT_THEME,
      ...saved,
      accent: /^#[0-9a-f]{6}$/i.test(saved.accent ?? '') ? saved.accent! : DEFAULT_THEME.accent,
    }
  } catch {
    return DEFAULT_THEME
  }
}

function hexToRgb(hex: string): { r: number; g: number; b: number } {
  const value = Number.parseInt(hex.slice(1), 16)
  return { r: (value >> 16) & 255, g: (value >> 8) & 255, b: value & 255 }
}

function blend(hex: string, target: number, amount: number): string {
  const { r, g, b } = hexToRgb(hex)
  const channel = (value: number) => Math.round(value + (target - value) * amount)
  return `#${[channel(r), channel(g), channel(b)].map(value => value.toString(16).padStart(2, '0')).join('')}`
}

export function applyTheme(theme: TrojanTheme): void {
  const root = document.documentElement
  const systemDark = window.matchMedia('(prefers-color-scheme: dark)').matches
  const resolvedAppearance = theme.appearance === 'system'
    ? (systemDark ? 'dark' : 'light')
    : theme.appearance

  root.dataset.appearance = resolvedAppearance
  root.dataset.themeAppearance = theme.appearance
  root.dataset.surfaceContrast = theme.surfaceContrast
  root.dataset.interfaceDensity = theme.interfaceDensity
  root.style.setProperty('--trojan-accent', theme.accent)
  root.style.setProperty('--trojan-accent-hover', blend(theme.accent, resolvedAppearance === 'dark' ? 255 : 0, resolvedAppearance === 'dark' ? 0.12 : 0.1))
  root.style.setProperty('--trojan-accent-muted', `${theme.accent}26`)
  root.style.setProperty('--red', theme.accent)
  root.style.setProperty('--trojan-accent-rgb', `${hexToRgb(theme.accent).r}, ${hexToRgb(theme.accent).g}, ${hexToRgb(theme.accent).b}`)
  localStorage.setItem('trojan.theme', JSON.stringify(theme))
}
