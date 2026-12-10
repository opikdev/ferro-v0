const MICROS_PER_DOLLAR = 1_000_000

/** Millionths of a dollar as dollars, such as "$9.53". */
export function dollars(micros: number): string {
  const amount = micros / MICROS_PER_DOLLAR
  return `$${amount.toFixed(amount > 0 && amount < 0.01 ? 3 : 2)}`
}

/** Millionths of a dollar as the plain number a user would type, such as "2.5". */
export function amountText(micros: number): string {
  return String(micros / MICROS_PER_DOLLAR)
}

/** An amount typed by the user as millionths, or `null` when it isn't one. */
export function parseDollars(text: string): number | null {
  const amount = Number(text.trim().replace(/^\$/, ''))
  if (text.trim() === '' || !Number.isFinite(amount) || amount <= 0) return null
  return Math.round(amount * MICROS_PER_DOLLAR)
}
