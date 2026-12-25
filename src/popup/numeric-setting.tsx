import { useEffect, useState } from 'react'
import { ScrubbableLabel } from '../components/scrubbable-label'
import { Input } from '../components/ui/input'
import { Label } from '../components/ui/label'
import {
  clampNumericSetting,
  NUMERIC_SETTING_CONSTRAINTS,
  resolveNumericDraft,
  type NumericSettingId,
} from '../shared/numeric-settings'

export const NumericSetting = ({
  id,
  setting,
  label,
  value,
  onCommit,
}: {
  id: string
  setting: NumericSettingId
  label: string
  value: number
  onCommit: (value: number) => void
}) => {
  const { min, max, step } = NUMERIC_SETTING_CONSTRAINTS[setting]
  const [draft, setDraft] = useState(String(value))

  useEffect(() => setDraft(String(value)), [value])

  const commit = (nextDraft: string) => {
    const nextValue = clampNumericSetting(setting, resolveNumericDraft(nextDraft, value))
    setDraft(String(nextValue))
    if (nextValue !== value) onCommit(nextValue)
  }

  return (
    <div className="space-y-1">
      <Label htmlFor={id} className="text-[11px] text-muted-foreground">
        <ScrubbableLabel
          value={resolveNumericDraft(draft, value)}
          min={min}
          max={max}
          step={step}
          onChange={nextValue => setDraft(String(nextValue))}
          onCommit={nextValue => commit(String(nextValue))}
        >
          {label}
        </ScrubbableLabel>
      </Label>
      <Input
        id={id}
        type="number"
        min={min}
        max={max}
        step={step}
        value={draft}
        onChange={event => setDraft(event.target.value)}
        onWheel={event => event.currentTarget.blur()}
        onBlur={() => commit(draft)}
        onKeyDown={event => { if (event.key === 'Enter') commit(draft) }}
        className="h-8 text-xs"
      />
    </div>
  )
}
