import { useState } from 'react'
import { VStack } from '@astryxdesign/core/VStack'
import { HStack } from '@astryxdesign/core/HStack'
import { Text } from '@astryxdesign/core/Text'
import { Badge } from '@astryxdesign/core/Badge'
import { Selector } from '@astryxdesign/core/Selector'
import { TextInput } from '@astryxdesign/core/TextInput'
import { Table, useTablePagination, useTableSortable, useTableSortableState } from '@astryxdesign/core/Table'
import type { CatalogItem } from '../api'

const PAGE_SIZE = 15

export function Catalog({ catalog }: { catalog: CatalogItem[] }) {
  const [category, setCategory] = useState('All categories')
  const [vendor, setVendor] = useState('All vendors')
  const [search, setSearch] = useState('')
  const [page, setPage] = useState(1)

  const categories = ['All categories', ...new Set(catalog.map((i) => i.category))]
  const vendors = ['All vendors', ...[...new Set(catalog.flatMap((i) => i.vendors))].sort()]

  const filtered = catalog.filter(
    (i) =>
      (category === 'All categories' || i.category === category) &&
      (vendor === 'All vendors' || i.vendors.includes(vendor)) &&
      (i.name + ' ' + i.sku).toLowerCase().includes(search.toLowerCase()),
  )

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
        <Text color="secondary">{filtered.length} of {catalog.length} items</Text>
      </HStack>

      <Table
        data={pageRows}
        idKey="item_id"
        hasHover
        density="spacious"
        plugins={{ sort: sortPlugin, pagination: pagePlugin }}
        columns={[
          { key: 'sku', header: 'SKU', sortable: true },
          { key: 'name', header: 'Item', sortable: true },
          { key: 'category', header: 'Category', sortable: true },
          { key: 'unit', header: 'Pack size', sortable: true },
          {
            key: 'locations',
            header: 'Stored in',
            renderCell: (i) => (
              <HStack gap={1} wrap="wrap">
                {i.locations.map((l) => <Badge key={l} label={`📍 ${l}`} variant="neutral" />)}
              </HStack>
            ),
          },
          {
            key: 'vendors',
            header: 'Sold by',
            renderCell: (i) => (
              <HStack gap={1} wrap="wrap">
                {i.vendors.map((v) => <Badge key={v} label={v} variant={v.startsWith('Summit') ? 'neutral' : 'blue'} />)}
              </HStack>
            ),
          },
        ]}
      />
    </VStack>
  )
}
