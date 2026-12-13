// Everything the front end knows about the API lives here:
// the address, the shapes of the data (the contract), sign-in, and request helpers.

export const API_URL = 'http://127.0.0.1:8000'

export type Location = {
  store_id: number
  store: string
  city: string
  market: string
  region: string
}

export type Delivery = {
  id: number
  store_id: number
  vendor: string
  item: string
  quantity: number
  delivered_on: string
  reference: string
}

export type Count = {
  id: number
  store_id: number
  item: string
  counted_qty: number
  expected_qty: number
  counted_on: string
  uom: string // unit of measure the line was counted in: "case" or "each"
  count_form_id: number | null
  created_at?: string // when the line was saved
  areas?: { area: string; counted_qty: number }[] // how much was found in each storage location
}

// One walk of the shelves: who counted, when, and every line counted
export type CountForm = {
  id: number
  store_id: number
  counted_on: string
  counted_by: string
  started_at: string | null // when the counter started
  created_at: string // when the count was submitted
  shift: ShiftKey | null // the count window it was submitted in; null = outside every window
  lines: Count[]
}

// ---------- Count windows: three a day, in the store's local time ----------
export type ShiftKey = 'morning' | 'afternoon' | 'night'
export type ShiftSlot = {
  shift: ShiftKey
  status: 'done' | 'missed' | 'open' | 'upcoming'
  form_ids: number[]
  counted_by: string[]
  submitted_at: string[]
}
export type CountSchedule = {
  time_zone: string
  now_local: string
  current_shift: ShiftKey | null // the window open right now
  windows: { key: ShiftKey; label: string; window: string }[]
  days: { day: string; slots: ShiftSlot[]; outside_ids: number[] }[] // newest first
}

export type StoreEvents = {
  deliveries: Delivery[]
  counts: Count[]
}

export type CatalogItem = {
  item_id: number
  sku: string
  name: string
  unit: string
  category: string
  vendors: string[]
  case_cost: number | null // what one case costs: last invoice price, else cheapest vendor price. null = no cost yet
  cost_source: 'last invoice' | 'vendor catalog' | null
  locations: string[] // storage locations this item is kept in, in walk order
  countable: boolean // shows up on stock counts
  wastable: boolean // can be recorded as waste
  transferable: boolean // can be sent to another store
}

export type ItemFlag = 'countable' | 'wastable' | 'transferable'

// ---------- Sign-in ----------
// After signing in, the API gives us a session token. We keep it in this browser
// and send it with every request, so the API knows who is asking.

export type Role = 'crew' | 'manager' | 'market_manager' | 'region_ops' | 'admin'
export type User = {
  id: number; email: string; name: string; role: Role
  store_id: number | null; store_name: string | null; market_id: number | null; region_id: number | null
  scope: string // what they can see: "Store 202", "Phoenix market", "West region" or "All stores"
}
export type LoginResult = { token: string; user: User }
export type AuthConfig = { google_client_id: string | null; demo_logins: boolean }

const TOKEN_KEY = 'shelfsignal-token'
export const getToken = () => localStorage.getItem(TOKEN_KEY)
export const setToken = (token: string | null) => (token ? localStorage.setItem(TOKEN_KEY, token) : localStorage.removeItem(TOKEN_KEY))

// When the API says "please sign in" (401), the app shows the sign-in page again
export const SIGNED_OUT_EVENT = 'shelfsignal-signed-out'

async function request<T>(method: string, path: string, body?: unknown): Promise<T> {
  const token = getToken()
  const response = await fetch(`${API_URL}${path}`, {
    method,
    headers: {
      ...(body !== undefined ? { 'Content-Type': 'application/json' } : {}),
      ...(token ? { Authorization: `Bearer ${token}` } : {}),
    },
    body: body !== undefined ? JSON.stringify(body) : undefined,
  })
  if (response.status === 401 && token) {
    setToken(null)
    window.dispatchEvent(new Event(SIGNED_OUT_EVENT))
  }
  if (!response.ok) {
    // Show the API's own explanation when it gives one
    const detail = await response.json().then((j) => j.detail).catch(() => undefined)
    throw new Error(typeof detail === 'string' ? detail : `${method} ${path} failed: ${response.status}`)
  }
  return response.json()
}

export const getJSON = <T,>(path: string) => request<T>('GET', path)
export const postJSON = <T,>(path: string, body: unknown) => request<T>('POST', path, body)
export const putJSON = <T,>(path: string, body: unknown) => request<T>('PUT', path, body)
export const patchJSON = <T,>(path: string, body: unknown) => request<T>('PATCH', path, body)

// One storage location's items, in the order they sit on the shelf
export type ShelfOrder = { area: string; items: string[] }

// Today's date in YOUR time zone, as YYYY-MM-DD
export const today = () => new Date().toLocaleDateString('en-CA')

// ---------- Waste ----------
export type WasteEntry = {
  id: number
  store_id: number
  wasted_on: string
  item: string
  qty: number
  uom: 'case' | 'each'
  reason: string
  note: string
  value: number | null // what it cost; null = the item has no cost yet
  recorded_by: string
  recorded_at: string
}

// ---------- Transfers between stores ----------
export type TransferLine = { id: number; item: string; uom: 'case' | 'each'; qty_sent: number; qty_received: number | null; unit_value: number }
export type Transfer = {
  id: number
  from_store_id: number
  from_store: string
  to_store_id: number
  to_store: string
  status: 'in_transit' | 'received' | 'cancelled'
  note: string
  sent_by: string
  sent_at: string
  received_by: string | null
  received_at: string | null
  value_sent: number
  value_received: number | null
  lines: TransferLine[]
}
export type StoreBrief = { store_id: number; store: string; city: string }

// ---------- Ordering from vendors ----------
export type OrderLine = { id: number; item: string; qty: number; case_cost: number; qty_received: number | null }
export type Order = {
  id: number
  store_id: number
  vendor: string
  status: 'ordered' | 'received' | 'cancelled'
  delivery_date: string
  note: string
  ordered_by: string
  ordered_at: string
  received_by: string | null
  received_at: string | null
  invoice: string | null
  total: number
  total_received: number | null
  lines: OrderLine[]
}
// One item a vendor sells, with what the store has and what it should order (all in cases)
export type OrderGuideLine = {
  item: string
  category: string
  pack: string
  case_cost: number
  on_hand: number
  counted_on: string | null
  on_order: number
  par: number
  suggested: number
}

// ---------- Inventory balances ----------
export type BalanceDay = {
  day: string
  beginning: number
  purchases: number
  transfers_in: number
  transfers_out: number
  waste: number
  ending: number
  usage: number
  items_counted: number
  night_count: boolean // was the closing count done? If not, the day's numbers are estimates
}
export type BalanceItem = {
  item: string
  category: string
  countable: boolean
  case_cost: number | null // null = no cost yet: its dollars are 0 and left out of totals
  beginning_qty: number; beginning: number
  purchases_qty: number; purchases: number
  transfers_in_qty: number; transfers_in: number
  transfers_out_qty: number; transfers_out: number
  waste_qty: number; waste: number
  ending_qty: number; ending: number
  usage_qty: number; usage: number
  last_counted: string | null
}
export type Balances = { store_id: number; start: string; end: string; totals: BalanceDay; days: BalanceDay[]; items: BalanceItem[]; items_without_cost: number }

// Download a file from the API (with the sign-in token), e.g. a CSV export
export async function downloadFile(path: string, filename: string) {
  const token = getToken()
  const response = await fetch(`${API_URL}${path}`, { headers: token ? { Authorization: `Bearer ${token}` } : {} })
  if (!response.ok) throw new Error(`Download failed: ${response.status}`)
  const url = URL.createObjectURL(await response.blob())
  const link = document.createElement('a')
  link.href = url
  link.download = filename
  link.click()
  URL.revokeObjectURL(url)
}
