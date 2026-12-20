import { updateFee } from '../src/rule'

export function fallbackFee(value = process.env.DATARELAY_FEE_XLM) {
  if (!value?.trim()) return updateFee
  const fee = Number(value)
  if (!Number.isFinite(fee) || fee <= 0)
    throw Error('DATARELAY_FEE_XLM must be a positive amount of XLM.')
  return fee
}

/** Each confirmed batch contributes one comparable cost per reading. */
export function publicationFees(fallback = fallbackFee()) {
  const samples: { cost: number; at: number }[] = []
  return {
    record(fee: number | undefined, size: number) {
      if (!fee || !Number.isFinite(fee) || fee < 0 || !Number.isInteger(size) || size < 1) return
      samples.push({ cost: fee / size, at: Date.now() })
      if (samples.length > 20) samples.shift()
    },
    estimate() {
      const cutoff = Date.now() - 86_400_000
      const recent = samples.filter(({ at }) => at > cutoff)
      if (!recent.length) return { feePerReading: fallback }
      const mean = recent.reduce((sum, { cost }) => sum + cost, 0) / recent.length
      return {
        feePerReading: Math.ceil(mean * 10_000 - 1e-9) / 10_000,
        feeUpdatedAt: recent.at(-1)!.at,
      }
    },
  }
}
