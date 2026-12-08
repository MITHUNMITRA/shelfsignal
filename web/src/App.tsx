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
import { Button } from '@astryxdesign/core/Button'
import { SIGNED_OUT_EVENT, getJSON, getToken, setToken, type CatalogItem, type Location, type LoginResult, type StoreEvents, type User } from './api'
import { Login } from './pages/Login'
import { THRESHOLD, groupInvoices, isShort, latestCounts } from './analysis'
import { Overview } from './pages/Overview'
import { Invoices } from './pages/Invoices'
import { Counts } from './pages/Counts'
import { Catalog } from './pages/Catalog'
import { ShelfOrder } from './pages/ShelfOrder'

type Page = 'overview' | 'invoices' | 'counts' | 'shelf' | 'catalog'

const PAGES: { id: Page; label: string; icon: string; title: string }[] = [
  { id: 'overview', label: 'Overview', icon: '📊', title: 'Store overview' },
  { id: 'invoices', label: 'Invoices', icon: '🧾', title: 'Invoices' },
  { id: 'counts', label: 'Stock counts', icon: '📋', title: 'Stock counts' },
  { id: 'shelf', label: 'Shelf order', icon: '🗂️', title: 'Shelf order' },
  { id: 'catalog', label: 'Item catalog', icon: '📦', title: 'Item catalog' },
]

const ROLE_LABEL: Record<User['role'], string> = { crew: 'Crew', manager: 'Manager', admin: 'Corporate admin' }

export default function App() {
  // Who is signed in. Checked once with the API when the app opens.
  const [user, setUser] = useState<User>()
  const [authChecked, setAuthChecked] = useState(!getToken())
  useEffect(() => {
    if (getToken()) getJSON<User>('/auth/me').then(setUser).catch(() => {}).finally(() => setAuthChecked(true))
    const signedOut = () => setUser(undefined)
    window.addEventListener(SIGNED_OUT_EVENT, signedOut)
    return () => window.removeEventListener(SIGNED_OUT_EVENT, signedOut)
  }, [])
  const signIn = (result: LoginResult) => { setToken(result.token); setUser(result.user) }
  const signOut = () => { setToken(null); setUser(undefined); setLocations([]); setEvents(undefined); setStoreId(undefined) }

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

  // Load stores and the item catalog once someone is signed in
  useEffect(() => {
    if (!user) return
    getJSON<Location[]>('/locations').then(setLocations).catch(() => setLoadError('Cannot reach the API. Is it running on port 8000?'))
    getJSON<CatalogItem[]>('/catalog').then(setCatalog).catch(() => setLoadError('Could not load the item catalog. Open http://localhost:8000/catalog to see why.'))
  }, [user])

  // Crew and managers work at one store: it's picked for them. Admins pick any store.
  const isAdmin = user?.role === 'admin'
  const home = !isAdmin ? locations[0] : undefined
  const activeStoreId = home ? String(home.store_id) : storeId

  // Reload a store's invoices and counts (when picked, and after saving)
  const loadEvents = (id: string) => getJSON<StoreEvents>(`/stores/${id}/events`).then(setEvents)

  useEffect(() => {
    if (activeStoreId) loadEvents(activeStoreId)
  }, [activeStoreId])

  const handleSaved = (text: string) => {
    setMessage(text)
    if (activeStoreId) loadEvents(activeStoreId)
  }

  const regions = [...new Set(locations.map((l) => l.region))]
  const markets = [...new Set(locations.filter((l) => l.region === region).map((l) => l.market))]
  const stores = locations.filter((l) => l.market === market)
  const picked = locations.find((l) => String(l.store_id) === activeStoreId)
  const current = PAGES.find((p) => p.id === page)!
  // Crew don't see the shelf order page; only managers and admins can change it
  const visiblePages = PAGES.filter((p) => p.id !== 'shelf' || user?.role !== 'crew')

  // Little counters next to the menu items
  const dupInvoices = events ? groupInvoices(events.deliveries).filter((i) => i.hasDuplicate).length : 0
  const shortItems = events ? latestCounts(events.counts).filter(isShort).length : 0
  const counters: Record<Page, number> = { overview: dupInvoices + shortItems, invoices: dupInvoices, counts: shortItems, shelf: 0, catalog: 0 }

  const sideNav = (
    <SideNav
      header={<SideNavHeading heading="ShelfSignal" subheading="Inventory signals" icon={<span style={{ fontSize: 22 }}>📦</span>} />}
      footer={
        <VStack gap={3} padding={2}>
          {user && (
            <VStack gap={1}>
              <Text weight="semibold">{user.name}</Text>
              <Text type="supporting" color="secondary">{ROLE_LABEL[user.role]} · {user.store_name ?? 'All stores'}</Text>
              <Text type="supporting" color="secondary">{user.email}</Text>
              <Button label="Sign out" variant="ghost" size="sm" onClick={signOut} />
            </VStack>
          )}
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
        {visiblePages.map((p) => (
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

  if (!authChecked) return null
  if (!user) {
    return (
      <Theme theme={themes[themeSlug]} mode={mode}>
        <Login onSignedIn={signIn} />
      </Theme>
    )
  }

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

          {isAdmin && <HStack gap={4} wrap="wrap">
            <Selector label="Region" options={regions} value={region} size="lg" width={240}
              onChange={(v) => { setRegion(v ?? undefined); setMarket(undefined); setStoreId(undefined); setEvents(undefined) }} />
            <Selector label="Market" options={markets} value={market} size="lg" width={240} isDisabled={!region}
              onChange={(v) => { setMarket(v ?? undefined); setStoreId(undefined); setEvents(undefined) }} />
            <Selector label="Store" size="lg" width={300} isDisabled={!market} value={storeId}
              options={stores.map((l) => ({ value: String(l.store_id), label: `${l.store} · ${l.city}` }))}
              onChange={(v) => { setStoreId(v ?? undefined); setMessage(undefined) }} />
          </HStack>}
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
        ) : page === 'shelf' ? (
          <ShelfOrder storeId={picked.store_id} catalog={catalog} />
        ) : (
          <Counts storeId={picked.store_id} events={events} catalog={catalog} user={user!} onSaved={handleSaved} />
        )}

        <Text color="secondary">Shortages are flagged when a count is more than {THRESHOLD}% below expected.</Text>
      </VStack>
    </AppShell>
    </Theme>
  )
}
