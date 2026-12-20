import { assertPaise, assertParticipants } from './validation'

/** Per-student delivery fee in paise for one, two, three and four-or-more participants. */
export type FeeSchedule = readonly [number, number, number, number]

export const DEFAULT_FEE_SCHEDULE: FeeSchedule = Object.freeze([4000, 2000, 1000, 0] as const)

export function assertFeeSchedule(schedule: FeeSchedule): void {
  if (!Array.isArray(schedule) || schedule.length !== 4) {
    throw new RangeError('fee schedule must contain exactly four entries')
  }
  for (const [index, fee] of schedule.entries()) {
    assertPaise(fee, `fee schedule entry ${index + 1}`)
  }
}

export function getDeliveryFeePerStudent(
  participants: number,
  schedule: FeeSchedule = DEFAULT_FEE_SCHEDULE,
): number {
  assertParticipants(participants)
  assertFeeSchedule(schedule)
  // Normalizes -0 to 0.
  return schedule[Math.min(participants, schedule.length) - 1] + 0
}
