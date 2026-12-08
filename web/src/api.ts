// Everything the front end knows about the API lives here:
// the address, the shapes of the data (the contract), and two helpers.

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
}

export async function getJSON<T>(path: string): Promise<T> {
  const response = await fetch(`${API_URL}${path}`)
  if (!response.ok) throw new Error(`GET ${path} failed: ${response.status}`)
  return response.json()
}

export async function postJSON<T>(path: string, body: unknown): Promise<T> {
  const response = await fetch(`${API_URL}${path}`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
  })
  if (!response.ok) throw new Error(`POST ${path} failed: ${response.status}`)
  return response.json()
}

// Today's date in YOUR time zone, as YYYY-MM-DD
export const today = () => new Date().toLocaleDateString('en-CA')
