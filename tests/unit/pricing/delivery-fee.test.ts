import { describe, expect, it } from 'vitest'
import {
  DEFAULT_FEE_SCHEDULE,
  getDeliveryFeePerStudent,
  type FeeSchedule,
} from '../../../src/lib/pricing'

describe('getDeliveryFeePerStudent', () => {
  it('uses the default schedule of 4000, 2000, 1000 and 0 paise', () => {
    expect(DEFAULT_FEE_SCHEDULE).toEqual([4000, 2000, 1000, 0])
    expect(getDeliveryFeePerStudent(1)).toBe(4000)
    expect(getDeliveryFeePerStudent(2)).toBe(2000)
    expect(getDeliveryFeePerStudent(3)).toBe(1000)
    expect(getDeliveryFeePerStudent(4)).toBe(0)
  })

  it('keeps the four-or-more fee for larger pools', () => {
    expect(getDeliveryFeePerStudent(5)).toBe(0)
    expect(getDeliveryFeePerStudent(12)).toBe(0)
    expect(getDeliveryFeePerStudent(Number.MAX_SAFE_INTEGER)).toBe(0)
  })

  it('rejects a sparse schedule even when the requested tier exists', () => {
    const sparse = new Array<number>(4)
    sparse[0] = 4000
    expect(() => getDeliveryFeePerStudent(1, sparse as unknown as FeeSchedule)).toThrow(RangeError)
  })

  it('reads each tier from a custom schedule', () => {
    const schedule: FeeSchedule = [5001, 3333, 1, 7]
    expect(getDeliveryFeePerStudent(1, schedule)).toBe(5001)
    expect(getDeliveryFeePerStudent(2, schedule)).toBe(3333)
    expect(getDeliveryFeePerStudent(3, schedule)).toBe(1)
    expect(getDeliveryFeePerStudent(4, schedule)).toBe(7)
    expect(getDeliveryFeePerStudent(9, schedule)).toBe(7)
  })

  it('accepts a schedule of zeros and safe-integer maximums', () => {
    expect(getDeliveryFeePerStudent(1, [0, 0, 0, 0])).toBe(0)
    const max = Number.MAX_SAFE_INTEGER
    expect(getDeliveryFeePerStudent(2, [max, max, max, max])).toBe(max)
  })

  it('returns plain zero for a negative-zero schedule entry', () => {
    expect(Object.is(getDeliveryFeePerStudent(4, [1, 1, 1, -0]), 0)).toBe(true)
  })

  it.each([0, -1, 1.5, Number.NaN, Infinity, -Infinity, Number.MAX_SAFE_INTEGER + 1])(
    'rejects participant count %s',
    (participants) => {
      expect(() => getDeliveryFeePerStudent(participants)).toThrow(RangeError)
    },
  )

  it('rejects non-number participant counts at runtime', () => {
    expect(() => getDeliveryFeePerStudent('3' as unknown as number)).toThrow(RangeError)
    expect(() => getDeliveryFeePerStudent(undefined as unknown as number)).toThrow(RangeError)
  })

  it.each([
    [[4000, 2000, 1000]],
    [[4000, 2000, 1000, 0, 0]],
    [[]],
  ])('rejects a schedule with the wrong length %j', (schedule) => {
    expect(() => getDeliveryFeePerStudent(1, schedule as unknown as FeeSchedule)).toThrow(
      RangeError,
    )
  })

  it('rejects a non-array schedule', () => {
    expect(() => getDeliveryFeePerStudent(1, {} as unknown as FeeSchedule)).toThrow(RangeError)
  })

  it.each([-1, 0.5, Number.NaN, Infinity, Number.MAX_SAFE_INTEGER + 1])(
    'rejects schedule entry %s even when another tier is selected',
    (bad) => {
      expect(() => getDeliveryFeePerStudent(1, [4000, 2000, 1000, bad])).toThrow(RangeError)
    },
  )

  it('leaves the default and custom schedules unchanged', () => {
    const schedule: FeeSchedule = [300, 200, 100, 0]
    getDeliveryFeePerStudent(2, schedule)
    expect(schedule).toEqual([300, 200, 100, 0])
    expect(Object.isFrozen(DEFAULT_FEE_SCHEDULE)).toBe(true)
  })
})
