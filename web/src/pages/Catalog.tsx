import { useState } from 'react'
import { VStack } from '@astryxdesign/core/VStack'
import { HStack } from '@astryxdesign/core/HStack'
import { Text } from '@astryxdesign/core/Text'
import { Badge } from '@astryxdesign/core/Badge'
import { Selector } from '@astryxdesign/core/Selector'
import { TextInput } from '@astryxdesign/core/TextInput'
import { Table, proportional, useTablePagination, useTableSortable, useTableSortableState } from '@astryxdesign/core/Table'
import { Switch } from '@astryxdesign/core/Switch'
import { Banner } from '@astryxdesign/core/Banner'
import { Button } from '@astryxdesign/core/Button'
import { patchJSON, type CatalogItem, type ItemFlag } from '../api'
import { Panel } from './Stat'
import { money2 } from './countMath'

const FLAGS: { key: ItemFlag; label: string; meaning: string }[] = [
  { key: 'countable', label: 'Countable', meaning: 'on stock counts' },
  { key: 'wastable', label: 'Wastable', meaning: 'can be recorded as waste' },
  { key: 'transferable', label: 'Transferable', meaning: 'can be sent to another store' },
]
const MISSING_COST = 'Missing cost'
const USE_FILTERS = ['Any use', ...FLAGS.flatMap((f) => [f.label, `Not ${f.label.toLowerCase()}`]), MISSING_COST]

const PAGE_SIZE = 15

type Props = {
  catalog: CatalogItem[]
  canEdit: boolean // corporate admins can switch an item's flags on and off
  onChanged: (item: CatalogItem) => void
}

export function Catalog({ catalog, canEdit, onChanged }: Props) {
  const [use, setUse] = useState('Any use')
  const [error, setError] = useState<string>()
  const [category, setCategory] = useState('All categories')
  const [vendor, setVendor] = useState('All vendors')
  const [search, setSearch] = useState('')
  const [page, setPage] = useState(1)

  const categories = ['All categories', ...new Set(catalog.map((i) => i.category))]
  const missingCost = catalog.filter((i) => i.case_cost === null).length
  const vendors = ['All vendors', ...[...new Set(catalog.flatMap((i) => i.vendors))].sort()]

  const filtered = catalog.filter(
    (i) =>
      (category === 'All categories' || i.category === category) &&
      (vendor === 'All vendors' || i.vendors.includes(vendor)) &&
      (i.name + ' ' + i.sku).toLowerCase().includes(search.toLowerCase()) &&
      (use !== MISSING_COST || i.case_cost === null) &&
      FLAGS.every((f) => use === 'Any use' || use === MISSING_COST || (use === f.label ? i[f.key] : use === `Not ${f.label.toLowerCase()}` ? !i[f.key] : true)),
  )

  async function toggle(item: CatalogItem, flag: ItemFlag, on: boolean) {
    setError(undefined)
    try {
      const flags = await patchJSON<Record<ItemFlag, boolean>>(`/items/${item.item_id}/flags`, { [flag]: on })
      onChanged({ ...item, ...flags })
    } catch (e) {
      setError(String(e))
    }
  }

  // Sort first, then cut out the current page
  const { sortedData, sortConfig } = useTableSortableState<CatalogItem>({
    data: filtered,
    defaultSort: [{ sortKey: 'name', direction: 'ascending' }],
  })
  const sortPlugin = useTableSortable<CatalogItem>(sortConfig)
  const pagePlugin = useTablePagination<CatalogItem>({ page, onPageChange: setPage, totalItems: sortedData.length, pageSize: PAGE_SIZE })
  const pageRows = sortedData.slice((page - 1) * PAGE_SIZE, page * PAGE_SIZE)

  // Any filter change goes back to page 1
  const filter = (apply: () => void) => { apply(); setPage(1) }

  return (
    <VStack gap={5}>
      <HStack gap={4} vAlign="end" wrap="wrap">
        <TextInput label="Search" isLabelHidden value={search} onChange={(v) => filter(() => setSearch(v))} placeholder="Search name or SKU" size="lg" />
        <Selector label="Category" isLabelHidden options={categories} value={category} onChange={(v) => filter(() => setCategory(v ?? 'All categories'))} size="lg" width={260} />
        <Selector label="Vendor" isLabelHidden options={vendors} value={vendor} onChange={(v) => filter(() => setVendor(v ?? 'All vendors'))} size="lg" width={260} />
        <Selector label="Use" isLabelHidden options={USE_FILTERS} value={use} onChange={(v) => filter(() => setUse(v ?? 'Any use'))} size="lg" width={220} />
        <Text color="secondary">{filtered.length} of {catalog.length} items</Text>
      </HStack>

      <Text color="secondary">
        Countable items show up on stock counts, wastable items can be recorded as waste, and transferable items can be sent to another store.
        {canEdit ? ' Flip a switch to change an item.' : ' Only a corporate admin can change these.'}
      </Text>
      {error && <Banner status="error" title={error} />}
      {missingCost > 0 && use !== MISSING_COST && (
        <Banner status="warning" title={`${missingCost} item${missingCost === 1 ? ' has' : 's have'} no cost yet`}
          description="Their waste shows “No cost” and they're left out of the dollar totals on Inventory balances. Add a vendor price or receive them on an invoice with a price."
          endContent={<Button label="Show them" variant="ghost" onClick={() => filter(() => { setUse(MISSING_COST); setCategory('All categories'); setVendor('All vendors'); setSearch('') })} />} />
      )}

      <Panel>
        <Table
          data={pageRows}
          idKey="item_id"
          hasHover
          density="spacious"
          plugins={{ sort: sortPlugin, pagination: pagePlugin }}
          columns={[
            {
              key: 'name', header: 'Item', sortable: true, width: proportional(1.6),
              renderCell: (i) => (
                <VStack gap={0}>
                  <Text weight="semibold">{i.name}</Text>
                  <Text type="supporting" color="secondary">{i.sku} · {i.unit}</Text>
                </VStack>
              ),
            },
            {
              key: 'category', header: 'Category', sortable: true, width: proportional(1.2),
              renderCell: (i) => (
                <VStack gap={0}>
                  <Text>{i.category}</Text>
                  {i.locations.length > 0 && <Text type="supporting" color="secondary">{i.locations.join(', ')}</Text>}
                </VStack>
              ),
            },
            {
              key: 'case_cost', header: 'Case cost', align: 'end', width: proportional(0.9),
              renderCell: (i) => i.case_cost === null ? <Badge label="No cost" variant="yellow" /> : (
                <VStack gap={0} hAlign="end">
                  <Text weight="semibold">{money2(i.case_cost)}</Text>
                  <Text type="supporting" color="secondary">{i.cost_source}</Text>
                </VStack>
              ),
            },
            ...FLAGS.map((f) => ({
              key: f.key,
              header: f.label,
              width: proportional(1),
              renderCell: (i: CatalogItem) => canEdit ? (
                <Switch label={`${i.name}: ${f.label}`} isLabelHidden value={i[f.key]} onChange={(on) => toggle(i, f.key, on)} />
              ) : (
                <Badge label={i[f.key] ? 'Yes' : 'No'} variant={i[f.key] ? 'green' : 'neutral'} />
              ),
            })),
            {
              key: 'vendors', header: 'Sold by', width: proportional(1.1),
              renderCell: (i) => <Text type="supporting">{i.vendors.join(', ')}</Text>,
            },
          ]}
        />
      </Panel>
    </VStack>
  )
}
