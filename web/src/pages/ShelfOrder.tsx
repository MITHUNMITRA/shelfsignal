// ======================================================================
// Shelf order: the store manager sets the order items sit on the shelf in
// each location, once. The guided count walk then follows that order,
// so counters go shelf by shelf instead of hunting for the next item.
// ======================================================================

import { useEffect, useState } from 'react'
import { createReorderable } from '@astryxdesign/core'
import { VStack } from '@astryxdesign/core/VStack'
import { HStack } from '@astryxdesign/core/HStack'
import { Text } from '@astryxdesign/core/Text'
import { Card } from '@astryxdesign/core/Card'
import { Badge } from '@astryxdesign/core/Badge'
import { Banner } from '@astryxdesign/core/Banner'
import { Button } from '@astryxdesign/core/Button'
import { List, ListItem } from '@astryxdesign/core/List'
import { SegmentedControl, SegmentedControlItem } from '@astryxdesign/core/SegmentedControl'
import { getJSON, putJSON, type CatalogItem, type ShelfOrder as ShelfOrderData } from '../api'

type Props = { storeId: number; catalog: CatalogItem[] }

export function ShelfOrder({ storeId, catalog }: Props) {
  const [saved, setSaved] = useState<ShelfOrderData[]>([]) // what's in the database
  const [area, setArea] = useState<string>()
  const [drafts, setDrafts] = useState<Record<string, string[]>>({}) // unsaved changes, per location
  const [message, setMessage] = useState<{ ok: boolean; text: string }>()
  const [isSaving, setIsSaving] = useState(false)

  useEffect(() => {
    getJSON<ShelfOrderData[]>(`/stores/${storeId}/shelf-order`).then((orders) => {
      setSaved(orders)
      setArea((current) => current ?? orders[0]?.area)
    })
  }, [storeId])

  // On screen: the unsaved order if there is one, otherwise what's saved
  const savedItems = saved.find((o) => o.area === area)?.items ?? []
  const items = (area && drafts[area]) || savedItems
  const setItems = (change: (prev: string[]) => string[]) => area && setDrafts((d) => ({ ...d, [area]: change(items) }))
  const undo = () => area && setDrafts((d) => { const next = { ...d }; delete next[area]; return next })

  const hasChanges = items.join('|') !== savedItems.join('|')
  const info = (name: string) => catalog.find((i) => i.name === name)

  // Drag a row by its handle (or use the keyboard on the handle) to move it
  const reorderable = createReorderable<string>({
    onReorder: ({ key, to }) => setItems((prev) => {
      const next = prev.filter((name) => name !== key)
      next.splice(to, 0, key)
      return next
    }),
    handle: { placement: 'start' },
  })
  const move = (name: string, by: number) => setItems((prev) => {
    const from = prev.indexOf(name)
    const to = Math.min(prev.length - 1, Math.max(0, from + by))
    const next = [...prev]
    next.splice(from, 1)
    next.splice(to, 0, name)
    return next
  })

  async function save() {
    if (!area) return
    setIsSaving(true)
    setMessage(undefined)
    try {
      const result = await putJSON<ShelfOrderData>(`/stores/${storeId}/shelf-order`, { area, items })
      setSaved((prev) => prev.map((o) => (o.area === result.area ? result : o)))
      undo()
      setMessage({ ok: true, text: `Saved the shelf order for ${area}. The next count will follow it.` })
    } catch (e) {
      setMessage({ ok: false, text: String(e) })
    } finally {
      setIsSaving(false)
    }
  }

  return (
    <VStack gap={5}>
      <Text type="large" color="secondary">
        Put items in the order they sit on the shelf, top-left to bottom-right. Counters will see them in this order.
      </Text>

      <SegmentedControl label="Location" value={area ?? ''} onChange={(v) => { setArea(v); setMessage(undefined) }} size="lg">
        {saved.map((o, i) => (
          <SegmentedControlItem key={o.area} value={o.area} label={`${i + 1}. ${o.area} (${o.items.length})`} />
        ))}
      </SegmentedControl>

      {message && <Banner status={message.ok ? 'success' : 'error'} title={message.text} isDismissable onDismiss={() => setMessage(undefined)} />}

      <Card padding={2}>
        <VStack gap={0} isScrollable style={{ maxHeight: '55dvh' }}>
          <List reorderable={reorderable} hasDividers density="compact">
            {items.map((name, i) => (
              <ListItem
                key={name}
                itemKey={name}
                startContent={<Badge label={String(i + 1)} variant="neutral" />}
                label={<Text weight="semibold">{name}</Text>}
                description={`${info(name)?.category ?? ''} · ${info(name)?.unit ?? ''}`}
                endContent={
                  <HStack gap={1}>
                    <Button label="Move up" isIconOnly icon={<span>↑</span>} size="sm" variant="ghost" isDisabled={i === 0} onClick={() => move(name, -1)} />
                    <Button label="Move down" isIconOnly icon={<span>↓</span>} size="sm" variant="ghost" isDisabled={i === items.length - 1} onClick={() => move(name, 1)} />
                  </HStack>
                }
              />
            ))}
          </List>
        </VStack>
      </Card>

      <HStack gap={3} justify="between" vAlign="center">
        <Text color="secondary">{hasChanges ? 'You have changes that are not saved yet.' : 'Saved.'}</Text>
        <HStack gap={3}>
          <Button label="Undo changes" variant="ghost" size="lg" isDisabled={!hasChanges} onClick={undo} />
          <Button label={isSaving ? 'Saving…' : 'Save shelf order'} variant="primary" size="lg" isDisabled={!hasChanges || isSaving} onClick={save} />
        </HStack>
      </HStack>
    </VStack>
  )
}
