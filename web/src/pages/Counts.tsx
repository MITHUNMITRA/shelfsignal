import { useEffect, useState } from 'react'
import { VStack } from '@astryxdesign/core/VStack'
import { HStack } from '@astryxdesign/core/HStack'
import { Heading } from '@astryxdesign/core/Heading'
import { Text } from '@astryxdesign/core/Text'
import { Card } from '@astryxdesign/core/Card'
import { Badge } from '@astryxdesign/core/Badge'
import { Banner } from '@astryxdesign/core/Banner'
import { Button } from '@astryxdesign/core/Button'
import { Table, proportional, useTablePagination, useTableSortable, useTableSortableState } from '@astryxdesign/core/Table'
import { Drawer } from '@astryxdesign/core/Drawer'
import { SegmentedControl, SegmentedControlItem } from '@astryxdesign/core/SegmentedControl'
import { getJSON, type CatalogItem, type User, type Count, type CountForm, type CountSchedule, type StoreEvents } from '../api'
import { SHIFTS, shiftLabel, shiftShort, slotLook } from '../shifts'
import { countStatus, eachPerCase, levelColor, varianceLevel, type VarianceLevel } from '../analysis'
import { Status } from '../status'
import { CountWalk } from './CountWalk'
import { clock, loadDraft, money, shortDate, took } from './countMath'
import { Panel } from './Stat'

type Props = {
  storeId: number
  user: User
  events: StoreEvents
  catalog: CatalogItem[]
  onSaved: (message: string) => void
}

// How many lines of a form landed at each variance level
function summarize(lines: Count[]) {
  const tally: Record<VarianceLevel, number> = { notCounted: 0, match: 0, over: 0, noise: 0, short: 0 }
  for (const l of lines) tally[varianceLevel(l.counted_qty, l.expected_qty)]++
  return tally
}

// One table row per count form (extra fields exist so those columns can be sorted)
type FormRow = CountForm & {
  items: number; short: number; over: number; noise: number; match: number
  submitted: string // e.g. "6:05 – 6:27 AM · 22 min"
  accuracy: number // % of lines within 5% of expected
  missingCases: number // cases short, adding up only the lines that are short
  missingValue: number // dollar value of those missing cases
}

const PAGE_SIZE = 10


// ======================================================================
// The Stock counts page: a list of count forms
// ======================================================================

export function Counts({ storeId, events, catalog, user, onSaved }: Props) {
  const [forms, setForms] = useState<CountForm[]>([])
  const [opened, setOpened] = useState<CountForm>()
  const [counting, setCounting] = useState<'walk'>() // which way of counting is open

  const [todayPlan, setTodayPlan] = useState<CountSchedule>() // today's three count windows
  const [page, setPage] = useState(1)
  const tz = todayPlan?.time_zone

  const loadForms = () => {
    getJSON<CountForm[]>(`/stores/${storeId}/count-forms`).then(setForms)
    getJSON<CountSchedule>(`/stores/${storeId}/count-schedule?days=1`).then(setTodayPlan).catch(() => {})
  }
  useEffect(() => { loadForms() }, [storeId]) // eslint-disable-line react-hooks/exhaustive-deps

  const byName = new Map(catalog.map((c) => [c.name, c]))
  const rows: FormRow[] = forms.map((f) => {
    const t = summarize(f.lines)
    let missingCases = 0
    let missingValue = 0
    for (const l of f.lines) {
      if (varianceLevel(l.counted_qty, l.expected_qty) !== 'short') continue
      const item = byName.get(l.item)
      // Lines counted in "each" are turned back into cases before pricing
      const perCase = l.uom === 'each' ? eachPerCase(item?.unit) : 1
      const cases = (l.expected_qty - l.counted_qty) / perCase
      missingCases += cases
      missingValue += cases * (item?.case_cost ?? 0)
    }
    return {
      ...f, items: f.lines.length, short: t.short, over: t.over, noise: t.noise, match: t.match,
      submitted: f.started_at
        ? `${clock(f.started_at, tz)} – ${clock(f.created_at, tz)} · ${took(f.started_at, f.created_at)}`
        : `at ${clock(f.created_at, tz)}`,
      accuracy: f.lines.length ? Math.round(((t.match + t.noise) / f.lines.length) * 100) : 100,
      missingCases: Math.round(missingCases * 10) / 10,
      missingValue,
    }
  })
  const { sortedData, sortConfig } = useTableSortableState<FormRow>({
    data: rows,
    defaultSort: [{ sortKey: 'counted_on', direction: 'descending' }],
  })
  const sortPlugin = useTableSortable<FormRow>(sortConfig)
  const pagePlugin = useTablePagination<FormRow>({ page, onPageChange: setPage, totalItems: sortedData.length, pageSize: PAGE_SIZE })
  const pageRows = sortedData.slice((page - 1) * PAGE_SIZE, page * PAGE_SIZE)

  // While counting, the count takes over the whole page
  if (counting) {
    return (
      <CountWalk storeId={storeId} events={events} catalog={catalog} user={user} currentShift={todayPlan ? todayPlan.current_shift : undefined}
        onClose={() => setCounting(undefined)}
        onSaved={(message) => { setCounting(undefined); loadForms(); onSaved(message) }} />
    )
  }
  const draft = loadDraft(storeId)
  const draftItems = draft ? Object.keys(draft.entries).length : 0

  return (
    <VStack gap={5}>
      {draftItems > 0 && (
        <Banner status="warning" title={`You have an unfinished count${draft?.countedBy ? ` by ${draft.countedBy}` : ''} with ${draftItems} item(s) counted.`}
          endContent={<Button label="Continue counting →" variant="primary" onClick={() => setCounting('walk')} />} />
      )}
      {/* Today's three count windows, by the store's clock */}
      {todayPlan && todayPlan.days[0] && (
        <VStack gap={2}>
          <Heading level={3}>Today's count windows</Heading>
          <HStack gap={3} wrap="wrap">
            {todayPlan.days[0].slots.map((slot) => {
              const info = SHIFTS.find((x) => x.key === slot.shift)!
              const look = slotLook(slot)
              return (
                <div key={slot.shift} style={{ flex: '1 1 220px' }}>
                  <Card padding={3} variant={look.variant === 'neutral' ? 'default' : look.variant}>
                    <VStack gap={1}>
                      <HStack gap={2} justify="between" vAlign="center">
                        <Text weight="semibold">{info.icon} {info.label} · {info.window}</Text>
                        <Badge label={look.label} variant={look.variant} />
                      </HStack>
                      <Text type="supporting" color="secondary">
                        {slot.status === 'done'
                          ? slot.counted_by.map((who, i) => `${who} at ${clock(slot.submitted_at[i], tz)}`).join(' · ')
                          : slot.status === 'open' ? 'Count now: this window is open.'
                          : slot.status === 'missed' ? 'Nobody counted in this window.' : 'Not open yet.'}
                      </Text>
                    </VStack>
                  </Card>
                </div>
              )
            })}
          </HStack>
        </VStack>
      )}

      <HStack gap={3} vAlign="center" justify="between">
        <Text type="large" color="secondary">{forms.length} count forms at this store. Click one to see its lines.</Text>
        <HStack gap={2}>
          {draftItems === 0 && <Button label="＋ Start stock count" variant="primary" size="lg" onClick={() => setCounting('walk')} />}
        </HStack>
      </HStack>

      <Panel>
        <Table
          data={pageRows}
          idKey="id"
          hasHover
          density="spacious"
          plugins={{ sort: sortPlugin, pagination: pagePlugin }}
          columns={[
            {
              key: 'counted_on', header: 'Count form', sortable: true, width: proportional(1.2),
              renderCell: (f) => (
                <VStack gap={0} hAlign="start">
                  <Button label={`📋 ${shortDate(f.counted_on)} ›`} variant="ghost" onClick={() => setOpened(f)} />
                  <Text type="supporting" color="secondary">&nbsp;&nbsp;{f.items} items counted</Text>
                </VStack>
              ),
            },
            {
              key: 'counted_by', header: 'Counted by', sortable: true, width: proportional(1.2),
              renderCell: (f) => (
                <VStack gap={0}>
                  <Text>{f.counted_by}</Text>
                  <Text type="supporting" color="secondary">{f.submitted}</Text>
                </VStack>
              ),
            },
            {
              key: 'shift', header: 'Window', sortable: true, width: proportional(0.8),
              renderCell: (f) => f.shift ? <Text>{shiftShort(f.shift)}</Text> : <Text weight="semibold">{shiftShort(f.shift)}</Text>,
            },
            {
              key: 'accuracy', header: 'Accuracy', align: 'end', sortable: true, width: proportional(0.9),
              renderCell: (f) => (
                <Badge label={`${f.accuracy}%`} variant={f.accuracy >= 90 ? 'green' : f.accuracy >= 75 ? 'yellow' : 'red'} />
              ),
            },
            {
              key: 'missingValue', header: 'Value short', align: 'end', sortable: true, width: proportional(0.9),
              renderCell: (f) =>
                f.missingValue > 0 ? (
                  <VStack gap={0} hAlign="end">
                    <Text weight="bold">{money(f.missingValue)}</Text>
                    <Text type="supporting" color="secondary">{f.missingCases} cases</Text>
                  </VStack>
                ) : (
                  <Text color="secondary">None</Text>
                ),
            },
            {
              key: 'short', header: 'Result', sortable: true, width: proportional(1.8),
              renderCell: (f) => (
                <HStack gap={2} wrap="wrap">
                  {f.short > 0 && <Badge label={`${f.short} short`} variant="red" />}
                  {f.noise > 0 && <Badge label={`${f.noise} small gap`} variant="yellow" />}
                  {f.over > 0 && <Badge label={`${f.over} over`} variant="blue" />}
                  {f.match > 0 && <Badge label={`${f.match} match`} variant="green" />}
                </HStack>
              ),
            },
          ]}
        />
      </Panel>

      {/* Open one count form: its own lines, color-coded by variance */}
      <Drawer isOpen={opened !== undefined} onOpenChange={(open) => !open && setOpened(undefined)} label="Count form" width={720} padding={6}>
        {opened && <CountFormDetail form={opened} catalog={catalog} timeZone={tz} />}
      </Drawer>

    </VStack>
  )
}

// ======================================================================
// Inside one count form (read-only)
// ======================================================================

export function CountFormDetail({ form, catalog, timeZone }: { form: CountForm; catalog: CatalogItem[]; timeZone?: string }) {
  const [show, setShow] = useState('variance')
  const tally = summarize(form.lines)
  const packOf = (item: string) => catalog.find((i) => i.name === item)?.unit
  // Biggest problems first: short, small gap, over, then matches
  const order: VarianceLevel[] = ['short', 'noise', 'over', 'match', 'notCounted']
  const lines = [...form.lines]
    .filter((l) => show === 'all' || varianceLevel(l.counted_qty, l.expected_qty) !== 'match')
    .sort((a, b) => order.indexOf(varianceLevel(a.counted_qty, a.expected_qty)) - order.indexOf(varianceLevel(b.counted_qty, b.expected_qty)))

  return (
    <VStack gap={4}>
      <VStack gap={1}>
        <Heading level={2}>📋 Count of {form.counted_on}</Heading>
        <Text color="secondary">Counted by {form.counted_by} · {form.lines.length} items · {shiftLabel(form.shift)}</Text>
        <Text color="secondary">
          🕒 {form.started_at ? `Started ${clock(form.started_at, timeZone)} · ` : ''}Submitted {clock(form.created_at, timeZone)}
          {form.started_at ? ` · took ${took(form.started_at, form.created_at)}` : ''}
        </Text>
      </VStack>

      <HStack gap={2} wrap="wrap">
        <Badge label={`${tally.short} short`} variant="red" />
        <Badge label={`${tally.noise} small gap`} variant="yellow" />
        <Badge label={`${tally.over} over`} variant="blue" />
        <Badge label={`${tally.match} match`} variant="green" />
      </HStack>

      <SegmentedControl label="Show" value={show} onChange={setShow} size="lg">
        <SegmentedControlItem value="variance" label={`With variance (${form.lines.length - tally.match})`} />
        <SegmentedControlItem value="all" label={`All items (${form.lines.length})`} />
      </SegmentedControl>

      {lines.length === 0 && <Banner status="success" title="Every item on this form matched what was expected." />}

      <VStack gap={2}>
        {lines.map((l) => {
          const level = varianceLevel(l.counted_qty, l.expected_qty)
          const unit = l.uom === 'each' ? 'each' : 'cases'
          return (
            <Card key={l.id} padding={3} variant={levelColor[level]}>
              <HStack gap={3} vAlign="center" justify="between">
                <VStack gap={0.5}>
                  <Text type="large" weight="semibold">{l.item}</Text>
                  <Text color="secondary">Counted {l.counted_qty} {unit} · expected {l.expected_qty} {unit}{packOf(l.item) ? ` · pack: ${packOf(l.item)}` : ''}</Text>
                  {l.areas && l.areas.length > 0 && (
                    <Text type="supporting" color="secondary">📍 {l.areas.map((a) => `${a.area}: ${a.counted_qty}`).join(' · ')}</Text>
                  )}
                </VStack>
                <Status {...countStatus(l.counted_qty, l.expected_qty)} />
              </HStack>
            </Card>
          )
        })}
      </VStack>
    </VStack>
  )
}

