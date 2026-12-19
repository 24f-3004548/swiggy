import { getDeliveryFeePerStudent, type FeeSchedule } from './delivery-fee'
import { addPaise, assertPaise, assertParticipants } from './validation'

export type QuoteInput = {
  participants: number
  subtotalPaise: number
  packagingPaise: number
  taxPaise: number
  discountPaise: number
}

export type Quote = QuoteInput & {
  deliveryFeePaise: number
  totalPaise: number
}

/**
 * Estimates one student's total in paise. The discount applies to food only,
 * so it may not exceed the item subtotal. Delivery is added exactly once.
 */
export function quoteStudent(input: QuoteInput, schedule?: FeeSchedule): Quote {
  if (typeof input !== 'object' || input === null) {
    throw new TypeError('quote input must be an object')
  }
  const { participants, subtotalPaise, packagingPaise, taxPaise, discountPaise } = input

  assertParticipants(participants)
  assertPaise(subtotalPaise, 'subtotalPaise')
  assertPaise(packagingPaise, 'packagingPaise')
  assertPaise(taxPaise, 'taxPaise')
  assertPaise(discountPaise, 'discountPaise')
  if (discountPaise > subtotalPaise) {
    throw new RangeError(
      `discountPaise (${discountPaise}) must not exceed subtotalPaise (${subtotalPaise})`,
    )
  }

  const deliveryFeePaise = getDeliveryFeePerStudent(participants, schedule)
  const foodPaise = subtotalPaise - discountPaise
  const totalPaise = addPaise('totalPaise', foodPaise, packagingPaise, taxPaise, deliveryFeePaise)

  // Adding 0 normalizes -0 so the result holds plain zeros.
  return {
    participants,
    subtotalPaise: subtotalPaise + 0,
    packagingPaise: packagingPaise + 0,
    taxPaise: taxPaise + 0,
    discountPaise: discountPaise + 0,
    deliveryFeePaise,
    totalPaise,
  }
}
