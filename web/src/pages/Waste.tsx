// ======================================================================
// Waste: record what was thrown away and why, and see what waste costs.
// Only items flagged "wastable" in the catalog can be recorded.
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
import { Selector } from '@astryxdesign/core/Selector'
import { TextInput } from '@astryxdesign/core/TextInput'
import { Table, proportional, useTablePagination, useTableSortable, useTableSortableState } from '@astryxdesign/core/Table'
import { SegmentedControl, SegmentedControlItem } from '@astryxdesign/core/SegmentedControl'
import { getJSON, postJSON, today, type CatalogItem, type WasteEntry } from '../api'
import { eachPerCase } from '../analysis'
import { AddItem } from './AddItem'
import { Panel, Stat } from './Stat'
import { money, money2, qtyText, shortDate, valueOf } from './countMath'

type Line = { key: number; item: string; qty: number; uom: 'case' | 'each'; reason: string; note: string; value: number | null; perCase: number }

const PAGE_SIZE = 12
const daysAgo = (n: number) => new Date(Date.now() - n * 86400000).toLocaleDateString('en-CA')

export function Waste({ storeId, catalog, onSaved }: { storeId: number; catalog: CatalogItem[]; onSaved: (message: string) => void }) {
  const [reasons, setReasons] = useState<string[]>([])
  const [history, setHistory] = useState<WasteEntry[]>([])
  const [days, setDays] = useState('14')
  const [reasonFilter, setReasonFilter] = useState('All reasons')
  const [page, setPage] = useState(1)

  // The sheet being filled in right now
  const [lines, setLines] = useState<Line[]>([])
  const [reason, setReason] = useState<string>()
  const [note, setNote] = useState('')
  const [error, setError] = useState<string>()
  const [isSaving, setIsSaving] = useState(false)

  const load = () => getJSON<WasteEntry[]>(`/stores/${storeId}/waste?days=30`).then(setHistory)
  useEffect(() => { getJSON<string[]>('/waste-reasons').then(setReasons) }, [])
  useEffect(() => { load() }, [storeId]) // eslint-disable-line react-hooks/exhaustive-deps

  const wastable = catalog.filter((c) => c.wastable)
  const sheetTotal = lines.reduce((n, l) => n + (l.value ?? 0), 0) // items with no cost add nothing

  async function submit() {
    setError(undefined)
    setIsSaving(true)
    try {
      await postJSON('/waste', {
        store_id: storeId, wasted_on: today(),
        lines: lines.map(({ item, qty, uom, reason, note }) => ({ item, qty, uom, reason, note })),
      })
      onSaved(`Recorded ${lines.length} waste item(s) worth ${money2(sheetTotal)}.`)
      setLines([])
      load()
    } catch (e) {
      setError(String(e))
    } finally {
      setIsSaving(false)
    }
  }

  // ----- Totals for the headline cards -----
  const since = daysAgo(Number(days))
  const inPeriod = history.filter((w) => w.wasted_on > since)
  const sum = (list: WasteEntry[]) => list.reduce((n, w) => n + (w.value ?? 0), 0)
  const todays = history.filter((w) => w.wasted_on === today())
  const byReason = new Map<string, number>()
  const byItem = new Map<string, number>()
  for (const w of inPeriod) {
    byReason.set(w.reason, (byReason.get(w.reason) ?? 0) + (w.value ?? 0))
    byItem.set(w.item, (byItem.get(w.item) ?? 0) + (w.value ?? 0))
  }
  const top = (m: Map<string, number>) => [...m.entries()].sort((a, b) => b[1] - a[1])[0]
  const topReason = top(byReason)
  const topItem = top(byItem)

  const filtered = inPeriod.filter((w) => reasonFilter === 'All reasons' || w.reason === reasonFilter)
  const { sortedData, sortConfig } = useTableSortableState<WasteEntry>({ data: filtered, defaultSort: [{ sortKey: 'wasted_on', direction: 'descending' }] })
  const sortPlugin = useTableSortable<WasteEntry>(sortConfig)
  const pagePlugin = useTablePagination<WasteEntry>({ page, onPageChange: setPage, totalItems: sortedData.length, pageSize: PAGE_SIZE })
  const pageRows = sortedData.slice((page - 1) * PAGE_SIZE, page * PAGE_SIZE)
  const perCaseOf = (item: string) => eachPerCase(catalog.find((c) => c.name === item)?.unit)

  return (
    <VStack gap={6}>
      <HStack gap={4} wrap="wrap">
        <Stat label="Waste today" value={money(sum(todays))} note={`${todays.length} item(s) recorded`} />
        <Stat label={`Waste, last ${days} days`} value={money(sum(inPeriod))} note={`${inPeriod.length} item(s)`} variant={sum(inPeriod) > 0 ? 'yellow' : 'default'} />
        <Stat label="Top reason" value={topReason?.[0] ?? '—'} note={topReason ? money(topReason[1]) : 'Nothing recorded'} />
        <Stat label="Most wasted item" value={topItem?.[0] ?? '—'} note={topItem ? money(topItem[1]) : 'Nothing recorded'} />
      </HStack>

      {/* ----- Record waste ----- */}
      <Panel tight={false}>
        <VStack gap={4}>
          <VStack gap={1}>
            <Heading level={3}>🗑️ Record waste</Heading>
            <Text color="secondary">Add each item thrown away, with how much and why. Then submit the sheet. Recorded as {today()}.</Text>
          </VStack>
          <AddItem items={wastable} canAdd={!!reason} addLabel="Add to sheet"
            onAdd={(item, qty, uom) => {
              const perCase = eachPerCase(item.unit)
              setLines((all) => [...all, { key: Date.now(), item: item.name, qty, uom, reason: reason!, note, perCase, value: valueOf(qty, uom, item.case_cost, perCase) }])
              setNote('')
            }}
            extra={<>
              <Selector label="Reason" options={reasons} value={reason} onChange={(v) => setReason(v ?? undefined)} size="lg" width={220} placeholder="Why?" />
              <div style={{ width: 220 }}><TextInput label="Note (optional)" value={note} onChange={setNote} size="lg" /></div>
            </>} />

          {lines.length > 0 && (
            <VStack gap={2}>
              {lines.map((l) => (
                <Card key={l.key} padding={3} variant="yellow">
                  <HStack gap={3} vAlign="center">
                    <VStack gap={0} style={{ flex: 1 }}>
                      <Text weight="semibold">{l.item}</Text>
                      <Text type="supporting" color="secondary">{qtyText(l.qty, l.uom, l.perCase)} · {l.reason}{l.note ? ` · ${l.note}` : ''}</Text>
                    </VStack>
                    <Text weight="semibold">{money2(l.value)}</Text>
                    <Button label="Remove" variant="ghost" onClick={() => setLines((all) => all.filter((x) => x.key !== l.key))} />
                  </HStack>
                </Card>
              ))}
              {error && <Banner status="error" title={error} />}
              <HStack gap={3} justify="end" vAlign="center">
                <Text weight="semibold">Total {money2(sheetTotal)}</Text>
                <Button label={isSaving ? 'Submitting…' : `Submit waste (${lines.length})`} variant="primary" size="lg" onClick={submit} isDisabled={isSaving} />
              </HStack>
            </VStack>
          )}
        </VStack>
      </Panel>

      {/* ----- History ----- */}
      <VStack gap={3}>
        <HStack gap={4} vAlign="center" wrap="wrap">
          <Heading level={3}>Waste history</Heading>
          <SegmentedControl label="Period" value={days} onChange={(v) => { setDays(v); setPage(1) }} size="lg">
            <SegmentedControlItem value="1" label="Today" />
            <SegmentedControlItem value="7" label="7 days" />
            <SegmentedControlItem value="14" label="14 days" />
            <SegmentedControlItem value="30" label="30 days" />
          </SegmentedControl>
          <Selector label="Reason" isLabelHidden options={['All reasons', ...reasons]} value={reasonFilter}
            onChange={(v) => { setReasonFilter(v ?? 'All reasons'); setPage(1) }} size="lg" width={220} />
        </HStack>
        <Panel>
          <Table
            data={pageRows}
            idKey="id"
            density="spacious"
            plugins={{ sort: sortPlugin, pagination: pagePlugin }}
            columns={[
              { key: 'wasted_on', header: 'Day', sortable: true, width: proportional(0.7), renderCell: (w) => <Text>{shortDate(w.wasted_on)}</Text> },
              {
                key: 'item', header: 'Item', sortable: true, width: proportional(1.4),
                renderCell: (w) => (
                  <VStack gap={0}>
                    <Text weight="semibold">{w.item}</Text>
                    <Text type="supporting" color="secondary">{qtyText(w.qty, w.uom, perCaseOf(w.item))}</Text>
                  </VStack>
                ),
              },
              {
                key: 'reason', header: 'Reason', sortable: true, width: proportional(1.1),
                renderCell: (w) => (
                  <VStack gap={0} hAlign="start">
                    <Badge label={w.reason} variant={w.reason === 'Expired' || w.reason === 'Spoiled' ? 'yellow' : 'neutral'} />
                    {w.note && <Text type="supporting" color="secondary">{w.note}</Text>}
                  </VStack>
                ),
              },
              { key: 'recorded_by', header: 'Recorded by', sortable: true, width: proportional(0.9) },
              { key: 'value', header: 'Value', sortable: true, align: 'end', width: proportional(0.7), renderCell: (w) => <Text weight="semibold">{money2(w.value)}</Text> },
            ]}
          />
        </Panel>
      </VStack>
    </VStack>
  )
}
