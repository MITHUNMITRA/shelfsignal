import { VStack } from '@astryxdesign/core/VStack'
import { Heading } from '@astryxdesign/core/Heading'
import { HStack } from '@astryxdesign/core/HStack'
import { Stat } from './Stat'
import { Banner } from '@astryxdesign/core/Banner'
import type { StoreEvents } from '../api'
import { duplicateLines, gap, gapPct, groupInvoices, isShort, latestCounts } from '../analysis'


export function Overview({ events }: { events: StoreEvents }) {
  const invoices = groupInvoices(events.deliveries)
  const dupInvoices = invoices.filter((inv) => inv.hasDuplicate)
  const dupLineCount = duplicateLines(events.deliveries).size
  const latest = latestCounts(events.counts) // only the most recent count of each item
  const short = latest.filter(isShort)
  const unitsMissing = short.reduce((total, c) => total - gap(c), 0)

  return (
    <VStack gap={6}>
      <HStack gap={4} wrap="wrap">
        <Stat label="Invoices" value={String(invoices.length)} note={`${events.deliveries.length} lines received`} variant="blue" />
        <Stat label="Duplicate invoices" value={String(dupInvoices.length)} note={`${dupLineCount} line(s) logged twice`} variant={dupInvoices.length ? 'red' : 'green'} />
        <Stat label="Items short" value={String(short.length)} note={`of ${latest.length} items in the latest counts`} variant={short.length ? 'yellow' : 'green'} />
        <Stat label="Units missing" value={String(unitsMissing)} note="across short items" variant={unitsMissing ? 'yellow' : 'green'} />
      </HStack>

      <VStack gap={3}>
        <Heading level={2}>Alerts</Heading>
        {dupInvoices.length + short.length === 0 && (
          <Banner status="success" title="All clear: no duplicate invoices and no shortages." />
        )}
        {dupInvoices.map((inv) => (
          <Banner
            key={inv.reference}
            status="error"
            title={`Duplicate invoice ${inv.reference} from ${inv.vendor}`}
            description="At least one line on this invoice was logged twice. Check before paying. Open it under Invoices."
          />
        ))}
        {short.map((c) => (
          <Banner
            key={c.id}
            status="warning"
            title={`${c.item} is short by ${-gap(c)}`}
            description={`Counted ${c.counted_qty}, expected ${c.expected_qty} ${c.uom === 'each' ? 'each' : 'cases'} (${gapPct(c).toFixed(1)}%) on ${c.counted_on}.`}
          />
        ))}
      </VStack>
    </VStack>
  )
}
