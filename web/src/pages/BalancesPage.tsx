// ======================================================================
// Inventory balances: what the store's stock was worth, and where it went.
//   Usage = Beginning + Purchases + Transfers in − Transfers out − Ending
// Ending stock comes from counts (an item not counted carries its last count
// forward). Download the CSV to load it into the food cost dashboard.
// ======================================================================

import { useEffect, useState } from 'react'
import { VStack } from '@astryxdesign/core/VStack'
import { HStack } from '@astryxdesign/core/HStack'
import { Heading } from '@astryxdesign/core/Heading'
import { Text } from '@astryxdesign/core/Text'
import { Banner } from '@astryxdesign/core/Banner'
import { Badge } from '@astryxdesign/core/Badge'
import { Button } from '@astryxdesign/core/Button'
import { TextInput } from '@astryxdesign/core/TextInput'
import { Table, proportional, useTablePagination } from '@astryxdesign/core/Table'
import { SegmentedControl, SegmentedControlItem } from '@astryxdesign/core/SegmentedControl'
import { downloadFile, getJSON, today, type BalanceItem, type Balances } from '../api'
import { Panel, Stat } from './Stat'
import { money, NO_COST, shortDate } from './countMath'

const PAGE_SIZE = 12
const yesterday = () => new Date(new Date(`${today()}T00:00`).getTime() - 86400000).toLocaleDateString('en-CA')
const daysBack = (n: number) => new Date(new Date(`${today()}T00:00`).getTime() - n * 86400000).toLocaleDateString('en-CA')
const cases = (n: number) => `${Number.isInteger(n) ? n : n.toFixed(1)} cs`

// "$1,240" with "12 cs" underneath
function Cell({ dollars, qty, strong, noCost }: { dollars: number; qty?: number; strong?: boolean; noCost?: boolean }) {
  return (
    <VStack gap={0} hAlign="end">
      {noCost && qty ? <Text color="secondary">{NO_COST}</Text> : <Text weight={strong ? 'bold' : undefined}>{dollars ? money(dollars) : '—'}</Text>}
      {qty !== undefined && qty !== 0 && <Text type="supporting" color="secondary">{cases(qty)}</Text>}
    </VStack>
  )
}

const Op = ({ sign }: { sign: string }) => (
  <div style={{ alignSelf: 'center', fontSize: 28, fontWeight: 700, opacity: 0.45, padding: '0 2px' }}>{sign}</div>
)

export function BalancesPage({ storeId, storeName }: { storeId: number; storeName: string }) {
  const [period, setPeriod] = useState('7')
  const [data, setData] = useState<Balances>()
  const [search, setSearch] = useState('')
  const [page, setPage] = useState(1)
  const [error, setError] = useState<string>()

  // Periods end yesterday: today isn't closed until tonight's count
  const end = yesterday()
  const start = daysBack(Number(period))
  useEffect(() => {
    getJSON<Balances>(`/stores/${storeId}/balances?start=${start}&end=${end}`).then(setData).catch((e) => setError(String(e)))
  }, [storeId, start, end])

  const items = (data?.items ?? []).filter((i) => i.item.toLowerCase().includes(search.toLowerCase()))
  const pagePlugin = useTablePagination<BalanceItem>({ page, onPageChange: setPage, totalItems: items.length, pageSize: PAGE_SIZE })
  const pageRows = items.slice((page - 1) * PAGE_SIZE, page * PAGE_SIZE)

  const download = () =>
    downloadFile(`/stores/${storeId}/balances.csv?start=${start}&end=${end}`, `balances_${storeName.replace(' ', '_')}_${start}_${end}.csv`)
      .catch((e) => setError(String(e)))

  if (!data) return error ? <Banner status="error" title={error} /> : <Text color="secondary">Working out balances…</Text>
  const t = data.totals
  const wastePct = t.usage > 0 ? Math.round((t.waste / t.usage) * 100) : 0

  return (
    <VStack gap={6}>
      <HStack gap={4} vAlign="center" justify="between" wrap="wrap">
        <SegmentedControl label="Period" value={period} onChange={(v) => { setPeriod(v); setPage(1) }} size="lg">
          <SegmentedControlItem value="1" label="Yesterday" />
          <SegmentedControlItem value="7" label="Last 7 days" />
          <SegmentedControlItem value="14" label="Last 14 days" />
        </SegmentedControl>
        <Button label="⬇ Download for food cost (CSV)" variant="primary" size="lg" onClick={download} />
      </HStack>
      <Text color="secondary">{shortDate(data.start)} to {shortDate(data.end)} · ending stock comes from the night count. On a day the night count was missed, items keep their last count, so that day's usage is an estimate (it can even go below zero).</Text>
      {error && <Banner status="error" title={error} />}

      {/* The usage formula, as cards */}
      <div className="ss-formula">
        <Stat label="Beginning" value={money(t.beginning)} note={`on hand ${shortDate(daysBack(Number(period) + 1))} night`} variant="default" />
        <Op sign="+" />
        <Stat label="Purchases" value={money(t.purchases)} note="deliveries received" variant="blue" />
        <Op sign="+" />
        <Stat label="Transfers in" value={money(t.transfers_in)} note="from other stores" variant="blue" />
        <Op sign="−" />
        <Stat label="Transfers out" value={money(t.transfers_out)} note="to other stores" variant="default" />
        <Op sign="−" />
        <Stat label="Ending" value={money(t.ending)} note={`on hand ${shortDate(data.end)}`} variant="default" />
        <Op sign="=" />
        <Stat label="Usage (cost of goods)" value={money(t.usage)} note={`of which waste ${money(t.waste)} (${wastePct}%)`} variant={wastePct > 5 ? 'yellow' : 'green'} />
      </div>

      <VStack gap={3}>
        <Heading level={3}>Day by day</Heading>
        <Panel>
          <Table
            data={[...data.days].reverse()}
            idKey="day"
            density="spacious"
            columns={[
              { key: 'day', header: 'Day', width: proportional(0.9), renderCell: (d) => <Text weight="semibold">{shortDate(d.day)}</Text> },
              { key: 'beginning', header: 'Beginning', align: 'end', width: proportional(1), renderCell: (d) => <Cell dollars={d.beginning} /> },
              { key: 'purchases', header: 'Purchases', align: 'end', width: proportional(1), renderCell: (d) => <Cell dollars={d.purchases} /> },
              { key: 'transfers_in', header: 'In', align: 'end', width: proportional(0.8), renderCell: (d) => <Cell dollars={d.transfers_in} /> },
              { key: 'transfers_out', header: 'Out', align: 'end', width: proportional(0.8), renderCell: (d) => <Cell dollars={d.transfers_out} /> },
              { key: 'waste', header: 'Waste', align: 'end', width: proportional(0.8), renderCell: (d) => <Cell dollars={d.waste} /> },
              { key: 'ending', header: 'Ending', align: 'end', width: proportional(1), renderCell: (d) => <Cell dollars={d.ending} /> },
              { key: 'usage', header: 'Usage', align: 'end', width: proportional(1), renderCell: (d) => <Cell dollars={d.usage} strong /> },
              {
                key: 'items_counted', header: 'Closing count', width: proportional(1.1),
                renderCell: (d) => d.night_count
                  ? <Text>✓ {d.items_counted} items</Text>
                  : <Badge label="Missed: estimate" variant="yellow" />,
              },
            ]}
          />
        </Panel>
      </VStack>

      <VStack gap={3}>
        <HStack gap={4} vAlign="center" wrap="wrap">
          <Heading level={3}>Item by item</Heading>
          <div style={{ width: 260 }}><TextInput label="Search" isLabelHidden placeholder="Find an item" value={search} onChange={(v) => { setSearch(v); setPage(1) }} size="lg" /></div>
          <Text color="secondary">Biggest usage first</Text>
        </HStack>
        {data.items_without_cost > 0 && (
          <Banner status="warning" title={`${data.items_without_cost} item${data.items_without_cost === 1 ? ' has' : 's have'} no cost yet, so the dollar totals leave them out`}
            description="Quantities still count. An admin can find them under Item catalog → Use → Missing cost." />
        )}
        <Panel>
          <Table
            data={pageRows}
            idKey="item"
            density="spacious"
            plugins={{ pagination: pagePlugin }}
            columns={[
              {
                key: 'item', header: 'Item', width: proportional(1.6),
                renderCell: (i) => (
                  <VStack gap={0}>
                    <Text weight="semibold">{i.item}</Text>
                    <Text type="supporting" color="secondary">{i.case_cost === null ? 'No cost · ' : ''}{i.category}{i.last_counted ? ` · counted ${shortDate(i.last_counted)}` : ' · not counted'}</Text>
                  </VStack>
                ),
              },
              { key: 'beginning', header: 'Beginning', align: 'end', width: proportional(0.9), renderCell: (i) => <Cell dollars={i.beginning} qty={i.beginning_qty} noCost={i.case_cost === null} /> },
              { key: 'purchases', header: 'Purchases', align: 'end', width: proportional(0.9), renderCell: (i) => <Cell dollars={i.purchases} qty={i.purchases_qty} noCost={i.case_cost === null} /> },
              { key: 'transfers_in', header: 'In', align: 'end', width: proportional(0.7), renderCell: (i) => <Cell dollars={i.transfers_in} qty={i.transfers_in_qty} noCost={i.case_cost === null} /> },
              { key: 'transfers_out', header: 'Out', align: 'end', width: proportional(0.7), renderCell: (i) => <Cell dollars={i.transfers_out} qty={i.transfers_out_qty} noCost={i.case_cost === null} /> },
              { key: 'waste', header: 'Waste', align: 'end', width: proportional(0.7), renderCell: (i) => <Cell dollars={i.waste} qty={i.waste_qty} noCost={i.case_cost === null} /> },
              { key: 'ending', header: 'Ending', align: 'end', width: proportional(0.9), renderCell: (i) => <Cell dollars={i.ending} qty={i.ending_qty} noCost={i.case_cost === null} /> },
              { key: 'usage', header: 'Usage', align: 'end', width: proportional(0.9), renderCell: (i) => <Cell dollars={i.usage} qty={i.usage_qty} noCost={i.case_cost === null} strong /> },
            ]}
          />
        </Panel>
      </VStack>
    </VStack>
  )
}
