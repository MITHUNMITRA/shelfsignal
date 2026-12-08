import { useState } from 'react'
import { VStack } from '@astryxdesign/core/VStack'
import { HStack } from '@astryxdesign/core/HStack'
import { Text } from '@astryxdesign/core/Text'
import { Banner } from '@astryxdesign/core/Banner'
import { Button } from '@astryxdesign/core/Button'
import { Table, useTableSortable, useTableSortableState } from '@astryxdesign/core/Table'
import { Dialog, DialogHeader } from '@astryxdesign/core/Dialog'
import { Selector } from '@astryxdesign/core/Selector'
import { SegmentedControl, SegmentedControlItem } from '@astryxdesign/core/SegmentedControl'
import { TextInput } from '@astryxdesign/core/TextInput'
import { NumberInput } from '@astryxdesign/core/NumberInput'
import { Divider } from '@astryxdesign/core/Divider'
import { postJSON, today, type CatalogItem, type Count, type StoreEvents } from '../api'
import { THRESHOLD, countStatus, gap, isShort } from '../analysis'
import { Status } from '../status'

type Props = {
  storeId: number
  events: StoreEvents
  catalog: CatalogItem[]
  onSaved: (message: string) => void
}

// Extra fields (difference, status) exist so those columns can be sorted
type CountRow = Count & { difference: number; status: string }

export function Counts({ storeId, events, catalog, onSaved }: Props) {
  const [isCounting, setIsCounting] = useState(false)
  const [show, setShow] = useState('all')
  const [search, setSearch] = useState('')

  const rows: CountRow[] = events.counts.map((c) => ({
    ...c,
    difference: gap(c),
    status: countStatus(c.counted_qty, c.expected_qty).label,
  }))
  const filtered = rows.filter(
    (r) =>
      (show === 'all' || (show === 'short' ? isShort(r) : !isShort(r))) &&
      r.item.toLowerCase().includes(search.toLowerCase()),
  )

  const { sortedData, sortConfig } = useTableSortableState<CountRow>({
    data: filtered,
    defaultSort: [{ sortKey: 'difference', direction: 'ascending' }], // worst shortages first
  })
  const sortPlugin = useTableSortable<CountRow>(sortConfig)

  return (
    <VStack gap={5}>
      <HStack gap={4} vAlign="end" justify="between" wrap="wrap">
        <HStack gap={4} vAlign="end" wrap="wrap">
          <SegmentedControl label="Show" value={show} onChange={setShow} size="lg">
            <SegmentedControlItem value="all" label={`All (${rows.length})`} />
            <SegmentedControlItem value="short" label={`Short (${rows.filter(isShort).length})`} />
            <SegmentedControlItem value="ok" label={`No action needed (${rows.filter((r) => !isShort(r)).length})`} />
          </SegmentedControl>
          <TextInput label="Search" isLabelHidden value={search} onChange={setSearch} placeholder="Search items" size="lg" />
        </HStack>
        <Button label="＋ Start stock count" variant="primary" size="lg" onClick={() => setIsCounting(true)} />
      </HStack>

      <Table
        data={sortedData}
        idKey="id"
        hasHover
        density="spacious"
        plugins={{ sort: sortPlugin }}
        columns={[
          { key: 'counted_on', header: 'Date', sortable: true },
          { key: 'item', header: 'Item', sortable: true },
          { key: 'expected_qty', header: 'Expected', align: 'end', sortable: true },
          { key: 'counted_qty', header: 'Counted', align: 'end', sortable: true },
          {
            key: 'difference', header: 'Difference', align: 'end', sortable: true,
            renderCell: (c) => <Text weight={c.difference < 0 ? 'semibold' : 'normal'}>{c.difference > 0 ? `+${c.difference}` : c.difference}</Text>,
          },
          {
            key: 'status', header: 'Status', sortable: true,
            renderCell: (c) => <Status {...countStatus(c.counted_qty, c.expected_qty)} />,
          },
        ]}
      />

      {isCounting && (
        <CountSheet
          storeId={storeId}
          events={events}
          catalog={catalog}
          onClose={() => setIsCounting(false)}
          onSaved={(message) => { setIsCounting(false); onSaved(message) }}
        />
      )}
    </VStack>
  )
}

// ---------- The count sheet ----------

type SheetRow = { item: string; expected: number; counted?: number }

function CountSheet({ storeId, events, catalog, onClose, onSaved }: Props & { onClose: () => void }) {
  // Start the sheet with every item delivered to this store.
  // "Expected" = total units delivered (a simple starting point; you can change it).
  const delivered: Record<string, number> = {}
  for (const d of events.deliveries) delivered[d.item] = (delivered[d.item] ?? 0) + d.quantity

  const [rows, setRows] = useState<SheetRow[]>(
    Object.entries(delivered).sort().map(([item, expected]) => ({ item, expected })),
  )
  const [extraItem, setExtraItem] = useState<string>()
  const [error, setError] = useState<string>()
  const [isSaving, setIsSaving] = useState(false)

  const update = (index: number, change: Partial<SheetRow>) =>
    setRows(rows.map((row, i) => (i === index ? { ...row, ...change } : row)))

  const addItem = () => {
    if (!extraItem || rows.some((r) => r.item === extraItem)) return
    setRows([...rows, { item: extraItem, expected: 0 }])
    setExtraItem(undefined)
  }

  const filled = rows.filter((r) => r.counted !== undefined && r.counted !== null)
  const shortSoFar = filled.filter((r) => isShort({ counted_qty: r.counted!, expected_qty: r.expected } as Count)).length

  async function save() {
    if (filled.length === 0) return setError('Enter a counted quantity for at least one item.')
    setIsSaving(true)
    try {
      for (const r of filled) {
        await postJSON('/counts', {
          store_id: storeId, item: r.item, counted_qty: r.counted, expected_qty: r.expected, counted_on: today(),
        })
      }
      onSaved(`Saved stock count: ${filled.length} item(s), ${shortSoFar} short.`)
    } catch (e) {
      setError(String(e))
    } finally {
      setIsSaving(false)
    }
  }

  return (
    <Dialog isOpen onOpenChange={(open) => !open && onClose()} width={880} maxHeight="95dvh" purpose="form" padding={6}>
      <DialogHeader title={`Stock count · ${today()}`} subtitle="Walk the shelves and type what you see. Leave an item blank to skip it." onOpenChange={(open) => !open && onClose()} />
      <VStack gap={4}>
        {/* Column headings, written once */}
        <HStack gap={3}>
          <Text weight="semibold" style={{ flex: 1 }}>Item</Text>
          <Text weight="semibold" style={{ width: 140 }}>Expected</Text>
          <Text weight="semibold" style={{ width: 140 }}>Counted</Text>
          <Text weight="semibold" style={{ width: 210 }}>Result</Text>
        </HStack>
        <Divider />

        {/* Only the item rows scroll; the headings and the Save button always stay on screen */}
        <VStack gap={3} isScrollable style={{ maxHeight: '45dvh', paddingRight: 8 }}>
        {rows.map((row, index) => {
          const hasCount = row.counted !== undefined && row.counted !== null
          return (
            <HStack key={row.item} gap={3} vAlign="center">
              <Text type="large" style={{ flex: 1 }}>{row.item}</Text>
              <NumberInput label={`Expected ${row.item}`} isLabelHidden value={row.expected} onChange={(v) => update(index, { expected: v })} min={0} size="lg" width={140} />
              <NumberInput label={`Counted ${row.item}`} isLabelHidden value={row.counted} onChange={(v) => update(index, { counted: v })} min={0} size="lg" width={140} placeholder="—" />
              <div style={{ width: 210 }}>
                {hasCount ? <Status {...countStatus(row.counted!, row.expected)} /> : <Text color="secondary">Not counted yet</Text>}
              </div>
            </HStack>
          )
        })}
        </VStack>

        <Divider />
        <HStack gap={3} vAlign="end">
          <Selector
            label="Count another item from the catalog"
            options={catalog.map((i) => ({ value: i.name, label: i.name, description: i.category }))}
            value={extraItem}
            onChange={(v) => setExtraItem(v ?? undefined)}
            hasSearch
            size="lg"
            width={440}
          />
          <Button label="＋ Add to sheet" onClick={addItem} isDisabled={!extraItem} size="lg" />
        </HStack>

        {error && <Banner status="error" title={error} />}

        <HStack gap={3} vAlign="center" justify="between">
          <Text type="large">{filled.length} of {rows.length} counted · {shortSoFar} short (over {THRESHOLD}%)</Text>
          <HStack gap={3}>
            <Button label="Cancel" variant="ghost" size="lg" onClick={onClose} />
            <Button label={isSaving ? 'Saving…' : 'Save count'} variant="primary" size="lg" onClick={save} isDisabled={isSaving} />
          </HStack>
        </HStack>
      </VStack>
    </Dialog>
  )
}
