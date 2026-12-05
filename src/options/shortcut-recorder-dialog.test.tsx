/** @vitest-environment jsdom */

import { act } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest'
import type { TranslationKey } from '../shared/i18n'
import { DEFAULT_BINDINGS } from '../shared/keys'
import { mediaBinding } from '../shared/media-keys'
import { normalizeSettings } from '../shared/settings'
import { chromeSettingsStorage } from '../shared/settings-storage'
import { ShortcutRecorderDialog } from './shortcut-recorder-dialog'
import { useSettingsEditor } from './use-settings-editor'

const t = (key: TranslationKey): string => key

const RecorderHarness = () => {
  const editor = useSettingsEditor()

  return (
    <>
      <button type="button" onClick={() => editor.startRecording('speedUp')}>
        Open recorder
      </button>
      <ShortcutRecorderDialog
        action={editor.recordingAction}
        actionTitle="Increase speed"
        savedBindings={editor.initialBindings}
        draft={editor.recordingDraft}
        errors={editor.recordingErrors}
        saveFailed={editor.recordingSaveFailed}
        t={t}
        onCapture={editor.captureRecording}
        onCancel={editor.cancelRecording}
        onRestore={editor.restoreRecording}
        onSave={editor.saveRecording}
      />
    </>
  )
}

describe('ShortcutRecorderDialog', () => {
  let root: Root | undefined
  let storageSet: ReturnType<typeof vi.fn>
  let stored: Record<string, unknown> = {}
  const savedSettings = async () => normalizeSettings(await chromeSettingsStorage.read())

  const openRecorder = async (): Promise<void> => {
    const container = document.createElement('div')
    document.body.append(container)
    root = createRoot(container)

    await act(async () => root?.render(<RecorderHarness />))
    await act(async () => container.querySelector<HTMLButtonElement>('button')?.click())
  }

  beforeAll(() => {
    ;(globalThis as typeof globalThis & { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT = true
    storageSet = vi.fn(async (values: Record<string, unknown>) => { Object.assign(stored, values) })
    Object.defineProperty(globalThis, 'chrome', {
      configurable: true,
      value: {
        storage: {
          local: { get: async () => ({}), set: async () => {} },
          sync: {
            get: async () => ({ ...stored }),
            set: storageSet,
            remove: async (keys: string[]) => { keys.forEach(key => { delete stored[key] }) },
          },
          onChanged: {
            addListener: vi.fn(),
            removeListener: vi.fn(),
          },
        },
      },
    })
  })

  afterEach(() => {
    act(() => root?.unmount())
    document.body.replaceChildren()
    stored = {}
    storageSet.mockClear()
  })

  it('leaves navigation and activation keys available to the recorder controls', async () => {
    await openRecorder()

    const save = [...document.querySelectorAll<HTMLButtonElement>('button')].find(
      button => button.textContent === 'save'
    )
    expect(save).toBeDefined()
    for (const [key, code] of [
      ['Tab', 'Tab'],
      ['Enter', 'Enter'],
      [' ', 'Space'],
    ]) {
      const event = new KeyboardEvent('keydown', {
        key,
        code,
        bubbles: true,
        cancelable: true,
      })
      expect(save?.dispatchEvent(event)).toBe(true)
      expect(event.defaultPrevented).toBe(false)
    }
  })

  it('focuses the recording area and gives the dialog and recorder a valid description', async () => {
    await openRecorder()

    const capture = document.querySelector<HTMLInputElement>('[data-shortcut-recorder-capture]')
    const event = new KeyboardEvent('keydown', {
      key: 's',
      code: 'KeyS',
      bubbles: true,
      cancelable: true,
    })

    expect(capture).not.toBeNull()
    expect(capture).toBeInstanceOf(HTMLInputElement)
    const liveResult = document.querySelector('[role="status"][aria-live="polite"][aria-atomic="true"]')
    expect(liveResult?.textContent).toContain('Shift')
    expect(capture?.getAttribute('aria-describedby')).toBeTruthy()
    expect(document.getElementById(capture?.getAttribute('aria-describedby') ?? '')?.textContent).toBe(
      'recordShortcutDescription'
    )
    const dialog = document.querySelector<HTMLElement>('[data-slot="dialog-content"]')
    const overlay = document.querySelector<HTMLElement>('[data-slot="dialog-overlay"]')
    expect(document.activeElement).toBe(capture)
    expect(dialog?.classList).toContain('duration-100')
    expect(dialog?.classList).not.toContain('duration-200')
    expect(overlay?.classList).toContain('duration-100')
    expect(dialog?.getAttribute('aria-describedby')).toBe(capture?.getAttribute('aria-describedby'))
    expect(document.getElementById(dialog?.getAttribute('aria-describedby') ?? '')).not.toBeNull()
    act(() => capture?.dispatchEvent(event))
    expect(event.defaultPrevented).toBe(true)
    expect(capture?.value).toBe('S')
    expect(liveResult?.textContent).toBe('S')
  })

  it('records a media key alongside the original keyboard shortcut without a picker', async () => {
    await openRecorder()
    const button = (label: string) => [...document.querySelectorAll<HTMLButtonElement>('button')]
      .find(item => item.textContent === label)!
    act(() => button('addShortcut').click())
    expect(document.querySelector('[role="dialog"] select, [role="dialog"] [role="combobox"]')).toBeNull()
    const [, second] = document.querySelectorAll<HTMLInputElement>('[data-shortcut-recorder-capture]')
    act(() => second.dispatchEvent(new KeyboardEvent('keydown', {
      code: 'MediaTrackNext', key: 'MediaTrackNext', bubbles: true, cancelable: true,
    })))
    await act(async () => button('save').click())
    expect((await savedSettings()).bindings.speedUp).toEqual([
      DEFAULT_BINDINGS.speedUp, mediaBinding('MediaTrackNext'),
    ])
  })

  it('focuses added fields, validates each shortcut and saves only the remaining assignments', async () => {
    await openRecorder()
    const fields = () => [...document.querySelectorAll<HTMLInputElement>('[data-shortcut-recorder-capture]')]
    const button = (label: string) => [...document.querySelectorAll<HTMLButtonElement>('button')]
      .find(item => item.textContent === label)!
    const press = (index: number, code: string, key: string) => act(() => {
      fields()[index].dispatchEvent(new KeyboardEvent('keydown', { code, key, bubbles: true, cancelable: true }))
    })
    act(() => button('addShortcut').click())
    expect(document.activeElement).toBe(fields()[1])
    press(1, '', 'MediaNextTrack')
    act(() => button('addShortcut').click())
    expect(document.activeElement).toBe(fields()[2])
    expect(button('addShortcut').disabled).toBe(true)

    press(2, 'Unidentified', 'Process')
    expect(fields()[2].getAttribute('aria-invalid')).toBe('true')
    expect(button('save').disabled).toBe(true)
    press(2, 'MediaTrackNext', 'MediaTrackNext')
    expect(fields().map(field => field.getAttribute('aria-invalid'))).toEqual([null, 'true', 'true'])
    press(2, 'KeyS', 's')
    expect(button('save').disabled).toBe(false)
    act(() => document.querySelectorAll<HTMLButtonElement>('button[aria-label^="clearShortcut"]')[0].click())
    expect(fields()[0].value).toBe('')
    act(() => document.querySelectorAll<HTMLButtonElement>('button[aria-label^="removeShortcut"]')[2].click())
    expect(document.activeElement).toBe(fields()[0])
    expect(storageSet).not.toHaveBeenCalled()
    await act(async () => button('save').click())
    expect((await savedSettings()).bindings.speedUp).toEqual([
      { ...mediaBinding('MediaTrackNext'), key: 'MediaNextTrack' },
    ])
  })

  it('restores all fields to their opening values and allows saving an unassigned action', async () => {
    await openRecorder()
    const button = (label: string) => [...document.querySelectorAll<HTMLButtonElement>('button')]
      .find(item => item.textContent === label)!
    const clear = () => document.querySelector<HTMLButtonElement>('button[aria-label^="clearShortcut"]')!.click()
    act(() => clear())
    act(() => button('addShortcut').click())
    act(() => button('restoreShortcutDraft').click())
    expect(document.querySelectorAll('[data-shortcut-recorder-capture]')).toHaveLength(1)
    expect(document.querySelector<HTMLInputElement>('[data-shortcut-recorder-capture]')?.value).toContain('Shift')
    expect(storageSet).not.toHaveBeenCalled()
    act(() => clear())
    await act(async () => button('save').click())
    expect((await savedSettings()).bindings).toMatchObject({
      speedUp: [], holdSpeed: [DEFAULT_BINDINGS.holdSpeed],
    })
  })

  it('keeps a captured draft open after storage fails so save can be retried', async () => {
    storageSet.mockRejectedValueOnce(new Error('sync unavailable')).mockResolvedValueOnce(undefined)
    await openRecorder()

    const capture = document.querySelector<HTMLInputElement>('[data-shortcut-recorder-capture]')
    act(() => {
      capture?.dispatchEvent(
        new KeyboardEvent('keydown', {
          key: 's',
          code: 'KeyS',
          bubbles: true,
          cancelable: true,
        })
      )
    })
    const findSave = () =>
      [...document.querySelectorAll<HTMLButtonElement>('button')].find(
        button => button.textContent === 'save'
      )

    await act(async () => findSave()?.click())

    expect(document.querySelector('[data-slot="dialog-content"]')).not.toBeNull()
    expect(capture?.value).toBe('S')
    expect(
      [...document.querySelectorAll('[data-slot="dialog-content"] [role="alert"]')].some(alert =>
        alert.textContent?.includes('saveFailed')
      )
    ).toBe(true)

    await act(async () => findSave()?.click())

    expect(document.querySelector('[data-slot="dialog-content"]')).toBeNull()
  })

  it('does not capture letters while a recorder control has focus', async () => {
    await openRecorder()

    const capture = document.querySelector<HTMLInputElement>('[data-shortcut-recorder-capture]')
    act(() => {
      capture?.dispatchEvent(new KeyboardEvent('keydown', {
        key: 's',
        code: 'KeyS',
        bubbles: true,
        cancelable: true,
      }))
    })

    const restore = [...document.querySelectorAll<HTMLButtonElement>('button')].find(
      button => button.textContent === 'restoreShortcutDraft'
    )
    restore?.focus()
    expect(document.activeElement).toBe(restore)

    const event = new KeyboardEvent('keydown', {
      key: 'd',
      code: 'KeyD',
      bubbles: true,
      cancelable: true,
    })
    act(() => restore?.dispatchEvent(event))

    expect(event.defaultPrevented).toBe(false)
    expect(capture?.value).toBe('S')
  })

  it('records Space immediately after restoring from the footer', async () => {
    await openRecorder()

    const capture = document.querySelector<HTMLInputElement>('[data-shortcut-recorder-capture]')
    act(() => {
      capture?.dispatchEvent(new KeyboardEvent('keydown', {
        key: 's',
        code: 'KeyS',
        bubbles: true,
        cancelable: true,
      }))
    })

    const restore = [...document.querySelectorAll<HTMLButtonElement>('button')].find(
      button => button.textContent === 'restoreShortcutDraft'
    )
    act(() => {
      restore?.focus()
      restore?.click()
    })
    expect(document.activeElement).toBe(capture)

    act(() => {
      capture?.dispatchEvent(new KeyboardEvent('keydown', {
        key: ' ',
        code: 'Space',
        bubbles: true,
        cancelable: true,
      }))
    })

    expect(capture?.value).toBe('Space')
  })

  it('does not capture modified activation keys while a footer button is focused', async () => {
    await openRecorder()

    const capture = document.querySelector<HTMLInputElement>('[data-shortcut-recorder-capture]')
    act(() => {
      capture?.dispatchEvent(new KeyboardEvent('keydown', {
        key: 's',
        code: 'KeyS',
        bubbles: true,
        cancelable: true,
      }))
    })
    const restore = [...document.querySelectorAll<HTMLButtonElement>('button')].find(
      button => button.textContent === 'restoreShortcutDraft'
    )
    restore?.focus()

    const event = new KeyboardEvent('keydown', {
      key: ' ',
      code: 'Space',
      ctrlKey: true,
      bubbles: true,
      cancelable: true,
    })
    act(() => restore?.dispatchEvent(event))

    expect(event.defaultPrevented).toBe(false)
    expect(capture?.value).toBe('S')
  })
})
