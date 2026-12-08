// One headline number in a white card with a colored stripe on top, e.g. "Missed counts: 3"
import { VStack } from '@astryxdesign/core/VStack'
import { Text } from '@astryxdesign/core/Text'

type Props = { label: string; value: string; note: string; variant?: 'default' | 'green' | 'red' | 'yellow' | 'blue' }

export function Stat({ label, value, note, variant = 'default' }: Props) {
  return (
    <div style={{ flex: '1 1 200px' }}>
      <div className="ss-stat" data-tone={variant}>
        <VStack gap={1}>
          <Text color="secondary" weight="semibold">{label}</Text>
          <div className="ss-stat-value">{value}</div>
          <Text type="supporting" color="secondary">{note}</Text>
        </VStack>
      </div>
    </div>
  )
}

// A white panel that groups one section of a page
export function Panel({ children, tight = true }: { children: React.ReactNode; tight?: boolean }) {
  return <div className={tight ? 'ss-panel ss-panel-table' : 'ss-panel'}>{children}</div>
}
