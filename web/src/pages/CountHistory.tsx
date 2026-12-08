// ======================================================================
// Count history: day by day, was each of the three count windows covered?
//   Morning 7–9 AM · Afternoon 4–6 PM · Night 8–10 PM (store time)
// A window with no count in it is a missed count.
// ======================================================================

import { useEffect, useState } from 'react'
import { VStack } from '@astryxdesign/core/VStack'
import { HStack } from '@astryxdesign/core/HStack'
import { Text } from '@astryxdesign/core/Text'
import { Badge } from '@astryxdesign/core/Badge'
import { Banner } from '@astryxdesign/core/Banner'
import { Drawer } from '@astryxdesign/core/Drawer'
import { Table, proportional } from '@astryxdesign/core/Table'
import { SegmentedControl, SegmentedControlItem } from '@astryxdesign/core/SegmentedControl'
import { getJSON, type CatalogItem, type CountForm, type CountSchedule, type ShiftSlot } from '../api'
import { SHIFTS, slotLook } from '../shifts'
import { CountFormDetail } from './Counts'
import { clock, shortDate } from './countMath'
import { Panel, Stat } from './Stat'

type Day = CountSchedule['days'][number]

// A plain, borderless button: the text itself is what you click
const linkButton: React.CSSProperties = { all: 'unset', cursor: 'pointer', display: 'block', padding: '2px 0' }

export function CountHistory({ storeId, catalog }: { storeId: number; catalog: CatalogItem[] }) {
  const [days, setDays] = useState('14')
  const [show, setShow] = useState('all')
  const [plan, setPlan] = useState<CountSchedule>()
  const [forms, setForms] = useState<CountForm[]>([])
  const [opened, setOpened] = useState<CountForm>()

  useEffect(() => {
    getJSON<CountSchedule>(`/stores/${storeId}/count-schedule?days=${days}`).then(setPlan)
  }, [storeId, days])
  useEffect(() => { getJSON<CountForm[]>(`/stores/${storeId}/count-forms`).then(setForms) }, [storeId])

  if (!plan) return <Text color="secondary">Loading count history…</Text>
  const tz = plan.time_zone
  const formById = new Map(forms.map((f) => [f.id, f]))

  // Totals over the period (windows still to come don't count against anyone)
  const slots = plan.days.flatMap((d) => d.slots)
  const due = slots.filter((s) => s.status === 'done' || s.status === 'missed').length
  const done = slots.filter((s) => s.status === 'done').length
  const missed = slots.filter((s) => s.status === 'missed').length
  const outside = plan.days.reduce((n, d) => n + d.outside_ids.length, 0)
  const missedToday = plan.days[0]?.slots.filter((s) => s.status === 'missed').length ?? 0
  const rate = due ? Math.round((done / due) * 100) : 100

  const rows = plan.days.filter((d) => show === 'all' || d.slots.some((s) => s.status === 'missed'))

  const cell = (slot: ShiftSlot) => {
    const look = slotLook(slot)
    if (slot.status !== 'done') return <Badge label={look.label} variant={look.variant} />
    return (
      <VStack gap={0} hAlign="start">
        {slot.form_ids.map((id, i) => (
          <button key={id} style={linkButton} title="Open this count" onClick={() => setOpened(formById.get(id))}>
            <VStack gap={0}>
              <Text weight="semibold">✓ {slot.counted_by[i]} ›</Text>
              <Text type="supporting" color="secondary">{clock(slot.submitted_at[i], tz)}</Text>
            </VStack>
          </button>
        ))}
      </VStack>
    )
  }

  return (
    <VStack gap={5}>
      <HStack gap={4} wrap="wrap">
        <Stat label="Windows counted on time" value={`${rate}%`} note={`${done} of ${due} windows in the last ${days} days`}
          variant={rate >= 95 ? 'green' : rate >= 85 ? 'yellow' : 'red'} />
        <Stat label="Missed counts" value={String(missed)} note="Windows that closed with no count" variant={missed ? 'red' : 'green'} />
        <Stat label="Missed today" value={String(missedToday)} note={plan.days[0] ? shortDate(plan.days[0].day) : ''} variant={missedToday ? 'red' : 'default'} />
        <Stat label="Counted outside a window" value={String(outside)} note="Saved, but they don't cover a shift" variant={outside ? 'yellow' : 'default'} />
      </HStack>

      <HStack gap={4} wrap="wrap" vAlign="center">
        <SegmentedControl label="Period" value={days} onChange={setDays} size="lg">
          <SegmentedControlItem value="7" label="7 days" />
          <SegmentedControlItem value="14" label="14 days" />
          <SegmentedControlItem value="30" label="30 days" />
        </SegmentedControl>
        <SegmentedControl label="Show" value={show} onChange={setShow} size="lg">
          <SegmentedControlItem value="all" label="Every day" />
          <SegmentedControlItem value="missed" label="Only days with a missed count" />
        </SegmentedControl>
      </HStack>

      {rows.length === 0 && <Banner status="success" title="No missed counts in this period." />}

      <Panel>
        <Table<Day>
          data={rows}
          idKey="day"
          density="spacious"
          columns={[
            {
              key: 'day', header: 'Day', width: proportional(0.7),
              renderCell: (d) => {
                const miss = d.slots.filter((s) => s.status === 'missed').length
                return (
                  <VStack gap={0}>
                    <Text weight="semibold">{shortDate(d.day)}</Text>
                    {miss > 0 && <Text type="supporting" color="secondary">{miss} missed</Text>}
                  </VStack>
                )
              },
            },
            ...SHIFTS.map((s, i) => ({
              key: s.key, header: `${s.icon} ${s.label} · ${s.window}`, width: proportional(1.1),
              renderCell: (d: Day) => cell(d.slots[i]),
            })),
            {
              key: 'outside', header: 'Outside a window', width: proportional(1),
              renderCell: (d: Day) => d.outside_ids.length === 0 ? <Text color="secondary">—</Text> : (
                <VStack gap={0} hAlign="start">
                  {d.outside_ids.map((id) => {
                    const f = formById.get(id)
                    return (
                      <button key={id} style={linkButton} title="Open this count" onClick={() => setOpened(f)}>
                        <VStack gap={0}>
                          <Text weight="semibold">⚠ {f?.counted_by ?? 'Count'} ›</Text>
                          <Text type="supporting" color="secondary">{clock(f?.created_at, tz)}</Text>
                        </VStack>
                      </button>
                    )
                  })}
                </VStack>
              ),
            },
          ]}
        />
      </Panel>
      <Text type="supporting" color="secondary">Times are the store's local time ({tz.replace('_', ' ')}).</Text>

      <Drawer isOpen={opened !== undefined} onOpenChange={(open) => !open && setOpened(undefined)} label="Count form" width={720} padding={6}>
        {opened && <CountFormDetail form={opened} catalog={catalog} timeZone={tz} />}
      </Drawer>
    </VStack>
  )
}
