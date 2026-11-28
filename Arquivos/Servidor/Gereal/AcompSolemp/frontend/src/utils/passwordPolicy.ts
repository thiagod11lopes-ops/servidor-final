/** Política de criação de senha (padrão corporativo). */
export const PASSWORD_MIN_LENGTH = 8

export const PASSWORD_POLICY_HINT =
  'Mínimo 8 caracteres, com letra maiúscula, minúscula, número e símbolo.'

export type PasswordPolicyChecks = {
  minLength: boolean
  upper: boolean
  lower: boolean
  number: boolean
  symbol: boolean
}

export function getPasswordPolicyChecks(password: string): PasswordPolicyChecks {
  return {
    minLength: password.length >= PASSWORD_MIN_LENGTH,
    upper: /[A-ZÀ-ÖØ-Þ]/.test(password),
    lower: /[a-zà-öø-ÿ]/.test(password),
    number: /\d/.test(password),
    symbol: /[^A-Za-zÀ-ÖØ-öø-ÿ0-9]/.test(password),
  }
}

export function isPasswordPolicySatisfied(password: string): boolean {
  const c = getPasswordPolicyChecks(password)
  return c.minLength && c.upper && c.lower && c.number && c.symbol
}

export function getPasswordPolicyError(password: string): string | null {
  if (!password) return 'Informe a senha.'
  const c = getPasswordPolicyChecks(password)
  if (!c.minLength) return 'A senha deve ter no mínimo 8 caracteres.'
  if (!c.upper) return 'A senha deve conter ao menos 1 letra maiúscula.'
  if (!c.lower) return 'A senha deve conter ao menos 1 letra minúscula.'
  if (!c.number) return 'A senha deve conter ao menos 1 número.'
  if (!c.symbol) return 'A senha deve conter ao menos 1 símbolo (ex.: !@#$%).'
  return null
}

export function assertPasswordPolicy(password: string): void {
  const error = getPasswordPolicyError(password)
  if (error) throw new Error(error)
}
