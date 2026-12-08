// A row for adding one item to a sheet (waste, transfer, order):
// search the item, type full cases and loose units, then Add. Enter also adds.
import { useState, type ReactNode } from 'react'
import { HStack } from '@astryxdesign/core/HStack'
import { Button } from '@astryxdesign/core/Button'
import { Selector } from '@astryxdesign/core/Selector'
import { TextInput } from '@astryxdesign/core/TextInput'
import type { CatalogItem } from '../api'
import { eachPerCase } from '../analysis'
import { toQty } from './countMath'

const toNumber = (text: string) => {
  const digits = text.replace(/\D/g, '')
  return digits === '' ? undefined : Number(digits)
}

type Props = {
  items: CatalogItem[] // the items allowed here (e.g. only wastable ones)
  onAdd: (item: CatalogItem, qty: number, uom: 'case' | 'each') => void
  extra?: ReactNode // more fields, like a reason
  canAdd?: boolean // false while an extra field is still empty
  addLabel?: string
  allowLoose?: boolean // false = whole cases only (e.g. vendor orders)
}

export function AddItem({ items, onAdd, extra, canAdd = true, addLabel = 'Add', allowLoose = true }: Props) {
  const [name, setName] = useState<string>()
  const [cases, setCases] = useState<number>()
  const [each, setEach] = useState<number>()
  const item = items.find((i) => i.name === name)
  const perCase = eachPerCase(item?.unit)
  const qty = toQty(cases, allowLoose ? each : undefined, perCase)

  function add() {
    if (!item || !qty || !canAdd) return
    onAdd(item, qty.qty, qty.uom)
    setName(undefined); setCases(undefined); setEach(undefined)
  }
  const onEnter = (e: React.KeyboardEvent) => { if (e.key === 'Enter') add() }

  return (
    <HStack gap={3} vAlign="end" wrap="wrap">
      <Selector label="Item" options={items.map((i) => ({ value: i.name, label: i.name }))} value={name}
        onChange={(v) => setName(v ?? undefined)} hasSearch searchPlaceholder="Type to find an item" size="lg" width={320}
        placeholder="Pick an item" />
      <div style={{ width: 130 }}>
        <TextInput label="Full cases" value={cases === undefined ? '' : String(cases)} inputMode="numeric"
          onChange={(t) => setCases(toNumber(t))} onKeyDown={onEnter} size="lg" isDisabled={!item} />
      </div>
      {allowLoose && (
        <div style={{ width: 130 }}>
          <TextInput label="Loose units" value={each === undefined ? '' : String(each)} inputMode="numeric"
            onChange={(t) => setEach(toNumber(t))} onKeyDown={onEnter} size="lg" isDisabled={!item || perCase <= 1}
            description={item ? (perCase > 1 ? `${perCase} in a case` : 'Whole cases only') : undefined} />
        </div>
      )}
      {extra}
      <Button label={addLabel} variant="primary" size="lg" onClick={add} isDisabled={!item || !qty || !canAdd} />
    </HStack>
  )
}
