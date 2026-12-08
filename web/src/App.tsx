import { useEffect, useState } from 'react'
import { Theme } from '@astryxdesign/core/theme'
import { themes, type ThemeSlug } from './astryx-themes'
import { AppShell } from '@astryxdesign/core/AppShell'
import { SideNav, SideNavHeading, SideNavItem, SideNavSection } from '@astryxdesign/core/SideNav'
import { VStack } from '@astryxdesign/core/VStack'
import { HStack } from '@astryxdesign/core/HStack'
import { Heading } from '@astryxdesign/core/Heading'
import { Text } from '@astryxdesign/core/Text'
import { Badge } from '@astryxdesign/core/Badge'
import { Banner } from '@astryxdesign/core/Banner'
import { Selector } from '@astryxdesign/core/Selector'
import { getJSON, type CatalogItem, type Location, type StoreEvents } from './api'
import { THRESHOLD, groupInvoices, isShort } from './analysis'
import { Overview } from './pages/Overview'
import { Invoices } from './pages/Invoices'
import { Counts } from './pages/Counts'
import { Catalog } from './pages/Catalog'

type Page = 'overview' | 'invoices' | 'counts' | 'catalog'

const PAGES: { id: Page; label: string; icon: string; title: string }[] = [
  { id: 'overview', label: 'Overview', icon: '📊', title: 'Store overview' },
  { id: 'invoices', label: 'Invoices', icon: '🧾', title: 'Invoices' },
  { id: 'counts', label: 'Stock counts', icon: '📋', title: 'Stock counts' },
  { id: 'catalog', label: 'Item catalog', icon: '📦', title: 'Item catalog' },
]

export default function App() {
  const [page, setPage] = useState<Page>('overview')
  const [locations, setLocations] = useState<Location[]>([])
  const [catalog, setCatalog] = useState<CatalogItem[]>([])
  const [region, setRegion] = useState<string>()
  const [market, setMarket] = useState<string>()
  const [storeId, setStoreId] = useState<string>()
  const [events, setEvents] = useState<StoreEvents>()
  const [message, setMessage] = useState<string>()
  const [loadError, setLoadError] = useState<string>()

  // Look and feel, remembered in the browser between visits
  const [themeSlug, setThemeSlug] = useState<ThemeSlug>((localStorage.getItem('theme') as ThemeSlug) ?? 'neutral')
  const [mode, setMode] = useState<'light' | 'dark' | 'system'>((localStorage.getItem('mode') as 'light' | 'dark' | 'system') ?? 'light')
  useEffect(() => { localStorage.setItem('theme', themeSlug); localStorage.setItem('mode', mode) }, [themeSlug, mode])

  // Load stores and the item catalog once, when the app opens
  useEffect(() => {
    getJSON<Location[]>('/locations').then(setLocations).catch(() => setLoadError('Cannot reach the API. Is it running on port 8000?'))
    getJSON<CatalogItem[]>('/catalog').then(setCatalog).catch(() => {})
  }, [])

  // Reload a store's invoices and counts (when picked, and after saving)
  const loadEvents = (id: string) => getJSON<StoreEvents>(`/stores/${id}/events`).then(setEvents)

  useEffect(() => {
    if (storeId) loadEvents(storeId)
  }, [storeId])

  const handleSaved = (text: string) => {
    setMessage(text)
    if (storeId) loadEvents(storeId)
  }

  const regions = [...new Set(locations.map((l) => l.region))]
  const markets = [...new Set(locations.filter((l) => l.region === region).map((l) => l.market))]
  const stores = locations.filter((l) => l.market === market)
  const picked = locations.find((l) => String(l.store_id) === storeId)
  const current = PAGES.find((p) => p.id === page)!

  // Little counters next to the menu items
  const dupInvoices = events ? groupInvoices(events.deliveries).filter((i) => i.hasDuplicate).length : 0
  const shortItems = events ? events.counts.filter(isShort).length : 0
  const counters: Record<Page, number> = { overview: dupInvoices + shortItems, invoices: dupInvoices, counts: shortItems, catalog: 0 }

  const sideNav = (
    <SideNav
      header={<SideNavHeading heading="ShelfSignal" subheading="Inventory signals" icon={<span style={{ fontSize: 22 }}>📦</span>} />}
      footer={
        <VStack gap={3} padding={2}>
          <Selector
            label="Theme"
            options={Object.keys(themes).map((slug) => ({ value: slug, label: slug[0].toUpperCase() + slug.slice(1) }))}
            value={themeSlug}
            onChange={(v) => v && setThemeSlug(v as ThemeSlug)}
          />
          <Selector
            label="Color mode"
            options={[{ value: 'light', label: '☀️ Light' }, { value: 'dark', label: '🌙 Dark' }, { value: 'system', label: '💻 Match my computer' }]}
            value={mode}
            onChange={(v) => v && setMode(v as typeof mode)}
          />
        </VStack>
      }
    >
      <SideNavSection title="Store">
        {PAGES.map((p) => (
          <SideNavItem
            key={p.id}
            label={p.label}
            icon={<span>{p.icon}</span>}
            isSelected={page === p.id}
            onClick={() => { setPage(p.id); setMessage(undefined) }}
            size="lg"
            endContent={counters[p.id] > 0 ? <Badge label={String(counters[p.id])} variant={p.id === 'invoices' ? 'error' : 'warning'} /> : undefined}
          />
        ))}
      </SideNavSection>
    </SideNav>
  )

  return (
    <Theme theme={themes[themeSlug]} mode={mode}>
    <AppShell sideNav={sideNav} variant="wash">
      <VStack gap={6} padding={8} width="100%" maxWidth={1400} style={{ margin: '0 auto' }}>
        {/* Page header with the Region -> Market -> Store picker */}
        <VStack gap={4}>
          <HStack gap={3} vAlign="center" justify="between" wrap="wrap">
            <VStack gap={1}>
              <Heading level={1}>{current.title}</Heading>
              {picked ? (
                <HStack gap={2} vAlign="center">
                  <Text type="large">{picked.store} · {picked.city}</Text>
                  <Badge label={picked.market} variant="blue" />
                  <Badge label={picked.region} variant="purple" />
                </HStack>
              ) : (
                <Text type="large" color="secondary">Catch duplicate invoices and short counts, store by store.</Text>
              )}
            </VStack>
          </HStack>

          <HStack gap={4} wrap="wrap">
            <Selector label="Region" options={regions} value={region} size="lg" width={240}
              onChange={(v) => { setRegion(v ?? undefined); setMarket(undefined); setStoreId(undefined); setEvents(undefined) }} />
            <Selector label="Market" options={markets} value={market} size="lg" width={240} isDisabled={!region}
              onChange={(v) => { setMarket(v ?? undefined); setStoreId(undefined); setEvents(undefined) }} />
            <Selector label="Store" size="lg" width={300} isDisabled={!market} value={storeId}
              options={stores.map((l) => ({ value: String(l.store_id), label: `${l.store} · ${l.city}` }))}
              onChange={(v) => { setStoreId(v ?? undefined); setMessage(undefined) }} />
          </HStack>
        </VStack>

        {loadError && <Banner status="error" title={loadError} />}
        {message && <Banner status="success" title={message} isDismissable onDismiss={() => setMessage(undefined)} />}

        {/* The catalog doesn't need a store; every other page does */}
        {page === 'catalog' ? (
          <Catalog catalog={catalog} />
        ) : !picked || !events ? (
          <Banner status="info" title="Pick a region, market and store to begin." />
        ) : page === 'overview' ? (
          <Overview events={events} />
        ) : page === 'invoices' ? (
          <Invoices storeId={picked.store_id} events={events} catalog={catalog} onSaved={handleSaved} />
        ) : (
          <Counts storeId={picked.store_id} events={events} catalog={catalog} onSaved={handleSaved} />
        )}

        <Text color="secondary">Shortages are flagged when a count is more than {THRESHOLD}% below expected.</Text>
      </VStack>
    </AppShell>
    </Theme>
  )
}
