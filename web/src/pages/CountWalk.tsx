// ======================================================================
// Stock count, location by location:
//   1. Count  - one location at a time, every item listed in shelf order.
//               Type cases (and loose units), Enter jumps down the list.
//               Expected stays hidden (a blind count), so people count what's there.
//   2. Review - only the items that look off, with a one-tap recount, then Submit
// ======================================================================

import { useEffect, useState } from 'react'
import { VStack } from '@astryxdesign/core/VStack'
import { HStack } from '@astryxdesign/core/HStack'
import { Text } from '@astryxdesign/core/Text'
import { Card } from '@astryxdesign/core/Card'
import { Badge } from '@astryxdesign/core/Badge'
import { Banner } from '@astryxdesign/core/Banner'
import { Button } from '@astryxdesign/core/Button'
import { Heading } from '@astryxdesign/core/Heading'
import { TextInput } from '@astryxdesign/core/TextInput'
import { ProgressBar } from '@astryxdesign/core/ProgressBar'
import { SegmentedControl, SegmentedControlItem } from '@astryxdesign/core/SegmentedControl'
import { getJSON, postJSON, today, type CatalogItem, type ShelfOrder, type ShiftKey, type StoreEvents, type User } from '../api'
import { shiftLabel } from '../shifts'
import { countStatus, levelColor, varianceLevel } from '../analysis'
import { Status } from '../status'
import { clearDraft, clock, draftKey, isEntered, loadDraft, makeRow, measure, type Entry, type SheetRow } from './countMath'

type Props = {
  storeId: number
  user: User // who is counting: taken from the sign-in, nothing to type
  events: StoreEvents
  catalog: CatalogItem[]
  currentShift?: ShiftKey | null // the count window open right now at this store (null = none open)
  onClose: () => void
  onSaved: (message: string) => void
}


// "12" -> 12, "" -> undefined; anything that isn't a digit is ignored
const toNumber = (text: string) => {
  const digits = text.replace(/\D/g, '')
  return digits === '' ? undefined : Number(digits)
}
const asText = (n: number | undefined) => (n === undefined ? '' : String(n))
const cases = (n: number) => `${n} ${n === 1 ? 'case' : 'cases'}`
// Show amounts the way people count them: "8 cases + 10 each" rather than "394 each"
const amount = (n: number, uom: string, perCase: number) => {
  if (uom !== 'each' || perCase <= 1) return cases(n)
  const full = Math.floor(n / perCase)
  const loose = n % perCase
  return full && loose ? `${cases(full)} + ${loose} each` : full ? cases(full) : `${loose} each`
}

// "Short 2 cases + 10 each (-40%)" in the same units the counter used
function gapStatus(counted: number, expected: number, uom: string, perCase: number) {
  const base = countStatus(counted, expected)
  const diff = counted - expected
  const pct = Math.round((Math.abs(diff) / Math.max(expected, 1)) * 100)
  if (diff < 0) return { ...base, label: `Short ${amount(-diff, uom, perCase)} (-${pct}%)` }
  if (diff > 0) return { ...base, label: `Over by ${amount(diff, uom, perCase)}` }
  return base
}

// The page frame: a title, and a way back to the list of count forms
function Page({ title, subtitle, onBack, children }: { title: string; subtitle: string; onBack: () => void; children: React.ReactNode }) {
  return (
    <VStack gap={5}>
      <HStack gap={3} justify="between" vAlign="start">
        <VStack gap={1}>
          <Heading level={2}>{title}</Heading>
          <Text color="secondary">{subtitle}</Text>
        </VStack>
        <div style={{ flexShrink: 0 }}><Button label="← Back to count forms" variant="ghost" size="lg" onClick={onBack} /></div>
      </HStack>
      {children}
    </VStack>
  )
}

// Buttons that stay at the bottom of the screen while the list scrolls
const stickyBar: React.CSSProperties = {
  position: 'sticky', bottom: 0, zIndex: 2, padding: '12px 0',
  background: 'var(--color-background-body)', borderTop: '1px solid var(--color-neutral)',
}
const stickyTop: React.CSSProperties = {
  position: 'sticky', top: 0, zIndex: 2, paddingBottom: 8, background: 'var(--color-background-body)',
}

export function CountWalk({ storeId, user, events, catalog, currentShift, onClose, onSaved }: Props) {
  // Every item delivered to this store, with what the system expects
  const [rows, setRows] = useState<SheetRow[]>(() => {
    const delivered: Record<string, number> = {}
    for (const d of events.deliveries) delivered[d.item] = (delivered[d.item] ?? 0) + d.quantity
    const draft = loadDraft(storeId)
    // Only items flagged "countable" in the catalog go on the count sheet
    const notCountable = new Set(catalog.filter((c) => !c.countable).map((c) => c.name))
    return Object.entries(delivered)
      .filter(([item]) => !notCountable.has(item))
      .map(([item, qty]) => ({ ...makeRow(catalog, item, qty), entries: draft?.entries[item] ?? {} }))
      .sort((a, b) => a.item.localeCompare(b.item))
  })
  const [shelves, setShelves] = useState<ShelfOrder[]>([]) // each location's items in shelf order
  const [phase, setPhase] = useState<'count' | 'review'>('count')
  const [place, setPlace] = useState<string>() // the location on screen
  const [highlight, setHighlight] = useState<string>() // item sent back from the review for a recount
  // When this count started (kept with the unfinished count, so it survives a refresh)
  const [startedAt] = useState(() => loadDraft(storeId)?.startedAt ?? new Date().toISOString())
  const countedBy = user.name

  // Save the unfinished count after every change
  useEffect(() => {
    const entries = Object.fromEntries(rows.filter((r) => Object.keys(r.entries).length).map((r) => [r.item, r.entries]))
    localStorage.setItem(draftKey(storeId), JSON.stringify({ countedBy, startedAt, entries }))
  }, [rows, countedBy, startedAt, storeId])
  const [error, setError] = useState<string>()
  const [isSaving, setIsSaving] = useState(false)

  useEffect(() => { getJSON<ShelfOrder[]>(`/stores/${storeId}/shelf-order`).then(setShelves).catch(() => {}) }, [storeId])

  // The route: locations in walk order; inside each, items in the shelf order the manager set
  const walkOrder = shelves.map((s) => s.area)
  const used = new Set(rows.flatMap((r) => r.locations))
  const route = [...walkOrder.filter((l) => used.has(l)), ...[...used].filter((l) => !walkOrder.includes(l))]
  const location = place ?? route[0]
  const shelfSpot = (loc: string, item: string) => {
    const spot = shelves.find((s) => s.area === loc)?.items.indexOf(item) ?? -1
    return spot === -1 ? Number.MAX_SAFE_INTEGER : spot
  }
  const itemsAt = (loc: string) =>
    rows.filter((r) => r.locations.includes(loc)).sort((a, b) => shelfSpot(loc, a.item) - shelfSpot(loc, b.item))

  const totalBoxes = route.reduce((n, loc) => n + itemsAt(loc).length, 0)
  const doneAt = (loc: string) => itemsAt(loc).filter((r) => isEntered(r.entries[loc])).length
  const done = route.reduce((n, loc) => n + doneAt(loc), 0)
  const nextLocation = route[route.indexOf(location) + 1]

  const setEntry = (item: string, loc: string, change: Entry) =>
    setRows((prev) => prev.map((r) =>
      r.item === item ? { ...r, entries: { ...r.entries, [loc]: { ...r.entries[loc], ...change } } } : r))

  const goTo = (loc: string) => { setPlace(loc); setError(undefined) }
  // Clear an item's numbers and send the counter back to it (a fresh, blind recount)
  function recount(item: string) {
    setRows((prev) => prev.map((r) => (r.item === item ? { ...r, entries: {} } : r)))
    const row = rows.find((r) => r.item === item)
    if (row) setPlace(row.locations[0])
    setHighlight(item)
    setPhase('count')
  }
  function countLater(item: string) {
    const row = rows.find((r) => r.item === item)
    if (row) setPlace(row.locations.find((l) => !isEntered(row.entries[l])) ?? row.locations[0])
    setHighlight(item)
    setPhase('count')
  }
  function toReview() {
    setError(undefined)
    setHighlight(undefined)
    setPhase('review')
  }

  async function save() {
    setError(undefined)
    const counted = rows.filter((r) => measure(r))
    if (counted.length === 0) return setError('Count at least one item before submitting.')
    setIsSaving(true)
    try {
      await postJSON('/count-forms', {
        store_id: storeId,
        counted_on: today(),
        started_at: startedAt,
        lines: counted.map((r) => {
          const m = measure(r)!
          return { item: r.item, uom: m.uom, expected_qty: m.expected, counted_qty: m.counted, areas: m.areas }
        }),
      })
      const short = counted.filter((r) => { const m = measure(r)!; return varianceLevel(m.counted, m.expected) === 'short' }).length
      clearDraft(storeId)
      onSaved(`Saved count form: ${counted.length} item(s), ${short} short.`)
    } catch (e) {
      setError(String(e))
    } finally {
      setIsSaving(false)
    }
  }

  // Enter jumps to the next box down the list, like a spreadsheet
  function focusNextBox(e: React.KeyboardEvent<HTMLInputElement>) {
    if (e.key !== 'Enter') return
    const boxes = [...document.querySelectorAll<HTMLInputElement>('[data-count-list] input')]
    const next = boxes[boxes.indexOf(e.currentTarget) + 1]
    if (next) { e.preventDefault(); next.focus(); next.select() }
  }
  // When a new location opens (or a recount starts), put the cursor in the right box
  useEffect(() => {
    if (phase !== 'count') return
    const timer = setTimeout(() => {
      const target = highlight
        ? document.querySelector<HTMLInputElement>(`[data-row="${CSS.escape(highlight)}"] input`)
        : document.querySelector<HTMLInputElement>('[data-count-list] input')
      target?.scrollIntoView({ block: 'center' })
      target?.focus()
    }, 80)
    return () => clearTimeout(timer)
  }, [phase, location, highlight])

  const discard = () => { clearDraft(storeId); onClose() }

  // ---------------- 3. Review ----------------
  if (phase === 'review') {
    const finished = rows.filter((r) => measure(r) && r.locations.every((l) => isEntered(r.entries[l])))
    const levelOf = (r: SheetRow) => { const m = measure(r)!; return varianceLevel(m.counted, m.expected) }
    // Shortages first (they cost money), then extras
    const offItems = finished.filter((r) => ['short', 'over'].includes(levelOf(r)))
      .sort((a, b) => (levelOf(a) === 'short' ? 0 : 1) - (levelOf(b) === 'short' ? 0 : 1))
    const okCount = finished.length - offItems.length
    const notDone = rows.filter((r) => !r.locations.every((l) => isEntered(r.entries[l])))
    return (
      <Page title="Review before submitting" subtitle="Only the items that look off are shown. Recount them, or submit as is." onBack={onClose}>
        <VStack gap={4}>
          <HStack gap={2} wrap="wrap">
            <Badge label={`✓ ${okCount} look right`} variant="green" />
            <Badge label={`${offItems.length} need a second look`} variant={offItems.length ? 'red' : 'green'} />
            <Badge label={`${notDone.length} not finished`} variant={notDone.length ? 'yellow' : 'green'} />
          </HStack>

          <VStack gap={2}>
            {offItems.length === 0 && notDone.length === 0 && <Banner status="success" title="Everything looks right. Ready to submit." />}
            {offItems.map((r) => {
              const m = measure(r)!
              return (
                <Card key={r.item} padding={3} variant={levelColor[varianceLevel(m.counted, m.expected)]}>
                  <HStack gap={3} vAlign="center">
                    <VStack gap={0.5} style={{ flex: 1 }}>
                      <Text type="large" weight="semibold">{r.item}</Text>
                      <Text color="secondary">You counted {amount(m.counted, m.uom, r.perCase)} · expected {amount(m.expected, m.uom, r.perCase)}</Text>
                      {m.areas.length > 1 && <Text type="supporting" color="secondary">📍 {m.areas.map((a) => `${a.area}: ${a.counted_qty}`).join(' · ')}</Text>}
                      <Status {...gapStatus(m.counted, m.expected, m.uom, r.perCase)} />
                    </VStack>
                    <Button label="↻ Recount" size="lg" onClick={() => recount(r.item)} />
                  </HStack>
                </Card>
              )
            })}
            {notDone.map((r) => (
              <Card key={r.item} padding={3}>
                <HStack gap={3} vAlign="center">
                  <VStack gap={0.5} style={{ flex: 1 }}>
                    <Text type="large" weight="semibold">{r.item}</Text>
                    <Text color="secondary">
                      Not counted in: {r.locations.filter((l) => !isEntered(r.entries[l])).join(', ')}
                    </Text>
                  </VStack>
                  <Button label="Count now" size="lg" onClick={() => countLater(r.item)} />
                </HStack>
              </Card>
            ))}
          </VStack>

          {notDone.length > 0 && <Text color="secondary">Items not counted are left off this form. Places left blank for a counted item are saved as zero.</Text>}
          {error && <Banner status="error" title={error} />}
          <div style={stickyBar}><HStack gap={3} justify="between" vAlign="center">
            <Button label="← Back to counting" variant="ghost" size="lg" onClick={() => setPhase('count')} />
            <Button label={isSaving ? 'Submitting…' : `Submit count (${finished.length + rows.filter((r) => measure(r) && !finished.includes(r)).length} items)`}
              variant="primary" size="lg" onClick={save} isDisabled={isSaving} />
          </HStack></div>
        </VStack>
      </Page>
    )
  }

  // ---------------- 1. Count, one location at a time ----------------
  const here = location ? itemsAt(location) : []
  return (
    <Page title={`📋 Stock count · ${today()}`}
      subtitle="Go shelf by shelf. Type full cases, and loose units from an open case. Enter moves down. Type 0 if there is none; leave a box empty if not counted yet. Your count is kept if you leave this page."
      onBack={onClose}>
      <VStack gap={4}>
        {currentShift === null && (
          <Banner status="warning" title="No count window is open right now (7–9 AM, 4–6 PM, 8–10 PM). You can still count, but it won't cover a shift." />
        )}
        <HStack gap={6} vAlign="end" wrap="wrap">
          <VStack gap={0.5}>
            <Text weight="semibold">👤 {countedBy}</Text>
            <Text color="secondary">Started at {clock(startedAt)}</Text>
          </VStack>
          {currentShift !== undefined && (
            <Badge label={currentShift ? `🕒 Counting for: ${shiftLabel(currentShift)}` : '🕒 Outside count window'} variant={currentShift ? 'blue' : 'yellow'} />
          )}
          <VStack gap={1} style={{ flex: 1, minWidth: 260 }}>
            <ProgressBar label="Progress" value={done} max={Math.max(totalBoxes, 1)} hasValueLabel formatValueLabel={(v, m) => `${v} of ${m} counted`} />
          </VStack>
        </HStack>

        {/* Location tabs and column titles stay on screen while the list scrolls */}
        <div style={stickyTop}><VStack gap={3}>
        <SegmentedControl label="Location" value={location ?? ''} onChange={goTo} size="lg">
          {route.map((loc, i) => {
            const d = doneAt(loc)
            const n = itemsAt(loc).length
            return <SegmentedControlItem key={loc} value={loc} label={`${d === n ? '✓' : `${i + 1}.`} ${loc} ${d}/${n}`} />
          })}
        </SegmentedControl>

        {/* Column titles, lined up with the boxes below */}
        <HStack gap={3} style={{ padding: '0 16px' }}>
          <Text weight="semibold" color="secondary" style={{ width: 28 }}>#</Text>
          <Text weight="semibold" color="secondary" style={{ flex: 1 }}>Item on the shelf</Text>
          <Text weight="semibold" color="secondary" style={{ width: 150 }}>Full cases</Text>
          <Text weight="semibold" color="secondary" style={{ width: 150 }}>Loose units</Text>
        </HStack>
        </VStack></div>

        <div data-count-list>
          <VStack gap={1}>
            {here.map((r, i) => {
              const entry = r.entries[location!] ?? {}
              const counted = isEntered(entry)
              const earlier = r.locations.filter((l) => l !== location && isEntered(r.entries[l]))
              const others = r.locations.filter((l) => l !== location)
              return (
                <div key={r.item} data-row={r.item}>
                  <Card padding={2} variant={r.item === highlight ? 'blue' : 'default'}>
                    <HStack gap={3} vAlign="center">
                      <Text color="secondary" style={{ width: 28, textAlign: 'center' }}>{counted ? '✓' : i + 1}</Text>
                      <VStack gap={0} style={{ flex: 1, minWidth: 0 }}>
                        <Text weight="semibold">{r.item}</Text>
                        <Text type="supporting" color="secondary">
                          {r.packSize}
                          {earlier.length > 0
                            ? ` · already counted in ${earlier.join(', ')}`
                            : others.length > 0 ? ` · also in ${others.join(', ')}` : ''}
                        </Text>
                      </VStack>
                      <div style={{ width: 150 }}>
                        <TextInput label={`Full cases of ${r.item}`} isLabelHidden value={asText(entry.cases)} placeholder=""
                          inputMode="numeric" enterKeyHint="next" onKeyDown={focusNextBox}
                          onChange={(t) => setEntry(r.item, location!, { cases: toNumber(t) })} />
                      </div>
                      <div style={{ width: 150 }}>
                        {r.perCase > 1 ? (
                          <TextInput label={`Loose units of ${r.item}`} isLabelHidden value={asText(entry.each)} placeholder=""
                            inputMode="numeric" enterKeyHint="next" onKeyDown={focusNextBox}
                            onChange={(t) => setEntry(r.item, location!, { each: toNumber(t) })}
                            status={(entry.each ?? 0) >= r.perCase ? { type: 'warning', message: 'A full case or more. Add it to Full cases.' } : undefined}
                            statusVariant="tooltip" />
                        ) : (
                          <Text type="supporting" color="secondary">Whole cases only</Text>
                        )}
                      </div>
                    </HStack>
                  </Card>
                </div>
              )
            })}
          </VStack>
        </div>

        {error && <Banner status="error" title={error} />}

        <div style={stickyBar}>
          <HStack gap={3} justify="between" vAlign="center">
            <HStack gap={3} vAlign="center">
              <Button label="Discard count" variant="ghost" size="lg" onClick={discard} />
              <Text weight="semibold">{done} of {totalBoxes} counted</Text>
            </HStack>
            <HStack gap={3}>
              {nextLocation && <Button label={`Next: ${nextLocation} →`} size="lg" onClick={() => { goTo(nextLocation); window.scrollTo({ top: 0 }) }} />}
              <Button label="Review & submit →" variant="primary" size="lg" onClick={toReview} />
            </HStack>
          </HStack>
        </div>
      </VStack>
    </Page>
  )
}
