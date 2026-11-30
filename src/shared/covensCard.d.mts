import type { CovensWire } from './covensWireValidator.mjs'

export function authoredHourlyRate(text: string): number | null
export function withHourlyRate(text: string, rate: number | null): string
export function compactCovensCard(
  text: string,
  fields?: CovensWire,
  labels?: { items: Record<string, string> },
  pooled?: boolean
): string
export function fitCardBody(text: string, rate: number | null, limit: number): string
export function covensExportLines(
  fields: CovensWire,
  maps: number,
  totalOrbCost: number | null,
  labels: {
    items: Record<string, string>
  }
): string[]
