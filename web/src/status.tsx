// A status shown the Astryx way: a colored dot plus words (color alone never carries meaning).
import { HStack } from '@astryxdesign/core/HStack'
import { StatusDot } from '@astryxdesign/core/StatusDot'
import { Text } from '@astryxdesign/core/Text'
import type { StatusInfo } from './analysis'

export function Status({ variant, label }: StatusInfo) {
  return (
    <HStack gap={2} vAlign="center">
      <StatusDot variant={variant} label={label} />
      <Text>{label}</Text>
    </HStack>
  )
}
