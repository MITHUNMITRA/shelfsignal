// The three daily count windows, and how each window's status is shown
import type { ShiftKey, ShiftSlot } from './api'

export const SHIFTS: { key: ShiftKey; label: string; window: string; icon: string }[] = [
  { key: 'morning', label: 'Morning', window: '7–9 AM', icon: '🌅' },
  { key: 'afternoon', label: 'Afternoon', window: '4–6 PM', icon: '☀️' },
  { key: 'night', label: 'Night', window: '8–10 PM', icon: '🌙' },
]

export const shiftLabel = (key: ShiftKey | null) => {
  const s = SHIFTS.find((x) => x.key === key)
  return s ? `${s.label} · ${s.window}` : 'Outside window'
}

// "🌅 Morning", or "⚠ Outside window"
export const shiftShort = (key: ShiftKey | null) => {
  const s = SHIFTS.find((x) => x.key === key)
  return s ? `${s.icon} ${s.label}` : '⚠ Outside window'
}

export type SlotLook = { variant: 'green' | 'red' | 'blue' | 'neutral'; label: string }

export function slotLook(slot: ShiftSlot): SlotLook {
  switch (slot.status) {
    case 'done': return { variant: 'green', label: 'Counted' }
    case 'missed': return { variant: 'red', label: 'Missed' }
    case 'open': return { variant: 'blue', label: 'Open now' }
    default: return { variant: 'neutral', label: 'Upcoming' }
  }
}
