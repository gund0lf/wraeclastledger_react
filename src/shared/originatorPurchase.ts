export interface OriginatorPurchase {
  bought: number
  total_paid_chaos: number | null
}

type PurchaseRun = {
  observed: { map_count: number | null }
  covens?: { originator_purchase?: OriginatorPurchase } | null
  cost_split?: { map_and_rolling_chaos: number }
}

export function recordedOriginatorSpend(run: PurchaseRun) {
  const paid = run.covens?.originator_purchase?.total_paid_chaos
  return paid != null && run.cost_split && paid <= run.cost_split.map_and_rolling_chaos ? paid : null
}

/** Every covered run must account for its purchase, including a recorded zero. */
export function originatorCostPerMap(runs: readonly PurchaseRun[], maps: number | null) {
  let paid = 0, covered = 0, bought = false
  for (const run of runs) {
    const purchase = run.covens?.originator_purchase
    const amount = recordedOriginatorSpend(run)
    if (!purchase || amount === null || !run.observed.map_count) return null
    paid += amount
    covered += run.observed.map_count
    bought ||= purchase.bought > 0
  }
  return maps && maps === covered && bought ? paid / maps : null
}

export function originatorPurchaseLabel(purchase: OriginatorPurchase, mode: 'setup' | 'run') {
  const format = (n: number) => n.toLocaleString('en-US', { maximumFractionDigits: 2 })
  const { bought, total_paid_chaos: paid } = purchase
  const amount = paid === null ? 'Unit price unrecorded'
    : mode === 'run' ? format(paid) + 'c paid' : format(paid / bought) + 'c each'
  return format(bought) + ' bought · ' + amount
}
