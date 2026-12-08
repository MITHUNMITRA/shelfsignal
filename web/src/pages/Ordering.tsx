// ======================================================================
// Order from a vendor. The order guide lists everything the vendor sells,
// with what's on the shelf (latest count), what's already on order, the par
// level, and a suggested quantity: par - on hand - on order.
// Type cases (Enter moves down), or take every suggestion with one click.
// ======================================================================

import { useEffect, useState } from 'react'
import { VStack } from '@astryxdesign/core/VStack'
import { HStack } from '@astryxdesign/core/HStack'
import { Text } from '@astryxdesign/core/Text'
import { Badge } from '@astryxdesign/core/Badge'
import { Banner } from '@astryxdesign/core/Banner'
import { Button } from '@astryxdesign/core/Button'
import { TextInput } from '@astryxdesign/core/TextInput'
import { DateInput } from '@astryxdesign/core/DateInput'
import type { ComponentProps } from 'react'
type ISODateString = NonNullable<ComponentProps<typeof DateInput>['value']>
import { Table, proportional } from '@astryxdesign/core/Table'
import { SegmentedControl, SegmentedControlItem } from '@astryxdesign/core/SegmentedControl'
import { getJSON, postJSON, type Order, type OrderGuideLine } from '../api'
import { money2, shortDate } from './countMath'
import { Panel } from './Stat'

const tomorrow = () => new Date(Date.now() + 86400000).toLocaleDateString('en-CA')
const stickyBar: React.CSSProperties = {
  position: 'sticky', bottom: 0, zIndex: 2, padding: '12px 0',
  background: 'var(--color-background-body)', borderTop: '1px solid var(--color-neutral)',
}

export function Ordering({ storeId, onSaved }: { storeId: number; onSaved: (message: string) => void }) {
  const [vendors, setVendors] = useState<string[]>([])
  const [vendor, setVendor] = useState<string>()
  const [guide, setGuide] = useState<OrderGuideLine[]>([])
  const [qty, setQty] = useState<Record<string, number>>({}) // item -> cases to order
  const [deliveryDate, setDeliveryDate] = useState<string>(tomorrow())
  const [show, setShow] = useState('suggested')
  const [search, setSearch] = useState('')
  const [error, setError] = useState<string>()
  const [isSaving, setIsSaving] = useState(false)

  useEffect(() => { getJSON<string[]>('/vendors').then((v) => { setVendors(v); setVendor((cur) => cur ?? v.find((n) => n.startsWith('Summit')) ?? v[0]) }) }, [])
  useEffect(() => {
    if (!vendor) return
    getJSON<OrderGuideLine[]>(`/stores/${storeId}/order-guide?vendor=${encodeURIComponent(vendor)}`).then(setGuide)
  }, [storeId, vendor])

  const pickVendor = (v: string) => { setVendor(v); setQty({}); setError(undefined) }
  const ordered = guide.filter((g) => (qty[g.item] ?? 0) > 0)
  const total = ordered.reduce((n, g) => n + qty[g.item] * g.case_cost, 0)
  const rows = guide.filter((g) =>
    (show === 'all' || (show === 'suggested' ? g.suggested > 0 || (qty[g.item] ?? 0) > 0 : (qty[g.item] ?? 0) > 0)) &&
    g.item.toLowerCase().includes(search.toLowerCase()))
  const suggestedCount = guide.filter((g) => g.suggested > 0).length

  function takeSuggestions() {
    setQty((cur) => ({ ...cur, ...Object.fromEntries(guide.filter((g) => g.suggested > 0).map((g) => [g.item, g.suggested])) }))
  }
  function focusNext(e: React.KeyboardEvent<HTMLInputElement>) {
    if (e.key !== 'Enter') return
    const boxes = [...document.querySelectorAll<HTMLInputElement>('[data-order-guide] input')]
    const next = boxes[boxes.indexOf(e.currentTarget) + 1]
    if (next) { e.preventDefault(); next.focus(); next.select() }
  }

  async function submit() {
    setError(undefined)
    setIsSaving(true)
    try {
      const o = await postJSON<Order>('/orders', {
        store_id: storeId, vendor, delivery_date: deliveryDate,
        lines: ordered.map((g) => ({ item: g.item, qty: qty[g.item] })),
      })
      onSaved(`Order #${o.id} sent to ${o.vendor}: ${o.lines.length} item(s), ${money2(o.total)}, arriving ${shortDate(o.delivery_date)}. Find it under Order history.`)
      setQty({})
      getJSON<OrderGuideLine[]>(`/stores/${storeId}/order-guide?vendor=${encodeURIComponent(vendor!)}`).then(setGuide)
    } catch (e) {
      setError(String(e))
    } finally {
      setIsSaving(false)
    }
  }

  return (
    <VStack gap={5}>
      <HStack gap={4} vAlign="end" wrap="wrap">
        <SegmentedControl label="Vendor" value={vendor ?? ''} onChange={pickVendor} size="lg">
          {vendors.map((v) => <SegmentedControlItem key={v} value={v} label={v} />)}
        </SegmentedControl>
        <div style={{ width: 200 }}><DateInput label="Delivery date" value={deliveryDate as ISODateString} onChange={(v) => v && setDeliveryDate(v)} size="lg" /></div>
      </HStack>

      <HStack gap={4} vAlign="center" wrap="wrap">
        <SegmentedControl label="Show" value={show} onChange={setShow} size="lg">
          <SegmentedControlItem value="suggested" label={`Suggested (${suggestedCount})`} />
          <SegmentedControlItem value="all" label={`Everything ${vendor ?? ''} sells (${guide.length})`} />
          <SegmentedControlItem value="cart" label={`On this order (${ordered.length})`} />
        </SegmentedControl>
        <div style={{ width: 240 }}><TextInput label="Search" isLabelHidden placeholder="Find an item" value={search} onChange={setSearch} size="lg" /></div>
        <Button label={`Use all ${suggestedCount} suggestions`} size="lg" onClick={takeSuggestions} isDisabled={!suggestedCount} />
      </HStack>
      <Text color="secondary">Suggested = par − on hand − already on order. Par is 1.5× a typical delivery over the last 4 weeks. On hand comes from the latest count.</Text>

      <div data-order-guide>
        <Panel>
          <Table
            data={rows}
            idKey="item"
            density="spacious"
            columns={[
              {
                key: 'item', header: 'Item', width: proportional(1.6),
                renderCell: (g) => (
                  <VStack gap={0}>
                    <Text weight="semibold">{g.item}</Text>
                    <Text type="supporting" color="secondary">{g.pack} · {money2(g.case_cost)} a case</Text>
                  </VStack>
                ),
              },
              {
                key: 'on_hand', header: 'On hand', align: 'end', width: proportional(0.8),
                renderCell: (g) => (
                  <VStack gap={0} hAlign="end">
                    <Text>{g.on_hand}</Text>
                    <Text type="supporting" color="secondary">{g.counted_on ? `counted ${shortDate(g.counted_on)}` : 'not counted'}</Text>
                  </VStack>
                ),
              },
              { key: 'on_order', header: 'On order', align: 'end', width: proportional(0.6), renderCell: (g) => <Text>{g.on_order || '—'}</Text> },
              { key: 'par', header: 'Par', align: 'end', width: proportional(0.5), renderCell: (g) => <Text>{g.par || '—'}</Text> },
              {
                key: 'suggested', header: 'Suggested', align: 'end', width: proportional(0.7),
                renderCell: (g) => g.suggested > 0 ? <Badge label={`${g.suggested} cs`} variant="blue" /> : <Text color="secondary">—</Text>,
              },
              {
                key: 'case_cost', header: 'Order (cases)', width: proportional(0.9),
                renderCell: (g) => (
                  <TextInput label={`Cases of ${g.item}`} isLabelHidden inputMode="numeric" onKeyDown={focusNext}
                    value={qty[g.item] ? String(qty[g.item]) : ''}
                    onChange={(t) => setQty((cur) => ({ ...cur, [g.item]: Number(t.replace(/\D/g, '') || 0) }))} />
                ),
              },
              {
                key: 'pack', header: 'Line total', align: 'end', width: proportional(0.7),
                renderCell: (g) => <Text weight="semibold">{qty[g.item] ? money2(qty[g.item] * g.case_cost) : ''}</Text>,
              },
            ]}
          />
        </Panel>
      </div>
      {rows.length === 0 && <Banner status="info" title={show === 'cart' ? 'Nothing on this order yet.' : 'Nothing to suggest. Switch to “Everything” to order any item.'} />}

      {error && <Banner status="error" title={error} />}
      <div style={stickyBar}>
        <HStack gap={3} justify="between" vAlign="center">
          <Text weight="semibold">{ordered.length} item(s) · {ordered.reduce((n, g) => n + qty[g.item], 0)} cases · {money2(total)}</Text>
          <HStack gap={3}>
            {ordered.length > 0 && <Button label="Clear" variant="ghost" size="lg" onClick={() => setQty({})} />}
            <Button label={isSaving ? 'Sending…' : `Send order to ${vendor ?? ''}`} variant="primary" size="lg" onClick={submit} isDisabled={isSaving || !ordered.length} />
          </HStack>
        </HStack>
      </div>
    </VStack>
  )
}
