import { useEffect, useState } from 'react'
import { VStack } from '@astryxdesign/core/VStack'
import { HStack } from '@astryxdesign/core/HStack'
import { Heading } from '@astryxdesign/core/Heading'
import { Text } from '@astryxdesign/core/Text'
import { Selector } from '@astryxdesign/core/Selector'

const API_URL = 'http://127.0.0.1:8000'

type Location = {
  store_id: number
  store: string
  city: string
  market: string
  region: string
}

export default function App() {
  const [locations, setLocations] = useState<Location[]>([])
  const [region, setRegion] = useState<string>()
  const [market, setMarket] = useState<string>()
  const [storeId, setStoreId] = useState<string>()

  useEffect(() => {
    fetch(`${API_URL}/locations`)
      .then((response) => response.json())
      .then((data: Location[]) => setLocations(data))
  }, [])

  const regions = [...new Set(locations.map((loc) => loc.region))]
  const markets = [...new Set(locations.filter((loc) => loc.region === region).map((loc) => loc.market))]
  const stores = locations.filter((loc) => loc.market === market)
  const picked = locations.find((loc) => String(loc.store_id) === storeId)

  return (
    <VStack gap={6} padding={8} maxWidth={1100}>
      <VStack gap={1}>
        <Heading level={1}>ShelfSignal</Heading>
        <Text color="secondary">Catch duplicate invoices and short counts, store by store.</Text>
      </VStack>

      <HStack gap={3}>
        <Selector
          label="Region"
          options={regions}
          value={region}
          onChange={(value) => { setRegion(value ?? undefined); setMarket(undefined); setStoreId(undefined) }}
          width={220}
        />
        <Selector
          label="Market"
          options={markets}
          value={market}
          onChange={(value) => { setMarket(value ?? undefined); setStoreId(undefined) }}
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

      {picked ? (
        <Heading level={2}>{picked.store} · {picked.city}</Heading>
      ) : (
        <Text color="secondary">Pick a region, market and store to begin.</Text>
      )}
    </VStack>
  )
}