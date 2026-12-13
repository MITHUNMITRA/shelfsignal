// ======================================================================
// Transfers: send stock to another store in the same market, and receive
// what other stores send you. Only "transferable" items can be sent.
//   Sent      -> "In transit" until the other store confirms it
//   Received  -> the other store says what actually arrived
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
import { Table, proportional, useTablePagination } from '@astryxdesign/core/Table'
import { SegmentedControl, SegmentedControlItem } from '@astryxdesign/core/SegmentedControl'
import { getJSON, postJSON, type CatalogItem, type StoreBrief, type Transfer } from '../api'
import { eachPerCase } from '../analysis'
import { AddItem } from './AddItem'
import { Panel, Stat } from './Stat'
import { clock, money, money2, qtyText, valueOf } from './countMath'

type Line = { key: number; item: string; qty: number; uom: 'case' | 'each'; value: number | null; perCase: number }

const STATUS: Record<Transfer['status'], { label: string; variant: 'blue' | 'green' | 'neutral' | 'red' }> = {
  in_transit: { label: 'In transit', variant: 'blue' },
  received: { label: 'Received', variant: 'green' },
  cancelled: { label: 'Cancelled', variant: 'neutral' },
}
const PAGE_SIZE = 10
const when = (iso: string) => `${new Date(iso).toLocaleDateString('en-US', { month: 'short', day: 'numeric' })}, ${clock(iso)}`
const hasGap = (t: Transfer) => t.status === 'received' && t.lines.some((l) => l.qty_received !== l.qty_sent)

export function Transfers({ storeId, catalog, onSaved }: { storeId: number; catalog: CatalogItem[]; onSaved: (message: string) => void }) {
  const [transfers, setTransfers] = useState<Transfer[]>([])
  const [partners, setPartners] = useState<StoreBrief[]>([])
  const [opened, setOpened] = useState<Transfer>()
  const [show, setShow] = useState('all')
  const [page, setPage] = useState(1)

  // The transfer being put together
  const [to, setTo] = useState<string>()
  const [lines, setLines] = useState<Line[]>([])
  const [note, setNote] = useState('')
  const [error, setError] = useState<string>()
  const [isSaving, setIsSaving] = useState(false)

  const load = () => getJSON<Transfer[]>(`/stores/${storeId}/transfers?days=30`).then(setTransfers)
  useEffect(() => {
    load()
    getJSON<StoreBrief[]>(`/stores/${storeId}/transfer-partners`).then(setPartners)
  }, [storeId]) // eslint-disable-line react-hooks/exhaustive-deps

  const perCaseOf = (item: string) => eachPerCase(catalog.find((c) => c.name === item)?.unit)
  const incoming = transfers.filter((t) => t.to_store_id === storeId)
  const outgoing = transfers.filter((t) => t.from_store_id === storeId)
  const waiting = incoming.filter((t) => t.status === 'in_transit')
  const onTheRoad = outgoing.filter((t) => t.status === 'in_transit')
  const sum = (list: Transfer[], pick: (t: Transfer) => number) => list.reduce((n, t) => n + pick(t), 0)
  const receivedIn = incoming.filter((t) => t.status === 'received')
  const receivedOut = outgoing.filter((t) => t.status === 'received')
  const gaps = transfers.filter(hasGap)

  async function send() {
    setError(undefined)
    setIsSaving(true)
    try {
      const t = await postJSON<Transfer>('/transfers', {
        from_store_id: storeId, to_store_id: Number(to), note,
        lines: lines.map(({ item, qty, uom }) => ({ item, qty, uom })),
      })
      onSaved(`Sent transfer #${t.id} to ${t.to_store}: ${lines.length} item(s) worth ${money2(t.value_sent)}.`)
      setLines([]); setNote(''); setTo(undefined)
      load()
    } catch (e) {
      setError(String(e))
    } finally {
      setIsSaving(false)
    }
  }

  const rows = transfers.filter((t) =>
    show === 'all' || (show === 'in' ? t.to_store_id === storeId : show === 'out' ? t.from_store_id === storeId : hasGap(t)))
  const pagePlugin = useTablePagination<Transfer>({ page, onPageChange: setPage, totalItems: rows.length, pageSize: PAGE_SIZE })
  const pageRows = rows.slice((page - 1) * PAGE_SIZE, page * PAGE_SIZE)

  return (
    <VStack gap={6}>
      <HStack gap={4} wrap="wrap">
        <Stat label="Waiting for you to receive" value={String(waiting.length)} note={money(sum(waiting, (t) => t.value_sent))} variant={waiting.length ? 'blue' : 'default'} />
        <Stat label="Sent, still on the way" value={String(onTheRoad.length)} note={money(sum(onTheRoad, (t) => t.value_sent))} />
        <Stat label="Received in, 30 days" value={money(sum(receivedIn, (t) => t.value_received ?? 0))} note={`Sent out: ${money(sum(receivedOut, (t) => t.value_received ?? 0))}`} />
        <Stat label="Arrived different from sent" value={String(gaps.length)} note="Check these with the other store" variant={gaps.length ? 'red' : 'green'} />
      </HStack>

      {/* ----- Waiting to be received ----- */}
      {waiting.length > 0 && (
        <VStack gap={2}>
          <Heading level={3}>📥 Waiting for you to receive</Heading>
          {waiting.map((t) => (
            <Card key={t.id} padding={3} variant="blue">
              <HStack gap={3} vAlign="center">
                <VStack gap={0} style={{ flex: 1 }}>
                  <Text weight="semibold">#{t.id} from {t.from_store} · {t.lines.length} item(s) · {money2(t.value_sent)}</Text>
                  <Text type="supporting" color="secondary">Sent by {t.sent_by}, {when(t.sent_at)}{t.note ? ` · “${t.note}”` : ''}</Text>
                </VStack>
                <Button label="Check in →" variant="primary" size="lg" onClick={() => setOpened(t)} />
              </HStack>
            </Card>
          ))}
        </VStack>
      )}

      {/* ----- Send stock ----- */}
      <Panel tight={false}>
        <VStack gap={4}>
          <VStack gap={1}>
            <Heading level={3}>📤 Send stock to another store</Heading>
            <Text color="secondary">Pick the store, add the items going on the truck, then send. Only stores in your market are listed.</Text>
          </VStack>
          <Selector label="Send to" options={partners.map((p) => ({ value: String(p.store_id), label: `${p.store} · ${p.city}` }))}
            value={to} onChange={(v) => setTo(v ?? undefined)} size="lg" width={320} placeholder="Pick a store" hasSearch />
          <AddItem items={catalog.filter((c) => c.transferable)} addLabel="Add to transfer"
            onAdd={(item, qty, uom) => {
              const perCase = eachPerCase(item.unit)
              setLines((all) => [...all, { key: Date.now(), item: item.name, qty, uom, perCase, value: valueOf(qty, uom, item.case_cost, perCase) }])
            }} />
          {lines.length > 0 && (
            <VStack gap={2}>
              {lines.map((l) => (
                <Card key={l.key} padding={3}>
                  <HStack gap={3} vAlign="center">
                    <VStack gap={0} style={{ flex: 1 }}>
                      <Text weight="semibold">{l.item}</Text>
                      <Text type="supporting" color="secondary">{qtyText(l.qty, l.uom, l.perCase)}</Text>
                    </VStack>
                    <Text weight="semibold">{money2(l.value)}</Text>
                    <Button label="Remove" variant="ghost" onClick={() => setLines((all) => all.filter((x) => x.key !== l.key))} />
                  </HStack>
                </Card>
              ))}
              <div style={{ maxWidth: 520 }}><TextInput label="Note for the other store (optional)" value={note} onChange={setNote} size="lg" /></div>
              {error && <Banner status="error" title={error} />}
              <HStack gap={3} justify="end" vAlign="center">
                <Text weight="semibold">Total {money2(lines.reduce((n, l) => n + (l.value ?? 0), 0))}</Text>
                <Button label={isSaving ? 'Sending…' : to ? `Send to ${partners.find((p) => String(p.store_id) === to)?.store}` : 'Pick a store first'}
                  variant="primary" size="lg" onClick={send} isDisabled={isSaving || !to} />
              </HStack>
            </VStack>
          )}
        </VStack>
      </Panel>

      {/* ----- History ----- */}
      <VStack gap={3}>
        <HStack gap={4} vAlign="center" wrap="wrap">
          <Heading level={3}>Transfers, last 30 days</Heading>
          <SegmentedControl label="Show" value={show} onChange={(v) => { setShow(v); setPage(1) }} size="lg">
            <SegmentedControlItem value="all" label={`All (${transfers.length})`} />
            <SegmentedControlItem value="in" label={`Coming in (${incoming.length})`} />
            <SegmentedControlItem value="out" label={`Going out (${outgoing.length})`} />
            <SegmentedControlItem value="gaps" label={`Arrived different (${gaps.length})`} />
          </SegmentedControl>
        </HStack>
        <Panel>
          <Table
            data={pageRows}
            idKey="id"
            hasHover
            density="spacious"
            plugins={{ pagination: pagePlugin }}
            columns={[
              {
                key: 'id', header: 'Transfer', width: proportional(1.2),
                renderCell: (t) => {
                  const isIn = t.to_store_id === storeId
                  return (
                    <VStack gap={0} hAlign="start">
                      <Button variant="ghost" label={`${isIn ? '📥 From' : '📤 To'} ${isIn ? t.from_store : t.to_store} ›`} onClick={() => setOpened(t)} />
                      <Text type="supporting" color="secondary">&nbsp;&nbsp;#{t.id} · {when(t.sent_at)}</Text>
                    </VStack>
                  )
                },
              },
              {
                key: 'lines', header: 'Items', width: proportional(1.4),
                renderCell: (t) => <Text type="supporting">{t.lines.map((l) => `${l.item} (${qtyText(l.qty_sent, l.uom, perCaseOf(l.item))})`).join(', ')}</Text>,
              },
              {
                key: 'status', header: 'Status', width: proportional(0.9),
                renderCell: (t) => (
                  <VStack gap={0} hAlign="start">
                    <Badge label={STATUS[t.status].label} variant={STATUS[t.status].variant} />
                    {hasGap(t) && <Badge label="Arrived different" variant="red" />}
                  </VStack>
                ),
              },
              {
                key: 'value_sent', header: 'Value', align: 'end', width: proportional(0.7),
                renderCell: (t) => (
                  <VStack gap={0} hAlign="end">
                    <Text weight="semibold">{money2(t.value_received ?? t.value_sent)}</Text>
                    {hasGap(t) && <Text type="supporting" color="secondary">sent {money2(t.value_sent)}</Text>}
                  </VStack>
                ),
              },
            ]}
          />
        </Panel>
      </VStack>

      <Drawer isOpen={opened !== undefined} onOpenChange={(open) => !open && setOpened(undefined)} label="Transfer" width={720} padding={6}>
        {opened && (
          <TransferDetail key={opened.id} transfer={opened} storeId={storeId} perCaseOf={perCaseOf}
            onDone={(message) => { setOpened(undefined); load(); onSaved(message) }} />
        )}
      </Drawer>
    </VStack>
  )
}

// One transfer: its lines, and (for the receiving store) the check-in form
function TransferDetail({ transfer: t, storeId, perCaseOf, onDone }: {
  transfer: Transfer; storeId: number; perCaseOf: (item: string) => number; onDone: (message: string) => void
}) {
  const canReceive = t.status === 'in_transit' && t.to_store_id === storeId
  const canCancel = t.status === 'in_transit' && t.from_store_id === storeId
  // What arrived, line by line: starts at what was sent, so most check-ins are one click
  const [arrived, setArrived] = useState<Record<number, string>>(() => Object.fromEntries(t.lines.map((l) => [l.id, String(l.qty_sent)])))
  const [error, setError] = useState<string>()

  async function receive() {
    setError(undefined)
    try {
      const done = await postJSON<Transfer>(`/transfers/${t.id}/receive`, {
        lines: t.lines.map((l) => ({ line_id: l.id, qty_received: Number(arrived[l.id] || 0) })),
      })
      onDone(hasGap(done)
        ? `Checked in transfer #${t.id}. Some items arrived different from what was sent; ${t.from_store} can see it.`
        : `Checked in transfer #${t.id} from ${t.from_store}: everything arrived.`)
    } catch (e) { setError(String(e)) }
  }
  async function cancel() {
    try {
      const done = await postJSON<Transfer>(`/transfers/${t.id}/cancel`, {})
      onDone(`Cancelled transfer #${done.id} to ${t.to_store}.`)
    } catch (e) { setError(String(e)) }
  }

  return (
    <VStack gap={4}>
      <VStack gap={1}>
        <Heading level={2}>🔁 Transfer #{t.id}</Heading>
        <Text color="secondary">{t.from_store} → {t.to_store}</Text>
        <Text color="secondary">Sent by {t.sent_by}, {when(t.sent_at)}{t.received_at ? ` · Received by ${t.received_by}, ${when(t.received_at)}` : ''}</Text>
        {t.note && <Text color="secondary">Note: “{t.note}”</Text>}
        <HStack gap={2}><Badge label={STATUS[t.status].label} variant={STATUS[t.status].variant} />{hasGap(t) && <Badge label="Arrived different" variant="red" />}</HStack>
      </VStack>

      {canReceive && <Banner status="info" title="Count what came off the truck. Change a number only if it's different from what was sent." />}

      <VStack gap={2}>
        {t.lines.map((l) => {
          const per = perCaseOf(l.item)
          const diff = l.qty_received !== null && l.qty_received !== l.qty_sent
          return (
            <Card key={l.id} padding={3} variant={diff ? 'red' : 'default'}>
              <HStack gap={3} vAlign="center">
                <VStack gap={0} style={{ flex: 1 }}>
                  <Text weight="semibold">{l.item}</Text>
                  <Text type="supporting" color="secondary">
                    Sent {qtyText(l.qty_sent, l.uom, per)}
                    {l.qty_received !== null ? ` · arrived ${qtyText(l.qty_received, l.uom, per)}` : ''} · {money2(l.qty_sent * l.unit_value)}
                  </Text>
                </VStack>
                {canReceive && (
                  <div style={{ width: 140 }}>
                    <TextInput label={`Arrived (${l.uom === 'each' ? 'each' : 'cases'})`} value={arrived[l.id]} inputMode="numeric"
                      onChange={(v) => setArrived((a) => ({ ...a, [l.id]: v.replace(/\D/g, '') }))} />
                  </div>
                )}
              </HStack>
            </Card>
          )
        })}
      </VStack>

      {error && <Banner status="error" title={error} />}
      {canReceive && <Button label="Confirm what arrived" variant="primary" size="lg" onClick={receive} />}
      {canCancel && <Button label="Cancel this transfer" size="lg" onClick={cancel} />}
    </VStack>
  )
}
