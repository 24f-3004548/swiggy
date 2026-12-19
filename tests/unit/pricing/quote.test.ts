import { describe, expect, it } from 'vitest'
import { quoteStudent, type FeeSchedule, type QuoteInput } from '../../../src/lib/pricing'

// Simulated Gate 2 fixture: Spicy Paneer Rice Bowl from Midnight Biryani.
const bowl = {
  subtotalPaise: 12900,
  packagingPaise: 500,
  taxPaise: 600,
  discountPaise: 0,
} as const

function input(overrides: Partial<QuoteInput> = {}): QuoteInput {
  return { participants: 3, ...bowl, ...overrides }
}

describe('quoteStudent', () => {
  describe('Gate 2 shared example', () => {
    it('totals ₹150 with ₹10 delivery for three participants', () => {
      expect(quoteStudent(input({ participants: 3 }))).toEqual({
        participants: 3,
        ...bowl,
        deliveryFeePaise: 1000,
        totalPaise: 15000,
      })
    })

    it('totals ₹140 with ₹0 delivery for four participants', () => {
      expect(quoteStudent(input({ participants: 4 }))).toEqual({
        participants: 4,
        ...bowl,
        deliveryFeePaise: 0,
        totalPaise: 14000,
      })
    })

    it.each([
      [1, 4000, 18000],
      [2, 2000, 16000],
      [3, 1000, 15000],
      [4, 0, 14000],
      [5, 0, 14000],
      [40, 0, 14000],
    ])('quotes %i participants with %i delivery and %i total', (participants, fee, total) => {
      const quote = quoteStudent(input({ participants }))
      expect(quote.deliveryFeePaise).toBe(fee)
      expect(quote.totalPaise).toBe(total)
    })
  })

  it('applies a custom schedule', () => {
    const schedule: FeeSchedule = [6000, 3000, 1500, 500]
    expect(quoteStudent(input({ participants: 2 }), schedule).totalPaise).toBe(17000)
    expect(quoteStudent(input({ participants: 7 }), schedule)).toMatchObject({
      deliveryFeePaise: 500,
      totalPaise: 14500,
    })
  })

  it('keeps odd paise exact', () => {
    const quote = quoteStudent(
      { participants: 3, subtotalPaise: 12345, packagingPaise: 7, taxPaise: 617, discountPaise: 99 },
      [3999, 1999, 1001, 3],
    )
    expect(quote.deliveryFeePaise).toBe(1001)
    expect(quote.totalPaise).toBe(12345 - 99 + 7 + 617 + 1001)
    expect(quote.totalPaise).toBe(13871)
  })

  it('subtracts the discount from food exactly once', () => {
    expect(quoteStudent(input({ participants: 4, discountPaise: 2900 })).totalPaise).toBe(11100)
  })

  it('accepts a discount equal to the subtotal', () => {
    const quote = quoteStudent(input({ participants: 4, discountPaise: 12900 }))
    expect(quote.totalPaise).toBe(1100)
  })

  it('handles a zero subtotal', () => {
    expect(
      quoteStudent({ participants: 1, subtotalPaise: 0, packagingPaise: 0, taxPaise: 0, discountPaise: 0 }),
    ).toEqual({
      participants: 1,
      subtotalPaise: 0,
      packagingPaise: 0,
      taxPaise: 0,
      discountPaise: 0,
      deliveryFeePaise: 4000,
      totalPaise: 4000,
    })
    expect(
      quoteStudent({ participants: 4, subtotalPaise: 0, packagingPaise: 0, taxPaise: 0, discountPaise: 0 })
        .totalPaise,
    ).toBe(0)
  })

  it('normalizes negative zero money to plain zero', () => {
    const quote = quoteStudent({
      participants: 4,
      subtotalPaise: -0,
      packagingPaise: -0,
      taxPaise: -0,
      discountPaise: -0,
    })
    for (const value of Object.values(quote)) expect(Object.is(value, -0)).toBe(false)
  })

  it('is deterministic for repeated calls', () => {
    expect(quoteStudent(input())).toEqual(quoteStudent(input()))
  })

  describe('invalid participants', () => {
    it.each([0, -3, 2.5, Number.NaN, Infinity, Number.MAX_SAFE_INTEGER + 1])(
      'rejects %s participants, including an empty pool',
      (participants) => {
        expect(() => quoteStudent(input({ participants }))).toThrow(RangeError)
      },
    )
  })

  describe('invalid money', () => {
    const fields = ['subtotalPaise', 'packagingPaise', 'taxPaise', 'discountPaise'] as const
    const bad = [-1, 0.5, 129.99, Number.NaN, Infinity, -Infinity, Number.MAX_SAFE_INTEGER + 1]

    for (const field of fields) {
      it.each(bad)(`rejects ${field} of %s`, (value) => {
        expect(() => quoteStudent(input({ [field]: value } as Partial<QuoteInput>))).toThrow(RangeError)
      })
    }

    it('rejects non-number money at runtime', () => {
      expect(() => quoteStudent(input({ taxPaise: '600' as unknown as number }))).toThrow(RangeError)
      expect(() => quoteStudent(input({ subtotalPaise: null as unknown as number }))).toThrow(
        RangeError,
      )
    })

    it('rejects a missing input object', () => {
      expect(() => quoteStudent(null as unknown as QuoteInput)).toThrow(TypeError)
      expect(() => quoteStudent(undefined as unknown as QuoteInput)).toThrow(TypeError)
    })
  })

  it('rejects a discount above the subtotal', () => {
    expect(() => quoteStudent(input({ discountPaise: 12901 }))).toThrow(RangeError)
    expect(() =>
      quoteStudent({ participants: 2, subtotalPaise: 0, packagingPaise: 500, taxPaise: 0, discountPaise: 1 }),
    ).toThrow(/must not exceed subtotalPaise/)
  })

  it('rejects an invalid schedule', () => {
    expect(() => quoteStudent(input(), [1000, 500, 0] as unknown as FeeSchedule)).toThrow(RangeError)
    expect(() => quoteStudent(input(), [1000, 500, -1, 0])).toThrow(RangeError)
  })

  describe('overflow and boundaries', () => {
    const max = Number.MAX_SAFE_INTEGER

    it('allows a total of exactly MAX_SAFE_INTEGER', () => {
      const quote = quoteStudent({
        participants: 4,
        subtotalPaise: max - 1100,
        packagingPaise: 500,
        taxPaise: 600,
        discountPaise: 0,
      })
      expect(quote.totalPaise).toBe(max)
    })

    it('rejects a total one paisa above MAX_SAFE_INTEGER', () => {
      expect(() =>
        quoteStudent({ participants: 4, subtotalPaise: max, packagingPaise: 1, taxPaise: 0, discountPaise: 0 }),
      ).toThrow(/exceeds the safe integer range/)
    })

    it('rejects overflow caused by the delivery fee', () => {
      expect(() =>
        quoteStudent(
          { participants: 1, subtotalPaise: max, packagingPaise: 0, taxPaise: 0, discountPaise: 0 },
          [1, 0, 0, 0],
        ),
      ).toThrow(RangeError)
    })

    it('rejects overflow when every component is at the maximum', () => {
      expect(() =>
        quoteStudent(
          { participants: 1, subtotalPaise: max, packagingPaise: max, taxPaise: max, discountPaise: 0 },
          [max, max, max, max],
        ),
      ).toThrow(RangeError)
    })

    it('allows a maximum subtotal when the discount brings the total back in range', () => {
      const quote = quoteStudent({
        participants: 4,
        subtotalPaise: max,
        packagingPaise: 500,
        taxPaise: 600,
        discountPaise: 1100,
      })
      expect(quote.totalPaise).toBe(max)
    })
  })

  describe('immutability', () => {
    it('does not mutate the input or schedule', () => {
      const original = input({ participants: 2, discountPaise: 100 })
      const snapshot = { ...original }
      const schedule: FeeSchedule = [4000, 2000, 1000, 0]
      quoteStudent(Object.freeze(original), Object.freeze(schedule))
      expect(original).toEqual(snapshot)
      expect(schedule).toEqual([4000, 2000, 1000, 0])
    })

    it('returns a fresh object on every call', () => {
      const original = input()
      const first = quoteStudent(original)
      const second = quoteStudent(original)
      expect(first).not.toBe(original)
      expect(first).not.toBe(second)
      first.totalPaise = 1
      expect(second.totalPaise).toBe(15000)
    })

    it('copies only quote fields from the input', () => {
      const extended = { ...input(), note: 'extra' } as QuoteInput
      expect(Object.keys(quoteStudent(extended)).sort()).toEqual([
        'deliveryFeePaise',
        'discountPaise',
        'packagingPaise',
        'participants',
        'subtotalPaise',
        'taxPaise',
        'totalPaise',
      ])
    })
  })
})
