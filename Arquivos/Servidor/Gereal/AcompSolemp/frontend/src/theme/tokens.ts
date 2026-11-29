/**
 * Design tokens — aparência inspirada no Raycast (leve, clara, tipografia forte).
 * Acentos e superfícies só; não altera fluxos do sistema.
 */
export const premiumTokens = {
  bg: '#0C0C0D',
  bgElevated: '#141415',
  card: '#1C1C1E',
  cardHover: '#2C2C2E',
  border: 'rgba(255,255,255,0.08)',
  borderStrong: 'rgba(255,255,255,0.14)',
  text: '#F5F5F7',
  textSecondary: '#A1A1A6',
  line: '#3A3A3C',
  /** Verde institucional — acento de UI (abas, botões, seleção) */
  primary: '#558B71',
  primaryLight: '#7AA892',
  primaryDark: '#3F6B56',
  green: '#30D158',
  orange: '#FF9F0A',
  yellow: '#FFD60A',
  /** Alerta — reservado a Atrasados e estados de erro */
  red: '#FF453A',
  purple: '#BF5AF2',
  radius: 14,
  radiusSm: 10,
  shadow: '0 12px 40px rgba(0,0,0,0.45)',
  shadowSm: '0 4px 16px rgba(0,0,0,0.28)',
  glass: 'rgba(28,28,30,0.78)',
  gradientBg:
    'radial-gradient(ellipse 100% 60% at 50% -10%, rgba(85, 139, 113, 0.14), transparent 55%), #0C0C0D',
  gradientAuth:
    'radial-gradient(ellipse 80% 50% at 20% 0%, rgba(85, 139, 113, 0.18), transparent), radial-gradient(ellipse 60% 40% at 90% 100%, rgba(255, 159, 10, 0.08), transparent), #F5F5F7',
} as const

/** Tema claro — base Raycast (branco suave, tipografia escura, acento coral) */
export const premiumLightTokens = {
  bg: '#F5F5F7',
  bgElevated: '#EBEBF0',
  card: '#FFFFFF',
  cardHover: '#FAFAFA',
  border: 'rgba(0,0,0,0.08)',
  borderStrong: 'rgba(0,0,0,0.12)',
  text: '#1D1D1F',
  textSecondary: '#6E6E73',
  line: '#D2D2D7',
} as const

/**
 * Aparência do Dashboard no AcompOPMS — superfícies foscas opacas o bastante
 * para manter contraste alto e tipografia sempre legível sobre o fundo floresta.
 */
export const dashboardLookTokens = {
  bg: '#07110e',
  bgElevated: 'rgba(12, 28, 22, 0.94)',
  card: 'rgba(10, 24, 18, 0.94)',
  cardHover: 'rgba(16, 34, 26, 0.96)',
  border: 'rgba(168, 210, 188, 0.32)',
  borderStrong: 'rgba(188, 224, 204, 0.48)',
  /** Quase branco esverdeado — contraste AA+ sobre o card escuro */
  text: '#F2F8F4',
  /** Secundário ainda claro o suficiente para leitura contínua */
  textSecondary: '#C8DCCF',
  line: 'rgba(168, 210, 188, 0.28)',
  primary: '#6FA88A',
  primaryLight: '#9BC7AE',
  primaryDark: '#4A7A62',
  glass: 'rgba(8, 20, 15, 0.88)',
  shadow: '0 16px 40px rgba(0, 0, 0, 0.45)',
  shadowSm: '0 6px 18px rgba(0, 0, 0, 0.32)',
  authCard: 'rgba(10, 24, 18, 0.94)',
} as const

/** Fundo floresta com overlay — respeita o base path (ex.: GitHub Pages). */
export function getDashboardGradientBg(baseUrl = '/'): string {
  const base = baseUrl.endsWith('/') ? baseUrl : `${baseUrl}/`
  return `linear-gradient(180deg, rgba(4, 12, 9, 0.72), rgba(4, 12, 9, 0.82)), url(${base}bg-forest.jpg)`
}
