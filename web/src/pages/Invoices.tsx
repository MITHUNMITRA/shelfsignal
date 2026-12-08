import { useState } from 'react'
import { VStack } from '@astryxdesign/core/VStack'
import { HStack } from '@astryxdesign/core/HStack'
import { Heading } from '@astryxdesign/core/Heading'
import { Text } from '@astryxdesign/core/Text'
import { Banner } from '@astryxdesign/core/Banner'
import { Button } from '@astryxdesign/core/Button'
import { Table, useTableSortable, useTableSortableState } from '@astryxdesign/core/Table'
import { Drawer } from '@astryxdesign/core/Drawer'
import { Dialog, DialogHeader } from '@astryxdesign/core/Dialog'
import { Selector } from '@astryxdesign/core/Selector'
import { SegmentedControl, SegmentedControlItem } from '@astryxdesign/core/SegmentedControl'
import { TextInput } from '@astryxdesign/core/TextInput'
import { NumberInput } from '@astryxdesign/core/NumberInput'
import { DateInput } from '@astryxdesign/core/DateInput'
import { postJSON, today, type CatalogItem, type StoreEvents } from '../api'
import { duplicateLines, groupInvoices, invoiceStatus, lineKey, type Invoice } from '../analysis'
import { Status } from '../status'
import { Panel } from './Stat'

type Props = {
  storeId: number
  events: StoreEvents
  catalog: CatalogItem[]
  onSaved: (message: string) => void
}

// One table row per invoice. Extra fields (lineCount, status) exist so those columns can be sorted.
type InvoiceRow = Invoice & { lineCount: number; items: string; status: string }

export function Invoices({ storeId, events, catalog, onSaved }: Props) {
  const dups = duplicateLines(events.deliveries)
  const [opened, setOpened] = useState<InvoiceRow>()
  const [isReceiving, setIsReceiving] = useState(false)

  // Filters
  const [show, setShow] = useState('all')
  const [vendor, setVendor] = useState('All vendors')
  const [search, setSearch] = useState('')

  const rows: InvoiceRow[] = groupInvoices(events.deliveries).map((inv) => ({
    ...inv,
    lineCount: inv.lines.length,
    // A short preview of what's on the invoice, e.g. "Brioche Buns, Croissants +3 more"
    items: [...new Set(inv.lines.map((l) => l.item))].slice(0, 2).join(', ') +
      (new Set(inv.lines.map((l) => l.item)).size > 2 ? ` +${new Set(inv.lines.map((l) => l.item)).size - 2} more` : ''),
    status: invoiceStatus(inv.hasDuplicate).label,
  }))
  const vendors = ['All vendors', ...new Set(rows.map((r) => r.vendor))]
  const needle = search.toLowerCase()
  const filtered = rows.filter(
    (r) =>
      (show === 'all' || (show === 'attention' ? r.hasDuplicate : !r.hasDuplicate)) &&
      (vendor === 'All vendors' || r.vendor === vendor) &&
      (r.reference.toLowerCase().includes(needle) || r.lines.some((l) => l.item.toLowerCase().includes(needle))),
  )

  // Sorting: the hook sorts the rows, the plugin draws the arrows in the headers
  const { sortedData, sortConfig } = useTableSortableState<InvoiceRow>({
    data: filtered,
    defaultSort: [{ sortKey: 'delivered_on', direction: 'descending' }],
  })
  const sortPlugin = useTableSortable<InvoiceRow>(sortConfig)

  return (
    <VStack gap={5}>
      <HStack gap={4} vAlign="end" justify="between" wrap="wrap">
        <HStack gap={4} vAlign="end" wrap="wrap">
          <SegmentedControl label="Show" value={show} onChange={setShow} size="lg">
            <SegmentedControlItem value="all" label={`All (${rows.length})`} />
            <SegmentedControlItem value="attention" label={`On hold (${rows.filter((r) => r.hasDuplicate).length})`} />
            <SegmentedControlItem value="ok" label={`Ready to pay (${rows.filter((r) => !r.hasDuplicate).length})`} />
          </SegmentedControl>
          <Selector label="Vendor" isLabelHidden options={vendors} value={vendor} onChange={(v) => setVendor(v ?? 'All vendors')} size="lg" width={240} />
          <TextInput label="Search" isLabelHidden value={search} onChange={setSearch} placeholder="Search invoice # or item" size="lg" />
        </HStack>
        <Button label="＋ Receive invoice" variant="primary" size="lg" onClick={() => setIsReceiving(true)} />
      </HStack>

      <Panel>
        <Table
          data={sortedData}
          idKey="reference"
          hasHover
          density="spacious"
          plugins={{ sort: sortPlugin }}
          columns={[
            {
              key: 'reference',
              header: 'Invoice',
              sortable: true,
              renderCell: (inv) => <Button label={`${inv.reference} ›`} variant="ghost" onClick={() => setOpened(inv)} />,
            },
            { key: 'vendor', header: 'Vendor', sortable: true },
            { key: 'delivered_on', header: 'Delivered', sortable: true },
            { key: 'items', header: 'Items', renderCell: (inv) => <Text color="secondary">{inv.items}</Text> },
            { key: 'lineCount', header: 'Lines', align: 'end', sortable: true },
            { key: 'units', header: 'Units', align: 'end', sortable: true },
            {
              key: 'status',
              header: 'Status',
              sortable: true,
              renderCell: (inv) => <Status {...invoiceStatus(inv.hasDuplicate)} />,
            },
          ]}
        />
      </Panel>

      {/* Open one invoice: a side panel with its lines */}
      <Drawer isOpen={opened !== undefined} onOpenChange={(open) => !open && setOpened(undefined)} label="Invoice" width={600} padding={6}>
        {opened && (
          <VStack gap={4}>
            <VStack gap={1}>
              <Heading level={2}>Invoice {opened.reference}</Heading>
              <Text color="secondary">{opened.vendor} · delivered {opened.delivered_on} · {opened.lines.length} lines</Text>
              <Status {...invoiceStatus(opened.hasDuplicate)} />
            </VStack>
            {opened.hasDuplicate && (
              <Banner status="error" title="Duplicate line on this invoice" description="A line below was logged twice. Don't pay it twice." />
            )}
            <Panel>
              <Table
                data={opened.lines}
                idKey="id"
                density="spacious"
                columns={[
                  { key: 'item', header: 'Item' },
                  { key: 'quantity', header: 'Qty', align: 'end' },
                  {
                    key: 'status',
                    header: 'Status',
                    renderCell: (d) => (dups.has(lineKey(d)) ? <Status variant="error" label="Entered twice" /> : <Status variant="success" label="Received" />),
                  },
                ]}
              />
            </Panel>
            <Text type="large">{opened.lines.length} lines · {opened.units} cases in total</Text>
          </VStack>
        )}
      </Drawer>

      {isReceiving && (
        <ReceiveInvoice
          storeId={storeId}
          events={events}
          catalog={catalog}
          onClose={() => setIsReceiving(false)}
          onSaved={(message) => { setIsReceiving(false); onSaved(message) }}
        />
      )}
    </VStack>
  )
}

// ---------- The "Receive invoice" form ----------

type Line = { item?: string; quantity?: number }

function ReceiveInvoice({ storeId, events, catalog, onClose, onSaved }: Props & { onClose: () => void }) {
  const [vendor, setVendor] = useState<string>()
  const [reference, setReference] = useState('')
  const [deliveredOn, setDeliveredOn] = useState<string | undefined>(today())
  const [lines, setLines] = useState<Line[]>([{}])
  const [error, setError] = useState<string>()
  const [isSaving, setIsSaving] = useState(false)

  const ref = reference.trim()
  const vendors = [...new Set(catalog.flatMap((i) => i.vendors))].sort()
  // Only offer items this vendor actually sells
  const vendorItems = catalog.filter((i) => vendor && i.vendors.includes(vendor))
  const itemOptions = vendorItems.map((i) => ({ value: i.name, label: i.name, description: `${i.category} · ${i.unit}` }))
  const unitOf = (name?: string) => catalog.find((i) => i.name === name)?.unit

  // Live checks, shown on the fields as you type
  const existing = new Set(events.deliveries.map(lineKey))
  const previous = events.deliveries.find((d) => d.reference === ref)
  const isDuplicateLine = (l: Line) => !!l.item && !!ref && existing.has(lineKey({ reference: ref, item: l.item }))
  const repeatedInForm = (l: Line, index: number) => !!l.item && lines.findIndex((x) => x.item === l.item) !== index
  const totalUnits = lines.reduce((sum, l) => sum + (l.quantity ?? 0), 0)

  const updateLine = (index: number, change: Line) =>
    setLines(lines.map((line, i) => (i === index ? { ...line, ...change } : line)))

  async function save() {
    setError(undefined)
    if (!vendor || !ref || !deliveredOn) return setError('Please fill in vendor, invoice number and date.')
    if (lines.some((l) => !l.item || !l.quantity || l.quantity <= 0)) return setError('Every line needs an item and a quantity above 0.')
    if (lines.some(isDuplicateLine)) return setError('One or more lines were already received on this invoice. Remove them to save.')
    if (lines.some(repeatedInForm)) return setError('The same item appears twice in this form. Combine them into one line.')

    setIsSaving(true)
    try {
      for (const l of lines) {
        await postJSON('/deliveries', {
          store_id: storeId, vendor, item: l.item, quantity: l.quantity, delivered_on: deliveredOn, reference: ref,
        })
      }
      onSaved(`Saved invoice ${ref}: ${lines.length} line(s), ${totalUnits} units.`)
    } catch (e) {
      setError(String(e))
    } finally {
      setIsSaving(false)
    }
  }

  return (
    <Dialog isOpen onOpenChange={(open) => !open && onClose()} width={880} maxHeight="95dvh" purpose="form" padding={6}>
      <DialogHeader title="Receive invoice" subtitle="Enter what arrived on the truck, line by line." onOpenChange={(open) => !open && onClose()} />
      <VStack gap={5}>
        <HStack gap={4} wrap="wrap">
          <Selector label="Vendor" options={vendors} value={vendor} onChange={(v) => { setVendor(v ?? undefined); setLines([{}]) }} size="lg" width={260} isRequired />
          <TextInput
            label="Invoice number"
            value={reference}
            onChange={setReference}
            placeholder="e.g. INV-6001"
            size="lg"
            isRequired
            status={previous ? { type: 'warning', message: `Already used on ${previous.delivered_on} (${previous.vendor})` } : undefined}
          />
          <DateInput label="Delivered on" value={deliveredOn as never} onChange={(v) => setDeliveredOn(v)} max={today() as never} size="lg" isRequired />
        </HStack>

        <VStack gap={3}>
          <HStack justify="between" vAlign="center">
            <Heading level={3}>Lines</Heading>
            <Text color="secondary">{vendor ? `${vendorItems.length} items sold by ${vendor}` : 'Pick a vendor to see their items'}</Text>
          </HStack>
          {/* Only the lines scroll, so Save stays on screen even for long invoices */}
          <VStack gap={3} isScrollable style={{ maxHeight: '40dvh', paddingRight: 8 }}>
          {lines.map((line, index) => (
            <HStack key={index} gap={3} vAlign="start">
              <Selector
                label={`Item ${index + 1}`}
                options={itemOptions}
                value={line.item}
                onChange={(v) => updateLine(index, { item: v ?? undefined })}
                hasSearch
                isDisabled={!vendor}
                placeholder={vendor ? 'Search or pick an item' : 'Pick a vendor first'}
                size="lg"
                width={420}
                description={unitOf(line.item) ? `Pack size: ${unitOf(line.item)}` : undefined}
                status={
                  isDuplicateLine(line) ? { type: 'error', message: 'Already received on this invoice' }
                  : repeatedInForm(line, index) ? { type: 'warning', message: 'Already on another line' }
                  : undefined
                }
              />
              <NumberInput label="Cases" value={line.quantity} onChange={(v) => updateLine(index, { quantity: v })} min={1} size="lg" width={140} />
              {lines.length > 1 && (
                <VStack paddingBlockStart={6}>
                  <Button label="Remove" variant="ghost" onClick={() => setLines(lines.filter((_, i) => i !== index))} />
                </VStack>
              )}
            </HStack>
          ))}
          </VStack>
          <HStack gap={3} vAlign="center" justify="between">
            <Button label="＋ Add line" onClick={() => setLines([...lines, {}])} isDisabled={!vendor} />
            <Text type="large" weight="semibold">Total: {lines.length} line(s) · {totalUnits} cases</Text>
          </HStack>
        </VStack>

        {error && <Banner status="error" title={error} />}

        <HStack gap={3} justify="end">
          <Button label="Cancel" variant="ghost" size="lg" onClick={onClose} />
          <Button label={isSaving ? 'Saving…' : 'Save invoice'} variant="primary" size="lg" onClick={save} isDisabled={isSaving} />
        </HStack>
      </VStack>
    </Dialog>
  )
}
