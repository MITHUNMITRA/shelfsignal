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
import { SIGNED_OUT_EVENT, getJSON, today, getToken, setToken, type CatalogItem, type CountSchedule, type Order, type Transfer, type Location, type LoginResult, type StoreEvents, type User } from './api'
import { Login } from './pages/Login'
import { THRESHOLD, groupInvoices, isShort, latestCounts } from './analysis'
import { Overview } from './pages/Overview'
import { Invoices } from './pages/Invoices'
import { Counts } from './pages/Counts'
import { Catalog } from './pages/Catalog'
import { ShelfOrder } from './pages/ShelfOrder'
import { CountHistory } from './pages/CountHistory'
import { Waste } from './pages/Waste'
import { Transfers } from './pages/Transfers'
import { Ordering } from './pages/Ordering'
import { OrderHistory } from './pages/OrderHistory'
import { BalancesPage } from './pages/BalancesPage'

type Page = 'overview' | 'invoices' | 'counts' | 'history' | 'waste' | 'transfers' | 'order' | 'orders' | 'balances' | 'shelf' | 'catalog'

// The menu, in sections
const PAGES: { id: Page; label: string; icon: string; title: string; section: string }[] = [
  { id: 'overview', label: 'Overview', icon: '📊', title: 'Store overview', section: 'Store' },
  { id: 'counts', label: 'Stock counts', icon: '📋', title: 'Stock counts', section: 'Counting' },
  { id: 'history', label: 'Count history', icon: '🗓️', title: 'Count history', section: 'Counting' },
  { id: 'shelf', label: 'Shelf order', icon: '🗂️', title: 'Shelf order', section: 'Counting' },
  { id: 'order', label: 'Order from vendors', icon: '🛒', title: 'Order from vendors', section: 'Buying' },
  { id: 'orders', label: 'Order history', icon: '📜', title: 'Order history', section: 'Buying' },
  { id: 'invoices', label: 'Invoices', icon: '🧾', title: 'Invoices', section: 'Buying' },
  { id: 'waste', label: 'Waste', icon: '🗑️', title: 'Waste', section: 'Stock out' },
  { id: 'transfers', label: 'Transfers', icon: '🔁', title: 'Transfers between stores', section: 'Stock out' },
  { id: 'balances', label: 'Inventory balances', icon: '📒', title: 'Inventory balances', section: 'Food cost' },
  { id: 'catalog', label: 'Item catalog', icon: '📦', title: 'Item catalog', section: 'Setup' },
]
const SECTIONS = [...new Set(PAGES.map((p) => p.section))]

const ROLE_LABEL: Record<User['role'], string> = { crew: 'Crew', manager: 'Manager', market_manager: 'Market manager', region_ops: 'Region ops', admin: 'Corporate admin' }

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
  const [showDisplay, setShowDisplay] = useState(false) // theme and color mode pickers, hidden until asked for
  const [themeSlug, setThemeSlug] = useState<ThemeSlug>((localStorage.getItem('theme') as ThemeSlug) ?? 'neutral')
  const [mode, setMode] = useState<'light' | 'dark' | 'system'>((localStorage.getItem('mode') as 'light' | 'dark' | 'system') ?? 'light')
  useEffect(() => { localStorage.setItem('theme', themeSlug); localStorage.setItem('mode', mode) }, [themeSlug, mode])

  // Load stores and the item catalog once someone is signed in
  useEffect(() => {
    if (!user) return
    getJSON<Location[]>('/locations').then(setLocations).catch(() => setLoadError('Cannot reach the API. Is it running on port 8000?'))
    getJSON<CatalogItem[]>('/catalog').then(setCatalog).catch(() => setLoadError('Could not load the item catalog. Open http://localhost:8000/catalog to see why.'))
  }, [user])

  // Crew and store managers work at one store: it's picked for them.
  // Market managers, region ops and admins pick a store from the ones they can see.
  const isAdmin = user?.role === 'admin'
  const picksStore = user !== undefined && user.role !== 'crew' && user.role !== 'manager'
  const home = !picksStore ? locations[0] : undefined
  const activeStoreId = home ? String(home.store_id) : storeId

  // Reload a store's invoices and counts (when picked, and after saving)
  const [missedToday, setMissedToday] = useState(0)
  const [toReceive, setToReceive] = useState(0) // transfers on their way to this store
  const [dueOrders, setDueOrders] = useState(0) // vendor orders due today or late
  const loadEvents = (id: string) => {
    getJSON<Order[]>(`/stores/${id}/orders?days=60`)
      .then((list) => setDueOrders(list.filter((o) => o.status === 'ordered' && o.delivery_date <= today()).length)).catch(() => {})
    getJSON<Transfer[]>(`/stores/${id}/transfers?days=30`)
      .then((list) => setToReceive(list.filter((t) => t.status === 'in_transit' && String(t.to_store_id) === id).length)).catch(() => {})
    getJSON<CountSchedule>(`/stores/${id}/count-schedule?days=1`)
      .then((p) => setMissedToday(p.days[0]?.slots.filter((s) => s.status === 'missed').length ?? 0)).catch(() => {})
    return getJSON<StoreEvents>(`/stores/${id}/events`).then(setEvents)
  }

  useEffect(() => {
    if (activeStoreId) loadEvents(activeStoreId)
  }, [activeStoreId])

  const handleSaved = (text: string) => {
    setMessage(text)
    if (activeStoreId) loadEvents(activeStoreId)
  }

  // When there's only one region or market to choose from, it's chosen already
  const regions = [...new Set(locations.map((l) => l.region))]
  const regionNow = region ?? (regions.length === 1 ? regions[0] : undefined)
  const markets = [...new Set(locations.filter((l) => l.region === regionNow).map((l) => l.market))]
  const marketNow = market ?? (markets.length === 1 ? markets[0] : undefined)
  const stores = locations.filter((l) => l.market === marketNow)
  const picked = locations.find((l) => String(l.store_id) === activeStoreId)
  const current = PAGES.find((p) => p.id === page)!
  // Crew don't see the shelf order page; only managers and admins can change it
  const visiblePages = PAGES.filter((p) => p.id !== 'shelf' || user?.role !== 'crew')

  // Little counters next to the menu items
  const dupInvoices = events ? groupInvoices(events.deliveries).filter((i) => i.hasDuplicate).length : 0
  const shortItems = events ? latestCounts(events.counts).filter(isShort).length : 0
  const counters: Record<Page, number> = { overview: dupInvoices + shortItems, invoices: dupInvoices, counts: shortItems, history: missedToday, waste: 0, transfers: toReceive, order: 0, orders: dueOrders, balances: 0, shelf: 0, catalog: 0 }

  const sideNav = (
    <SideNav
      header={<SideNavHeading heading="ShelfSignal" subheading="Inventory signals" icon={<span style={{ fontSize: 22 }}>📦</span>} />}
      footer={
        <VStack gap={2} padding={2}>
          {user && (
            <div className="ss-user" title={user.email}>
              <div className="ss-avatar">{user.name.split(' ').map((w) => w[0]).join('').slice(0, 2)}</div>
              <VStack gap={0} style={{ flex: 1, minWidth: 0 }}>
                <Text weight="semibold">{user.name}</Text>
                <Text type="supporting" color="secondary">{ROLE_LABEL[user.role]} · {user.scope}</Text>
              </VStack>
            </div>
          )}
          <HStack gap={1}>
            <Button label="🎨 Display" variant="ghost" size="sm" onClick={() => setShowDisplay((v) => !v)} />
            <Button label="Sign out" variant="ghost" size="sm" onClick={signOut} />
          </HStack>
          {/* Look and feel: tucked away so the menu stays on screen */}
          {showDisplay && (
            <VStack gap={2}>
              <Selector
                label="Theme" size="sm"
                options={Object.keys(themes).map((slug) => ({ value: slug, label: slug[0].toUpperCase() + slug.slice(1) }))}
                value={themeSlug}
                onChange={(v) => v && setThemeSlug(v as ThemeSlug)}
              />
              <Selector
                label="Color mode" size="sm"
                options={[{ value: 'light', label: '☀️ Light' }, { value: 'dark', label: '🌙 Dark' }, { value: 'system', label: '💻 Match my computer' }]}
                value={mode}
                onChange={(v) => v && setMode(v as typeof mode)}
              />
            </VStack>
          )}
        </VStack>
      }
    >
      {SECTIONS.map((section) => (
        <SideNavSection key={section} title={section}>
          {visiblePages.filter((p) => p.section === section).map((p) => (
            <SideNavItem
              key={p.id}
              label={p.label}
              icon={<span>{p.icon}</span>}
              isSelected={page === p.id}
              onClick={() => { setPage(p.id); setMessage(undefined) }}
              endContent={counters[p.id] > 0 ? <Badge label={String(counters[p.id])} variant={p.id === 'invoices' || p.id === 'history' ? 'error' : p.id === 'transfers' || p.id === 'orders' ? 'blue' : 'warning'} /> : undefined}
            />
          ))}
        </SideNavSection>
      ))}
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
    <AppShell sideNav={<Theme theme={themes[themeSlug]} mode="dark"><div className="ss-nav-theme">{sideNav}</div></Theme>} variant="wash">
      <VStack gap={6} padding={8} width="100%" maxWidth={1400} style={{ margin: '0 auto' }}>
        {/* Page header with the Region -> Market -> Store picker */}
        <div className="ss-hero"><VStack gap={4}>
          <HStack gap={3} vAlign="center" justify="between" wrap="wrap">
            <VStack gap={1}>
              <Heading level={1}>{current.title}</Heading>
              {page === 'catalog' ? (
                <Text type="large" color="secondary">Every item, its cost, and where it can be used. Shared by all stores.</Text>
              ) : picked ? (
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

          {picksStore && page !== 'catalog' && <HStack gap={4} wrap="wrap">
            {regions.length > 1 && <Selector label="Region" options={regions} value={regionNow} size="lg" width={240}
              onChange={(v) => { setRegion(v ?? undefined); setMarket(undefined); setStoreId(undefined); setEvents(undefined) }} />}
            {(regions.length > 1 || markets.length > 1) && <Selector label="Market" options={markets} value={marketNow} size="lg" width={240} isDisabled={!regionNow}
              onChange={(v) => { setMarket(v ?? undefined); setStoreId(undefined); setEvents(undefined) }} />}
            <Selector label="Store" size="lg" width={300} isDisabled={!marketNow} value={storeId}
              options={stores.map((l) => ({ value: String(l.store_id), label: `${l.store} · ${l.city}` }))}
              onChange={(v) => { setStoreId(v ?? undefined); setMessage(undefined) }} />
          </HStack>}
        </VStack></div>

        {loadError && <Banner status="error" title={loadError} />}
        {message && <Banner status="success" title={message} isDismissable onDismiss={() => setMessage(undefined)} />}

        {/* The catalog doesn't need a store; every other page does */}
        {page === 'catalog' ? (
          <Catalog catalog={catalog} canEdit={isAdmin}
            onChanged={(item) => setCatalog((all) => all.map((c) => (c.item_id === item.item_id ? item : c)))} />
        ) : !picked || !events ? (
          <Banner status="info" title={regions.length > 1 ? 'Pick a region, market and store to begin.' : markets.length > 1 ? 'Pick a market and store to begin.' : 'Pick a store to begin.'} />
        ) : page === 'overview' ? (
          <Overview events={events} />
        ) : page === 'invoices' ? (
          <Invoices storeId={picked.store_id} events={events} catalog={catalog} onSaved={handleSaved} />
        ) : page === 'history' ? (
          <CountHistory storeId={picked.store_id} catalog={catalog} />
        ) : page === 'waste' ? (
          <Waste key={picked.store_id} storeId={picked.store_id} catalog={catalog} onSaved={handleSaved} />
        ) : page === 'transfers' ? (
          <Transfers key={picked.store_id} storeId={picked.store_id} catalog={catalog} onSaved={handleSaved} />
        ) : page === 'order' ? (
          <Ordering key={picked.store_id} storeId={picked.store_id} onSaved={handleSaved} />
        ) : page === 'orders' ? (
          <OrderHistory key={picked.store_id} storeId={picked.store_id} onSaved={handleSaved} />
        ) : page === 'balances' ? (
          <BalancesPage key={picked.store_id} storeId={picked.store_id} storeName={picked.store} />
        ) : page === 'shelf' ? (
          <ShelfOrder storeId={picked.store_id} catalog={catalog} />
        ) : (
          <Counts key={picked.store_id} storeId={picked.store_id} events={events} catalog={catalog} user={user!} onSaved={handleSaved} />
        )}

        <Text color="secondary">Shortages are flagged when a count is more than {THRESHOLD}% below expected.</Text>
      </VStack>
    </AppShell>
    </Theme>
  )
}
