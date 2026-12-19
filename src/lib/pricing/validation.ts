export function assertParticipants(participants: number): void {
  if (!Number.isSafeInteger(participants) || participants < 1) {
    throw new RangeError(
      `participants must be a positive safe integer, received ${String(participants)}`,
    )
  }
}

export function assertPaise(value: number, label: string): void {
  if (!Number.isSafeInteger(value) || value < 0) {
    throw new RangeError(
      `${label} must be a nonnegative safe integer in paise, received ${String(value)}`,
    )
  }
}

/** Adds paise amounts, throwing when any partial sum leaves the safe integer range. */
export function addPaise(label: string, ...values: number[]): number {
  let sum = 0
  for (const value of values) {
    sum += value
    if (!Number.isSafeInteger(sum)) {
      throw new RangeError(`${label} exceeds the safe integer range`)
    }
  }
  return sum
}
