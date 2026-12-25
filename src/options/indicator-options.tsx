import { SelectItem } from '../components/ui/select'
import type { TranslationKey } from '../shared/i18n'

// Spells out what the general setting currently does, like the inherited speeds.
export const IndicatorOptions = ({ generalIndicator, t }: {
  generalIndicator: boolean
  t: (key: TranslationKey, values?: Record<string, string | number>) => string
}) => (
  <>
    <SelectItem value="inherit">{t('inheritedIndicator', { value: t(generalIndicator ? 'show' : 'hide') })}</SelectItem>
    <SelectItem value="show">{t('show')}</SelectItem>
    <SelectItem value="hide">{t('hide')}</SelectItem>
  </>
)
