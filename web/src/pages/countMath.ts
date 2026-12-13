// Shared math for both ways of counting (guided walk and count sheet)
import { eachPerCase } from '../analysis'
import type { CatalogItem } from '../api'

export type Entry = { cases?: number; each?: number }

export type SheetRow = {
  item: string
  locations: string[]     // where this item is kept; it shows up under each one
  packSize?: string
  perCase: number         // how many single units ("each") are in one case
  expectedCases: number   // what the system expects in the whole restaurant, in cases
  entries: Record<string, Entry> // what was typed, per location
}

export const has = (n: number | undefined) => n !== undefined && n !== null && !Number.isNaN(n)
export const isEntered = (e: Entry | undefined) => !!e && (has(e.cases) || has(e.each))

// Add up every location into one line to save. No unit picker needed:
// cases only -> saved in cases; any loose units anywhere -> everything converted to "each".
export function measure(r: SheetRow) {
  const places = Object.entries(r.entries).filter(([, e]) => isEntered(e))
  if (places.length === 0) return undefined
  const inEach = r.perCase > 1 && places.some(([, e]) => (e.each ?? 0) > 0)
  const qty = (e: Entry) => (inEach ? (e.cases ?? 0) * r.perCase + (e.each ?? 0) : (e.cases ?? 0))
  const areas = places.map(([area, e]) => ({ area, counted_qty: qty(e) }))
  return {
    uom: inEach ? 'each' : 'case',
    counted: areas.reduce((sum, a) => sum + a.counted_qty, 0),
    expected: inEach ? r.expectedCases * r.perCase : r.expectedCases,
    areas,
  }
}


export const OTHER = 'Other'

// One row per item, starting from every item delivered to the store.
// Expected = cases delivered (a simple starting point until we have real on-hand numbers).
export function makeRow(catalog: CatalogItem[], item: string, expectedCases: number): SheetRow {
  const c = catalog.find((i) => i.name === item)
  const locations = c?.locations.length ? c.locations : [OTHER]
  return { item, locations, packSize: c?.unit, perCase: eachPerCase(c?.unit), expectedCases, entries: {} }
}

// An unfinished count is kept in this browser, so closing the page or a refresh loses nothing
export type Draft = { countedBy: string; startedAt: string; entries: Record<string, SheetRow['entries']> }
export const draftKey = (storeId: number) => `shelfsignal-count-draft-${storeId}`
export function loadDraft(storeId: number): Draft | undefined {
  try { return JSON.parse(localStorage.getItem(draftKey(storeId)) ?? 'null') ?? undefined } catch { return undefined }
}
export const clearDraft = (storeId: number) => localStorage.removeItem(draftKey(storeId))


// "11:05 PM" in the store's time zone when given (count windows go by the store's clock), else the person's own
export const clock = (iso: string | null | undefined, timeZone?: string) =>
  iso ? new Date(iso).toLocaleTimeString('en-US', { hour: 'numeric', minute: '2-digit', timeZone }) : ''
// Minutes between two times, e.g. "22 min"
export const took = (from: string | null | undefined, to: string | null | undefined) =>
  from && to ? `${Math.max(1, Math.round((new Date(to).getTime() - new Date(from).getTime()) / 60000))} min` : ''

// "2026-12-08" -> "Tue, Dec 8" (read as a local date, not UTC)
export const shortDate = (d: string) => new Date(`${d}T00:00`).toLocaleDateString('en-US', { weekday: 'short', month: 'short', day: 'numeric' })

// No cost known yet: say so rather than show a made-up $0
export const NO_COST = 'No cost'
export const money = (n: number | null) => n === null ? NO_COST : n.toLocaleString('en-US', { style: 'currency', currency: 'USD', maximumFractionDigits: 0 })

// Cases + loose units typed by a person -> one quantity to save.
// Whole cases stay in cases; anything with loose units is saved as single units ("each").
export function toQty(cases: number | undefined, each: number | undefined, perCase: number): { qty: number; uom: 'case' | 'each' } | undefined {
  const c = cases ?? 0
  const e = each ?? 0
  if (c + e === 0) return undefined
  return e > 0 && perCase > 1 ? { qty: c * perCase + e, uom: 'each' } : { qty: c, uom: 'case' }
}

// "3 cases", "1 case + 12 each", "40 each"
export function qtyText(qty: number, uom: string, perCase: number) {
  const cases = (n: number) => `${n} ${n === 1 ? 'case' : 'cases'}`
  if (uom !== 'each' || perCase <= 1) return cases(qty)
  const full = Math.floor(qty / perCase)
  const loose = qty % perCase
  return full && loose ? `${cases(full)} + ${loose} each` : full ? cases(full) : `${loose} each`
}

// Value of a quantity at the cheapest case price
export const valueOf = (qty: number, uom: string, caseCost: number | null, perCase: number): number | null =>
  caseCost === null ? null : uom === 'each' ? (qty * caseCost) / Math.max(perCase, 1) : qty * caseCost

export const money2 = (n: number | null) => n === null ? NO_COST : n.toLocaleString('en-US', { style: 'currency', currency: 'USD' })
