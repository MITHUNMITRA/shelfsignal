import { VStack } from '@astryxdesign/core/VStack'
import { Heading } from '@astryxdesign/core/Heading'
import { Text } from '@astryxdesign/core/Text'
import { Card } from '@astryxdesign/core/Card'
import { Banner } from '@astryxdesign/core/Banner'
import type { StoreEvents } from '../api'
import { duplicateLines, gap, gapPct, groupInvoices, isShort, latestCounts } from '../analysis'

function Metric({ label, value, hint }: { label: string; value: number; hint: string }) {
  return (
    <Card padding={5} elevation="low" minHeight={140}>
      <VStack gap={2}>
        <Text type="large" color="secondary">{label}</Text>
        <Heading level={1}>{value}</Heading>
        <Text color="secondary">{hint}</Text>
      </VStack>
    </Card>
  )
}

export function Overview({ events }: { events: StoreEvents }) {
  const invoices = groupInvoices(events.deliveries)
  const dupInvoices = invoices.filter((inv) => inv.hasDuplicate)
  const dupLineCount = duplicateLines(events.deliveries).size
  const latest = latestCounts(events.counts) // only the most recent count of each item
  const short = latest.filter(isShort)
  const unitsMissing = short.reduce((total, c) => total - gap(c), 0)

  return (
    <VStack gap={6}>
      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(4, minmax(0, 1fr))', gap: 20 }}>
        <Metric label="Invoices" value={invoices.length} hint={`${events.deliveries.length} lines received`} />
        <Metric label="Duplicate invoices" value={dupInvoices.length} hint={`${dupLineCount} line(s) logged twice`} />
        <Metric label="Items short" value={short.length} hint={`of ${latest.length} items in the latest counts`} />
        <Metric label="Units missing" value={unitsMissing} hint="across short items" />
      </div>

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
