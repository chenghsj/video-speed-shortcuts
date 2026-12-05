import { useId, useRef } from 'react'
import { ShortcutKeyFields } from './shortcut-key-fields'
import { ScrubbableLabel } from '../components/scrubbable-label'
import { Alert, AlertTitle } from '../components/ui/alert'
import { Button } from '../components/ui/button'
import { Input } from '../components/ui/input'
import { Label } from '../components/ui/label'
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '../components/ui/dialog'
import { Separator } from '../components/ui/separator'
import { bindingsEqual } from '../shared/keys'
import type { TranslationKey } from '../shared/i18n'
import { NUMERIC_SETTING_CONSTRAINTS, resolveNumericDraft } from '../shared/numeric-settings'
import type { KeyBinding, ShortcutId } from '../shared/types'

type Translate = (key: TranslationKey, values?: Record<string, string | number>) => string

type ShortcutRecorderDialogProps = {
  action: ShortcutId | null
  actionTitle: string
  adding?: boolean
  speedField?: { value: string; saved: number; valid: boolean; min: number; onChange: (value: string) => void } | null
  savedBindings: KeyBinding[]
  draft: (KeyBinding | null)[]
  errors: (string | null)[]
  saveFailed: boolean
  t: Translate
  onCapture: (bindings: (KeyBinding | null)[]) => void
  onCancel: () => void
  onRestore: () => void
  onSave: () => void
}

export const ShortcutRecorderDialog = ({
  action,
  actionTitle,
  adding,
  speedField,
  savedBindings,
  draft,
  errors,
  saveFailed,
  t,
  onCapture,
  onCancel,
  onRestore,
  onSave,
}: ShortcutRecorderDialogProps) => {
  const descriptionId = useId()
  const captureRef = useRef<HTMLInputElement>(null)
  const returnFocus = useRef<HTMLElement | null>(null)
  const speedRef = useRef<HTMLInputElement>(null)
  const original = savedBindings.length ? savedBindings : [null]
  const slots = draft.length ? draft : [null]
  const bindingChanged = slots.length !== original.length || slots.some((key, i) => {
    const saved = original[i]
    return key && saved ? !bindingsEqual(key, saved) || key.key !== saved.key : key !== saved
  })
  const canRestore = bindingChanged || (speedField && speedField.value !== String(speedField.saved))
  const canSave = !errors.some(Boolean) && (!speedField || speedField.valid)
  const { max, step } = NUMERIC_SETTING_CONSTRAINTS.targetSpeed

  return (
    <Dialog
      open={Boolean(action)}
      onOpenChange={open => {
        if (!open) onCancel()
      }}
    >
      <DialogContent
        aria-describedby={descriptionId}
        className="max-h-[calc(100dvh-2rem)] overflow-y-auto rounded-xl border-0 bg-popover p-4 text-sm text-popover-foreground ring-1 ring-foreground/10 shadow-none duration-100 sm:max-w-sm"
        overlayClassName="isolate bg-black/10 duration-100 supports-backdrop-filter:backdrop-blur-xs"
        closeButtonClassName="top-2 right-2 inline-flex size-7 items-center justify-center rounded-md opacity-100 hover:bg-muted hover:text-foreground focus:ring-3 focus:ring-ring/50 focus:ring-offset-0"
        onOpenAutoFocus={event => {
          event.preventDefault()
          returnFocus.current = document.activeElement instanceof HTMLElement ? document.activeElement : null
          if (speedRef.current) speedRef.current.select()
          else captureRef.current?.focus()
        }}
        onCloseAutoFocus={event => {
          if (!returnFocus.current?.isConnected) return
          event.preventDefault()
          returnFocus.current.focus()
        }}
      >
        <DialogHeader className="text-left">
          <DialogTitle className="font-heading text-base font-medium">
            {t(adding ? 'addPreferredSpeed' : speedField ? 'editPreferredSpeed' : 'recordShortcutTitle')}
          </DialogTitle>
          <DialogDescription id={descriptionId}>
            {speedField ? t('preferredSpeedKeyHint') : t('recordShortcutDescription', { action: actionTitle })}
          </DialogDescription>
        </DialogHeader>

        <div className="flex flex-col gap-4">
          {speedField && (
            <div className="grid gap-1.5">
              <Label htmlFor="recording-speed">
                <ScrubbableLabel
                  className="w-full"
                  value={resolveNumericDraft(speedField.value, speedField.saved)}
                  min={speedField.min}
                  max={max}
                  step={step}
                  onChange={value => speedField.onChange(String(value))}
                >
                  {t('targetSpeed')} ({speedField.min}–{max}×)
                </ScrubbableLabel>
              </Label>
              <Input ref={speedRef} id="recording-speed" type="number" min={speedField.min} max={max} step={step}
                value={speedField.value} onChange={event => speedField.onChange(event.target.value)}
                aria-invalid={!speedField.valid} />
              {!speedField.valid && <p role="alert" className="text-xs text-destructive">
                {t('siteTargetSpeedInvalid', { minimum: speedField.min, maximum: max })}
              </p>}
            </div>
          )}
          <ShortcutKeyFields bindings={draft} errors={errors} descriptionId={descriptionId}
            firstField={captureRef} t={t} onChange={onCapture} />
          {saveFailed ? (
            <Alert variant="destructive">
              <AlertTitle>{t('saveFailed')}</AlertTitle>
            </Alert>
          ) : null}
        </div>

        <Separator />

        <DialogFooter className="-mx-4 -mb-4 rounded-b-xl border-t bg-muted/50 p-4 sm:justify-between">
          <Button
            variant="ghost"
            className="h-8 px-2.5 font-medium hover:bg-muted hover:text-foreground"
            onClick={() => {
              onRestore()
              captureRef.current?.focus()
            }}
            disabled={!canRestore}
            aria-label={`${t('restoreShortcutDraft')} ${actionTitle}`}
          >
            {t('restoreShortcutDraft')}
          </Button>
          <div className="flex flex-col-reverse gap-2 sm:flex-row sm:justify-end">
            <Button
              variant="outline"
              className="h-8 border-border px-2.5 font-medium shadow-none hover:bg-muted hover:text-foreground"
              onClick={onCancel}
            >
              {t('cancel')}
            </Button>
            <Button className="h-8 px-2.5 font-medium shadow-none hover:bg-primary/80" onClick={onSave} disabled={!canSave}>
              {t('save')}
            </Button>
          </div>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
}
