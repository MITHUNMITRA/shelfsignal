// ======================================================================
// Order history: every order this store placed, its status, and checking
// in a delivery. What arrives becomes the invoice for the order (Invoices page).
// ======================================================================

import { useEffect, useState } from 'react'
import { VStack } from '@astryxdesign/core/VStack'
import { HStack } from '@astryxdesign/core/HStack'
import { Heading } from '@astryxdesign/core/Heading'
import { Text } from '@astryxdesign/core/Text'
import { Card } from '@astryxdesign/core/Card'
import { Badge } from '@astryxdesign/core/Badge'
import { Banner } from '@astryxdesign/core/Banner'
import { Button } from '@astryxdesign/core/Button'
import { Drawer } from '@astryxdesign/core/Drawer'
import { Selector } from '@astryxdesign/core/Selector'
import { TextInput } from '@astryxdesign/core/TextInput'
import { Table, proportional, useTablePagination, useTableSortable, useTableSortableState } from '@astryxdesign/core/Table'
import { SegmentedControl, SegmentedControlItem } from '@astryxdesign/core/SegmentedControl'
import { getJSON, postJSON, today, type Order } from '../api'
import { Panel, Stat } from './Stat'
import { clock, money, money2, shortDate } from './countMath'

const STATUS: Record<Order['status'], { label: string; variant: 'blue' | 'green' | 'neutral' }> = {
  ordered: { label: 'Ordered', variant: 'blue' },
  received: { label: 'Received', variant: 'green' },
  cancelled: { label: 'Cancelled', variant: 'neutral' },
}
const PAGE_SIZE = 10
const cameShort = (o: Order) => o.status === 'received' && o.lines.some((l) => (l.qty_received ?? 0) < l.qty)
const isLate = (o: Order) => o.status === 'ordered' && o.delivery_date < today()

type Row = Order & { items: number }

export function OrderHistory({ storeId, onSaved }: { storeId: number; onSaved: (message: string) => void }) {
  const [orders, setOrders] = useState<Order[]>([])
  const [opened, setOpened] = useState<Order>()
  const [show, setShow] = useState('all')
  const [vendor, setVendor] = useState('All vendors')
  const [page, setPage] = useState(1)

  const load = () => getJSON<Order[]>(`/stores/${storeId}/orders?days=60`).then(setOrders)
  useEffect(() => { load() }, [storeId]) // eslint-disable-line react-hooks/exhaustive-deps

  const open = orders.filter((o) => o.status === 'ordered')
  const dueToday = open.filter((o) => o.delivery_date <= today())
  const monthAgo = new Date(new Date(`${today()}T00:00`).getTime() - 30 * 86400000).toISOString()
  const received30 = orders.filter((o) => o.status === 'received' && o.received_at && o.received_at >= monthAgo)
  const short = orders.filter(cameShort)

  const rows: Row[] = orders
    .filter((o) => show === 'all' || (show === 'short' ? cameShort(o) : o.status === show))
    .filter((o) => vendor === 'All vendors' || o.vendor === vendor)
    .map((o) => ({ ...o, items: o.lines.length }))
  const { sortedData, sortConfig } = useTableSortableState<Row>({ data: rows, defaultSort: [{ sortKey: 'ordered_at', direction: 'descending' }] })
  const sortPlugin = useTableSortable<Row>(sortConfig)
  const pagePlugin = useTablePagination<Row>({ page, onPageChange: setPage, totalItems: sortedData.length, pageSize: PAGE_SIZE })
  const pageRows = sortedData.slice((page - 1) * PAGE_SIZE, page * PAGE_SIZE)

  return (
    <VStack gap={5}>
      <HStack gap={4} wrap="wrap">
        <Stat label="Open orders" value={String(open.length)} note={money(open.reduce((n, o) => n + o.total, 0))} variant={open.length ? 'blue' : 'default'} />
        <Stat label="Due today or late" value={String(dueToday.length)} note="Check these in when the truck comes" variant={dueToday.length ? 'yellow' : 'default'} />
        <Stat label="Received, 30 days" value={money(received30.reduce((n, o) => n + (o.total_received ?? 0), 0))} note={`${received30.length} deliveries`} />
        <Stat label="Deliveries that came short" value={String(short.length)} note="Ask the vendor for a credit" variant={short.length ? 'red' : 'green'} />
      </HStack>

      {dueToday.length > 0 && (
        <VStack gap={2}>
          <Heading level={3}>🚚 Arriving today</Heading>
          {dueToday.map((o) => (
            <Card key={o.id} padding={3} variant={isLate(o) ? 'yellow' : 'blue'}>
              <HStack gap={3} vAlign="center">
                <VStack gap={0} style={{ flex: 1 }}>
                  <Text weight="semibold">Order #{o.id} · {o.vendor} · {o.lines.length} item(s) · {money2(o.total)}</Text>
                  <Text type="supporting" color="secondary">{isLate(o) ? `Was due ${shortDate(o.delivery_date)}` : 'Due today'} · ordered by {o.ordered_by}</Text>
                </VStack>
                <Button label="Check in delivery →" variant="primary" size="lg" onClick={() => setOpened(o)} />
              </HStack>
            </Card>
          ))}
        </VStack>
      )}

      <HStack gap={4} vAlign="center" wrap="wrap">
        <SegmentedControl label="Show" value={show} onChange={(v) => { setShow(v); setPage(1) }} size="lg">
          <SegmentedControlItem value="all" label={`All (${orders.length})`} />
          <SegmentedControlItem value="ordered" label={`Open (${open.length})`} />
          <SegmentedControlItem value="received" label="Received" />
          <SegmentedControlItem value="short" label={`Came short (${short.length})`} />
          <SegmentedControlItem value="cancelled" label="Cancelled" />
        </SegmentedControl>
        <Selector label="Vendor" isLabelHidden options={['All vendors', ...new Set(orders.map((o) => o.vendor))]} value={vendor}
          onChange={(v) => { setVendor(v ?? 'All vendors'); setPage(1) }} size="lg" width={260} />
      </HStack>

      <Panel>
        <Table
          data={pageRows}
          idKey="id"
          hasHover
          density="spacious"
          plugins={{ sort: sortPlugin, pagination: pagePlugin }}
          columns={[
            {
              key: 'ordered_at', header: 'Order', sortable: true, width: proportional(1.5),
              renderCell: (o) => (
                <VStack gap={0} hAlign="start">
                  <Button variant="ghost" label={`🛒 #${o.id} · ${o.vendor} ›`} onClick={() => setOpened(o)} />
                  <Text type="supporting" color="secondary">&nbsp;&nbsp;{o.ordered_by} · {shortDate(o.ordered_at.slice(0, 10))}, {clock(o.ordered_at)}</Text>
                </VStack>
              ),
            },
            { key: 'delivery_date', header: 'Delivery', sortable: true, width: proportional(0.7), renderCell: (o) => <Text>{shortDate(o.delivery_date)}</Text> },
            { key: 'items', header: 'Items', sortable: true, align: 'end', width: proportional(0.5) },
            {
              key: 'status', header: 'Status', sortable: true, width: proportional(0.9),
              renderCell: (o) => (
                <VStack gap={0} hAlign="start">
                  <Badge label={STATUS[o.status].label} variant={STATUS[o.status].variant} />
                  {cameShort(o) && <Badge label="Came short" variant="red" />}
                  {isLate(o) && <Badge label="Late" variant="yellow" />}
                </VStack>
              ),
            },
            { key: 'invoice', header: 'Invoice', width: proportional(0.6), renderCell: (o) => <Text color={o.invoice ? undefined : 'secondary'}>{o.invoice ?? '—'}</Text> },
            {
              key: 'total', header: 'Total', sortable: true, align: 'end', width: proportional(0.8),
              renderCell: (o) => (
                <VStack gap={0} hAlign="end">
                  <Text weight="semibold">{money2(o.total_received ?? o.total)}</Text>
                  {cameShort(o) && <Text type="supporting" color="secondary">ordered {money2(o.total)}</Text>}
                </VStack>
              ),
            },
          ]}
        />
      </Panel>

      <Drawer isOpen={opened !== undefined} onOpenChange={(isOpen) => !isOpen && setOpened(undefined)} label="Order" width={720} padding={6}>
        {opened && <OrderDetail key={opened.id} order={opened} onDone={(message) => { setOpened(undefined); load(); onSaved(message) }} />}
      </Drawer>
    </VStack>
  )
}

function OrderDetail({ order: o, onDone }: { order: Order; onDone: (message: string) => void }) {
  const canReceive = o.status === 'ordered'
  const [arrived, setArrived] = useState<Record<number, string>>(() => Object.fromEntries(o.lines.map((l) => [l.id, String(l.qty)])))
  const [invoice, setInvoice] = useState('')
  const [error, setError] = useState<string>()

  async function receive() {
    setError(undefined)
    try {
      const done = await postJSON<Order>(`/orders/${o.id}/receive`, {
        invoice: invoice || null,
        lines: o.lines.map((l) => ({ line_id: l.id, qty_received: Number(arrived[l.id] || 0) })),
      })
      onDone(cameShort(done)
        ? `Checked in order #${o.id}: it came short by ${money2(done.total - (done.total_received ?? 0))}. Saved as invoice ${done.invoice}.`
        : `Checked in order #${o.id}: everything arrived. Saved as invoice ${done.invoice}.`)
    } catch (e) { setError(String(e)) }
  }
  async function cancel() {
    try {
      await postJSON<Order>(`/orders/${o.id}/cancel`, {})
      onDone(`Cancelled order #${o.id} to ${o.vendor}.`)
    } catch (e) { setError(String(e)) }
  }

  return (
    <VStack gap={4}>
      <VStack gap={1}>
        <Heading level={2}>🛒 Order #{o.id} · {o.vendor}</Heading>
        <Text color="secondary">Ordered by {o.ordered_by}, {shortDate(o.ordered_at.slice(0, 10))} {clock(o.ordered_at)} · delivery {shortDate(o.delivery_date)}</Text>
        {o.received_at && <Text color="secondary">Received by {o.received_by}, {clock(o.received_at)} · invoice {o.invoice}</Text>}
        <HStack gap={2}><Badge label={STATUS[o.status].label} variant={STATUS[o.status].variant} />{cameShort(o) && <Badge label="Came short" variant="red" />}</HStack>
      </VStack>

      {canReceive && (
        <>
          <Banner status="info" title="Count what came off the truck. Change a number only if it's different from what was ordered." />
          <div style={{ maxWidth: 320 }}><TextInput label="Vendor's invoice number (optional)" value={invoice} onChange={setInvoice} placeholder={`PO-${o.id}`} /></div>
        </>
      )}

      <VStack gap={2}>
        {o.lines.map((l) => {
          const short = l.qty_received !== null && l.qty_received < l.qty
          return (
            <Card key={l.id} padding={3} variant={short ? 'red' : 'default'}>
              <HStack gap={3} vAlign="center">
                <VStack gap={0} style={{ flex: 1 }}>
                  <Text weight="semibold">{l.item}</Text>
                  <Text type="supporting" color="secondary">
                    Ordered {l.qty} cs{l.qty_received !== null ? ` · arrived ${l.qty_received} cs` : ''} · {money2(l.case_cost)} a case
                  </Text>
                </VStack>
                {canReceive ? (
                  <div style={{ width: 140 }}>
                    <TextInput label="Arrived (cases)" value={arrived[l.id]} inputMode="numeric"
                      onChange={(v) => setArrived((a) => ({ ...a, [l.id]: v.replace(/\D/g, '') }))} />
                  </div>
                ) : <Text weight="semibold">{money2((l.qty_received ?? l.qty) * l.case_cost)}</Text>}
              </HStack>
            </Card>
          )
        })}
      </VStack>

      <HStack justify="end"><Text weight="semibold">Total {money2(o.total_received ?? o.total)}</Text></HStack>
      {error && <Banner status="error" title={error} />}
      {canReceive && <Button label="Confirm delivery" variant="primary" size="lg" onClick={receive} />}
      {canReceive && <Button label="Cancel this order" size="lg" onClick={cancel} />}
    </VStack>
  )
}
