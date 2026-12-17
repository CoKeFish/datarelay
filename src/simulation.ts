import type { Quote } from './engine'
import { t, label } from './i18n'
import { reason } from './reasons'

export function unusedOrder(paid: string[]) {
  const used = new Set(paid)
  let n = 1001
  while (used.has('DR-' + n)) n++
  return 'DR-' + n
}

/** A successful simulation marks the ID paid immediately. Keep its receipt until the next attempt. */
export function simulationResult(id: string, quote: Quote, attempt?: Quote) {
  if (!id)
    return {
      blocked: true,
      title: t('Order ID required'),
      status: t('Enter an order ID to simulate a payment.'),
      amount: undefined,
    }
  if (attempt?.code === 0)
    return {
      blocked: false,
      title: t('Simulated surcharge'),
      status: t('Payment simulated for {id}. Try paying again to test duplicate protection.', {
        id,
      }),
      amount: attempt.amount,
    }
  if (quote.code) {
    const tried = attempt?.code === quote.code
    return {
      blocked: true,
      title: tried ? t('Simulation blocked') : t('Payment blocked'),
      status: (tried ? t('Order {id} blocked.', { id }) + ' ' : '') + label(reason[quote.code]),
      amount: 0n,
    }
  }
  return {
    blocked: false,
    title: t('Eligible surcharge'),
    status: t('Ready to simulate. The rate applies to this order.'),
    amount: quote.amount,
  }
}
