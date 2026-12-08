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
  lines: Count[]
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
  case_cost: number // cheapest vendor price for one case
  locations: string[] // storage locations this item is kept in, in walk order
}

// ---------- Sign-in ----------
// After signing in, the API gives us a session token. We keep it in this browser
// and send it with every request, so the API knows who is asking.

export type User = { id: number; email: string; name: string; role: 'crew' | 'manager' | 'admin'; store_id: number | null; store_name: string | null }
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

// One storage location's items, in the order they sit on the shelf
export type ShelfOrder = { area: string; items: string[] }

// Today's date in YOUR time zone, as YYYY-MM-DD
export const today = () => new Date().toLocaleDateString('en-CA')
