import { useEffect, useState } from 'react'
import { VStack } from '@astryxdesign/core/VStack'
import { HStack } from '@astryxdesign/core/HStack'
import { Heading } from '@astryxdesign/core/Heading'
import { Text } from '@astryxdesign/core/Text'
import { Selector } from '@astryxdesign/core/Selector'
import { Card } from '@astryxdesign/core/Card'
import { Badge } from '@astryxdesign/core/Badge'
import { Banner } from '@astryxdesign/core/Banner'
import { TabList, Tab } from '@astryxdesign/core/TabList'
import { Table } from '@astryxdesign/core/Table'

const API_URL = 'http://127.0.0.1:8000'
const THRESHOLD = 5 // flag shortages bigger than 5%

// ---------- Shapes of the data the API sends (the contract) ----------

type Location = {
  store_id: number
  store: string
  city: string
  market: string
  region: string
}

type Delivery = {
  id: number
  vendor: string
  item: string
  quantity: number
  delivered_on: string
  reference: string
}

type Count = {
  id: number
  item: string
  counted_qty: number
  expected_qty: number
  counted_on: string
}

type StoreEvents = {
  deliveries: Delivery[]
  counts: Count[]
}

// ---------- Small building block: one metric card ----------

function Metric({ label, value }: { label: string; value: number }) {
  return (
    <Card padding={4} width={200}>
      <VStack gap={1}>
        <Text color="secondary">{label}</Text>
        <Heading level={2}>{value}</Heading>
      </VStack>
    </Card>
  )
}

// ---------- The page ----------

export default function App() {
  const [locations, setLocations] = useState<Location[]>([])
  const [region, setRegion] = useState<string>()
  const [market, setMarket] = useState<string>()
  const [storeId, setStoreId] = useState<string>()
  const [events, setEvents] = useState<StoreEvents>()
  const [tab, setTab] = useState('alerts')

  // Load all stores once, when the page opens
  useEffect(() => {
    fetch(`${API_URL}/locations`)
      .then((response) => response.json())
      .then((data: Location[]) => setLocations(data))
  }, [])

  // Load deliveries and counts every time a different store is picked
  useEffect(() => {
    if (!storeId) return
    fetch(`${API_URL}/stores/${storeId}/events`)
      .then((response) => response.json())
      .then((data: StoreEvents) => setEvents(data))
  }, [storeId])

  const regions = [...new Set(locations.map((loc) => loc.region))]
  const markets = [...new Set(locations.filter((loc) => loc.region === region).map((loc) => loc.market))]
  const stores = locations.filter((loc) => loc.market === market)
  const picked = locations.find((loc) => String(loc.store_id) === storeId)

  // ---------- Analysis: the same rules as the Streamlit dashboard ----------
  const deliveries = events?.deliveries ?? []
  const counts = events?.counts ?? []

  const timesSeen: Record<string, number> = {}
  for (const d of deliveries) timesSeen[d.reference] = (timesSeen[d.reference] ?? 0) + 1
  const isDuplicate = (d: Delivery) => timesSeen[d.reference] > 1
  const duplicateInvoices = Object.keys(timesSeen).filter((ref) => timesSeen[ref] > 1)

  const gap = (c: Count) => c.counted_qty - c.expected_qty
  const gapPct = (c: Count) => (gap(c) / Math.max(c.expected_qty, 1)) * 100
  const isShort = (c: Count) => gapPct(c) < -THRESHOLD
  const shortCounts = counts.filter(isShort)
  const unitsMissing = shortCounts.reduce((total, c) => total - gap(c), 0)

  return (
    <VStack gap={6} padding={8} maxWidth={1200}>
      {/* Header */}
      <HStack gap={3} vAlign="center">
        <VStack gap={1}>
          <Heading level={1}>📦 ShelfSignal</Heading>
          <Text color="secondary">Catch duplicate invoices and short counts, store by store.</Text>
        </VStack>
      </HStack>

      {/* Region -> Market -> Store */}
      <HStack gap={3}>
        <Selector
          label="Region"
          options={regions}
          value={region}
          onChange={(value) => { setRegion(value ?? undefined); setMarket(undefined); setStoreId(undefined); setEvents(undefined) }}
          width={220}
        />
        <Selector
          label="Market"
          options={markets}
          value={market}
          onChange={(value) => { setMarket(value ?? undefined); setStoreId(undefined); setEvents(undefined) }}
          isDisabled={!region}
          width={220}
        />
        <Selector
          label="Store"
          options={stores.map((loc) => ({ value: String(loc.store_id), label: `${loc.store} · ${loc.city}` }))}
          value={storeId}
          onChange={(value) => setStoreId(value ?? undefined)}
          isDisabled={!market}
          width={260}
        />
      </HStack>

      {!picked || !events ? (
        <Text color="secondary">Pick a region, market and store to begin.</Text>
      ) : (
        <VStack gap={5}>
          {/* Store title */}
          <VStack gap={1}>
            <HStack gap={2} vAlign="center">
              <Heading level={2}>{picked.store} · {picked.city}</Heading>
              <Badge label={picked.market} variant="blue" />
              <Badge label={picked.region} variant="purple" />
            </HStack>
            <Text color="secondary">Shortages flagged above {THRESHOLD}%</Text>
          </VStack>

          {/* Metric cards */}
          <HStack gap={3} wrap="wrap">
            <Metric label="Deliveries" value={deliveries.length} />
            <Metric label="Duplicate invoices" value={duplicateInvoices.length} />
            <Metric label="Items short" value={shortCounts.length} />
            <Metric label="Units missing" value={unitsMissing} />
          </HStack>

          {/* Tabs */}
          <TabList value={tab} onChange={setTab} hasDivider>
            <Tab value="alerts" label={`Alerts (${duplicateInvoices.length + shortCounts.length})`} />
            <Tab value="deliveries" label={`Deliveries (${deliveries.length})`} />
            <Tab value="counts" label={`Stock counts (${counts.length})`} />
          </TabList>

          {tab === 'alerts' && (
            <VStack gap={2}>
              {duplicateInvoices.length + shortCounts.length === 0 && (
                <Banner status="success" title="All clear: no duplicates and no shortages." />
              )}
              {duplicateInvoices.map((ref) => (
                <Banner
                  key={ref}
                  status="error"
                  title={`Duplicate invoice ${ref}`}
                  description={`This invoice was logged ${timesSeen[ref]} times. Check before paying.`}
                />
              ))}
              {shortCounts.map((c) => (
                <Banner
                  key={c.id}
                  status="warning"
                  title={`${c.item} is short by ${-gap(c)}`}
                  description={`Counted ${c.counted_qty}, expected ${c.expected_qty} (${gapPct(c).toFixed(1)}%) on ${c.counted_on}.`}
                />
              ))}
            </VStack>
          )}

          {tab === 'deliveries' && (
            <Table
              data={deliveries}
              idKey="id"
              hasHover
              columns={[
                { key: 'delivered_on', header: 'Date' },
                { key: 'vendor', header: 'Vendor' },
                { key: 'item', header: 'Item' },
                { key: 'quantity', header: 'Qty', align: 'end' },
                {
                  key: 'reference',
                  header: 'Invoice',
                  renderCell: (d) => (
                    <HStack gap={2} vAlign="center">
                      <Text>{d.reference}</Text>
                      {isDuplicate(d) && <Badge label="Duplicate" variant="error" />}
                    </HStack>
                  ),
                },
              ]}
            />
          )}

          {tab === 'counts' && (
            <Table
              data={counts}
              idKey="id"
              hasHover
              columns={[
                { key: 'counted_on', header: 'Date' },
                { key: 'item', header: 'Item' },
                { key: 'expected_qty', header: 'Expected', align: 'end' },
                { key: 'counted_qty', header: 'Counted', align: 'end' },
                {
                  key: 'status',
                  header: 'Status',
                  renderCell: (c) =>
                    isShort(c) ? (
                      <Badge label={`Short ${gapPct(c).toFixed(1)}%`} variant="warning" />
                    ) : (
                      <Text color="secondary">OK</Text>
                    ),
                },
              ]}
            />
          )}
        </VStack>
      )}
    </VStack>
  )
}
