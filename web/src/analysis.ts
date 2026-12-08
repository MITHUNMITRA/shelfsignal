// The business rules, kept in one place so every page agrees.
import type { Count, Delivery } from './api'

export const THRESHOLD = 5 // flag shortages bigger than 5%

// An invoice can have many lines (one per item).
// A DUPLICATE is the same invoice line logged twice: same invoice number AND same item.
export const lineKey = (d: { reference: string; item: string }) => `${d.reference}|${d.item}`

export function duplicateLines(deliveries: Delivery[]): Set<string> {
  const seen: Record<string, number> = {}
  for (const d of deliveries) seen[lineKey(d)] = (seen[lineKey(d)] ?? 0) + 1
  return new Set(Object.keys(seen).filter((key) => seen[key] > 1))
}

export type Invoice = {
  reference: string
  vendor: string
  delivered_on: string
  lines: Delivery[]
  units: number
  hasDuplicate: boolean
}

// Group delivery lines into invoices by invoice number
export function groupInvoices(deliveries: Delivery[]): Invoice[] {
  const dups = duplicateLines(deliveries)
  const byRef = new Map<string, Invoice>()
  for (const d of deliveries) {
    const inv = byRef.get(d.reference) ?? {
      reference: d.reference, vendor: d.vendor, delivered_on: d.delivered_on,
      lines: [], units: 0, hasDuplicate: false,
    }
    inv.lines.push(d)
    inv.units += d.quantity
    if (dups.has(lineKey(d))) inv.hasDuplicate = true
    byRef.set(d.reference, inv)
  }
  return [...byRef.values()].sort((a, b) => b.delivered_on.localeCompare(a.delivered_on))
}

export const gap = (c: Count) => c.counted_qty - c.expected_qty
export const gapPct = (c: Count) => (gap(c) / Math.max(c.expected_qty, 1)) * 100
export const isShort = (c: Count) => gapPct(c) < -THRESHOLD

// ---------- Plain-English statuses (no vague "OK") ----------

export type StatusInfo = { variant: 'success' | 'warning' | 'error' | 'accent' | 'neutral'; label: string }

// An invoice is either safe to pay, or on hold because a line was entered twice
export const invoiceStatus = (hasDuplicate: boolean): StatusInfo =>
  hasDuplicate ? { variant: 'error', label: 'On hold: duplicate line' } : { variant: 'success', label: 'Ready to pay' }

// A counted item: matches, over, a little short (counting noise), or short enough to act on
export function countStatus(counted: number, expected: number): StatusInfo {
  const diff = counted - expected
  const pct = (diff / Math.max(expected, 1)) * 100
  if (diff === 0) return { variant: 'success', label: 'Matches' }
  if (diff > 0) return { variant: 'accent', label: `Over by ${diff}` }
  if (pct < -THRESHOLD) return { variant: 'warning', label: `Short ${-diff} (${pct.toFixed(0)}%)` }
  return { variant: 'neutral', label: `Within tolerance (${diff})` }
}
