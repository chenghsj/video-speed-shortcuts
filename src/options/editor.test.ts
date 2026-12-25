import { DEFAULT_BINDINGS } from '../shared/keys'
import { describe, expect, it } from 'vitest'
import { DEFAULT_SETTINGS } from '../shared/settings'
import { appendSiteRules, applyEditorEdit, createEditorState, recordingErrors, reduceEditor } from './editor'

describe('settings editor workflow', () => {
  it('adds preferred speeds only on save and checks conflicts in both directions', () => {
    const id = 'preferred-speed:lecture'
    const binding = { ...DEFAULT_BINDINGS.speedUp, code: 'KeyQ', key: 'Q' }
    const draft = reduceEditor(createEditorState(), { type: 'add-preferred-speed', id }).state
    const invalid = reduceEditor(draft, { type: 'set-recording-speed', value: '4.5' }).state
    expect(reduceEditor(invalid, { type: 'save-recording' }).effect).toBeUndefined()
    expect(reduceEditor(draft, { type: 'cancel-recording' }).state.settings.preferredSpeeds).toEqual([])

    const speed = reduceEditor(draft, { type: 'set-recording-speed', value: '3.25' }).state
    const taken = reduceEditor(speed, { type: 'capture-bindings', bindings: DEFAULT_SETTINGS.bindings.holdSpeed }).state
    expect(recordingErrors(taken)).toEqual(['holdSpeed'])
    expect(reduceEditor(taken, { type: 'save-recording' }).effect).toBeUndefined()
    const captured = reduceEditor(taken, { type: 'capture-bindings', bindings: [binding] }).state
    const saved = reduceEditor(captured, { type: 'save-recording' }).state
    expect(saved.settings.preferredSpeeds).toEqual([{ id, bindings: [binding], speed: 3.25, enabled: true }])

    const disabled = reduceEditor(saved, { type: 'toggle-shortcut', id, enabled: false }).state
    for (const event of [
      { type: 'start-recording', action: 'speedUp' },
      { type: 'add-preferred-speed', id: 'preferred-speed:second' },
    ] as const) {
      const other = reduceEditor(disabled, event).state
      expect(recordingErrors(reduceEditor(other, { type: 'capture-bindings', bindings: [binding] }).state)).toEqual([id])
    }
    const editing = reduceEditor(disabled, { type: 'start-recording', action: id }).state
    const unbound = reduceEditor(editing, { type: 'capture-bindings', bindings: [null] }).state
    const edited = reduceEditor(unbound, { type: 'save-recording' }).state
    expect(edited.settings.preferredSpeeds).toEqual([{ id, bindings: [], speed: 3.25, enabled: false }])
    expect(reduceEditor(edited, { type: 'remove-preferred-speed', id }).state.settings.preferredSpeeds).toEqual([])
    expect(reduceEditor(edited, { type: 'reset-section', section: 'shortcuts' }).state.settings.preferredSpeeds).toEqual([])
  })

  it('commits normalized numeric drafts and rejects non-numeric drafts locally', () => {
    const state = createEditorState()
    const invalid = reduceEditor(
      reduceEditor(state, { type: 'set-number-draft', id: 'speedStep', value: 'nope' }).state,
      { type: 'commit-number', id: 'speedStep' }
    )

    expect(invalid.effect).toBeUndefined()
    expect(invalid.state.draftNumbers.speedStep).toBe(String(DEFAULT_SETTINGS.speedStep))

    const committed = reduceEditor(
      reduceEditor(state, { type: 'set-number-draft', id: 'speedStep', value: '0.5' }).state,
      { type: 'commit-number', id: 'speedStep' }
    )
    expect(committed.state.settings.speedStep).toBe(0.5)
    expect(committed.effect).toEqual({ type: 'save', settings: committed.state.settings })
  })

  it('restores the last legal value when a numeric draft is cleared', () => {
    const state = createEditorState()
    const cleared = reduceEditor(
      reduceEditor(state, { type: 'set-number-draft', id: 'maximumSpeed', value: '' }).state,
      { type: 'commit-number', id: 'maximumSpeed' }
    )

    expect(cleared.effect).toBeUndefined()
    expect(cleared.state.settings.maximumSpeed).toBe(DEFAULT_SETTINGS.maximumSpeed)
    expect(cleared.state.draftNumbers.maximumSpeed).toBe(String(DEFAULT_SETTINGS.maximumSpeed))
  })

  it('does not save an unchanged number', () => {
    const state = createEditorState({ ...DEFAULT_SETTINGS, maximumSpeed: 4 })
    const event = { type: 'commit-number', id: 'maximumSpeed' } as const
    expect(reduceEditor(state, event).effect).toBeUndefined()

    const outOfRange = reduceEditor(state, { type: 'set-number-draft', id: 'maximumSpeed', value: '10' }).state
    const committed = reduceEditor(outOfRange, event)
    expect(committed.effect).toBeUndefined()
    expect(committed.state.draftNumbers.maximumSpeed).toBe('4')

    // Another device may have saved the submitted number first.
    const draft = reduceEditor(state, { type: 'set-number-draft', id: 'maximumSpeed', value: '3' }).state
    const latest = { ...DEFAULT_SETTINGS, maximumSpeed: 3 }
    expect(applyEditorEdit(draft, event, latest)).toBe(latest)
  })

  it('commits target speed above the step-adjustment maximum', () => {
    const state = createEditorState({
      ...DEFAULT_SETTINGS,
      minimumSpeed: 0.5,
      maximumSpeed: 2,
    })
    const editing = reduceEditor(state, { type: 'start-recording', action: 'toggleTargetSpeed' }).state
    const draft = reduceEditor(editing, { type: 'set-recording-speed', value: '3' }).state
    const committed = reduceEditor(draft, { type: 'save-recording' })

    expect(committed.state.settings.targetSpeed).toBe(3)
  })

  it('keeps shortcut captures as a draft until explicitly saved', () => {
    const state = reduceEditor(createEditorState(), {
      type: 'start-recording',
      action: 'speedUp',
    }).state
    expect(state.recordingDraft).toEqual(DEFAULT_SETTINGS.bindings.speedUp)

    const targetConflict = reduceEditor(state, {
      type: 'capture-bindings',
      bindings: DEFAULT_SETTINGS.bindings.toggleTargetSpeed,
    })

    expect(targetConflict.state.recordingAction).toBe('speedUp')
    expect(targetConflict.state.recordingDraft).toEqual(DEFAULT_SETTINGS.bindings.toggleTargetSpeed)
    expect(recordingErrors(targetConflict.state)).toEqual(['toggleTargetSpeed'])

    const conflict = reduceEditor(state, {
      type: 'capture-bindings',
      bindings: DEFAULT_SETTINGS.bindings.speedDown,
    })

    expect(conflict.state.recordingAction).toBe('speedUp')
    expect(conflict.state.recordingDraft).toEqual(DEFAULT_SETTINGS.bindings.speedDown)
    expect(recordingErrors(conflict.state)).toEqual(['speedDown'])
    expect(conflict.effect).toBeUndefined()

    const blockedSave = reduceEditor(conflict.state, {
      type: 'save-recording',
    })
    expect(blockedSave.state).toBe(conflict.state)
    expect(blockedSave.effect).toBeUndefined()

    const binding = {
      ...DEFAULT_BINDINGS.speedUp,
      code: 'KeyS',
      key: 's',
    }
    const captured = reduceEditor(conflict.state, {
      type: 'capture-bindings',
      bindings: [binding],
    })
    expect(captured.state.recordingAction).toBe('speedUp')
    expect(captured.state.recordingDraft).toEqual([binding])
    expect(recordingErrors(captured.state).filter(Boolean)).toEqual([])
    expect(captured.state.settings.bindings.speedUp).toEqual(DEFAULT_SETTINGS.bindings.speedUp)
    expect(captured.effect).toBeUndefined()

    const saved = reduceEditor(captured.state, { type: 'save-recording' })
    expect(saved.state.recordingAction).toBe('speedUp')
    expect(saved.state.recordingDraft).toEqual([binding])
    expect(saved.state.settings.bindings.speedUp).toEqual([binding])
    expect(saved.effect?.type).toBe('save')

    const completed = reduceEditor(saved.state, {
      type: 'save-succeeded',
      recording: saved.effect?.recording,
    })
    expect(completed.state.recordingAction).toBeNull()
    expect(completed.state.recordingDraft).toEqual([])
  })

  it('restores or cancels a shortcut recording draft without saving', () => {
    const recording = reduceEditor(createEditorState(), {
      type: 'start-recording',
      action: 'speedUp',
    }).state
    const changed = reduceEditor(recording, {
      type: 'capture-bindings',
      bindings: [{ ...DEFAULT_BINDINGS.speedUp, code: 'KeyS', key: 's' }],
    }).state

    const restored = reduceEditor(changed, { type: 'restore-recording' })
    expect(restored.state.recordingDraft).toEqual(DEFAULT_SETTINGS.bindings.speedUp)
    expect(recordingErrors(restored.state).filter(Boolean)).toEqual([])
    expect(restored.effect).toBeUndefined()

    const cancelled = reduceEditor(changed, { type: 'cancel-recording' })
    expect(cancelled.state.recordingAction).toBeNull()
    expect(cancelled.state.recordingDraft).toEqual([])
    expect(cancelled.state.settings.bindings.speedUp).toEqual(DEFAULT_SETTINGS.bindings.speedUp)
    expect(cancelled.effect).toBeUndefined()
  })

  it('adopts a synced binding when the recording draft is untouched', () => {
    const syncedBinding = {
      ...DEFAULT_BINDINGS.speedUp,
      code: 'KeyS',
      key: 's',
    }
    const recording = reduceEditor(createEditorState(), {
      type: 'start-recording',
      action: 'speedUp',
    }).state

    const synced = reduceEditor(recording, {
      type: 'settings-changed',
      settings: {
        ...recording.settings,
        bindings: {
          ...recording.settings.bindings,
          speedUp: [syncedBinding],
        },
      },
    }).state

    expect(synced.recordingDraft).toEqual([syncedBinding])

    const saved = reduceEditor(synced, { type: 'save-recording' })
    expect(saved.state.settings.bindings.speedUp).toEqual([syncedBinding])
  })

  it('preserves an edited recording draft when the same binding syncs externally', () => {
    const draft = {
      ...DEFAULT_BINDINGS.speedUp,
      code: 'KeyD',
      key: 'd',
    }
    const recording = reduceEditor(createEditorState(), {
      type: 'start-recording',
      action: 'speedUp',
    }).state
    const captured = reduceEditor(recording, {
      type: 'capture-bindings',
      bindings: [draft],
    }).state

    const synced = reduceEditor(captured, {
      type: 'settings-changed',
      settings: {
        ...captured.settings,
        bindings: {
          ...captured.settings.bindings,
          speedUp: [{
            ...DEFAULT_BINDINGS.speedUp,
            code: 'KeyS',
            key: 's',
          }],
        },
      },
    }).state

    expect(synced.recordingDraft).toEqual([draft])
  })

  it('rechecks a recording draft against the latest settings before saving', () => {
    const draft = {
      ...DEFAULT_BINDINGS.speedUp,
      code: 'KeyS',
      key: 's',
    }
    const recording = reduceEditor(createEditorState(), {
      type: 'start-recording',
      action: 'speedUp',
    }).state
    const captured = reduceEditor(recording, {
      type: 'capture-bindings',
      bindings: [draft],
    }).state
    const externallyChanged = reduceEditor(captured, {
      type: 'settings-changed',
      settings: {
        ...captured.settings,
        bindings: {
          ...captured.settings.bindings,
          speedDown: [draft],
        },
      },
    }).state

    expect(recordingErrors(externallyChanged)).toEqual(['speedDown'])

    const saved = reduceEditor(externallyChanged, { type: 'save-recording' })

    expect(saved.state.recordingAction).toBe('speedUp')
    expect(saved.state.recordingDraft).toEqual([draft])
    expect(recordingErrors(saved.state)).toEqual(['speedDown'])
    expect(saved.state.settings.bindings.speedUp).toEqual(DEFAULT_SETTINGS.bindings.speedUp)
    expect(saved.effect).toBeUndefined()
  })

  it('clears a recording conflict when synced settings free the draft binding', () => {
    const recording = reduceEditor(createEditorState(), {
      type: 'start-recording',
      action: 'speedUp',
    }).state
    const conflicting = reduceEditor(recording, {
      type: 'capture-bindings',
      bindings: DEFAULT_SETTINGS.bindings.speedDown,
    }).state

    const externallyChanged = reduceEditor(conflicting, {
      type: 'settings-changed',
      settings: {
        ...conflicting.settings,
        bindings: {
          ...conflicting.settings.bindings,
          speedDown: [{
            ...DEFAULT_BINDINGS.speedDown,
            code: 'KeyD',
            key: 'd',
          }],
        },
      },
    }).state

    expect(recordingErrors(externallyChanged).filter(Boolean)).toEqual([])
  })

  it('owns site-scope validation, duplicate detection, and mutations', () => {
    const rule = { enabled: false, targetSpeed: null, showIndicator: null }
    expect(() => appendSiteRules([], '', rule)).toThrow(expect.objectContaining({ key: 'invalid', line: 1 }))
    const added = appendSiteRules([], 'https://YouTube.com/watch?v=1', rule)
    expect(added).toEqual([{ ...rule, host: 'youtube.com' }])
    for (const [rules, text, key, line] of [
      [added, 'youtube.com', 'duplicate', 1],
      [[], 'youtube.com\nhttps://youtube.com/watch', 'duplicate', 2],
      [[], 'youtube.com\nnot-a-domain', 'invalid', 2],
    ] as const) {
      expect(() => appendSiteRules([...rules], text, rule)).toThrow(expect.objectContaining({ key, line }))
    }
    expect(appendSiteRules([], 'http://nas/', rule)).toEqual([{ ...rule, host: 'nas' }])
    const siteRules = appendSiteRules([], 'youtube.com\nhttps://Example.com/watch\n', rule)
    expect(siteRules).toEqual([{ ...rule, host: 'youtube.com' }, { ...rule, host: 'example.com' }])
    const multiple = createEditorState({ ...DEFAULT_SETTINGS, siteRules })

    const customized = reduceEditor(multiple, {
      type: 'patch-site-rule',
      host: 'youtube.com',
      changes: { enabled: false, targetSpeed: 1.5, showIndicator: false },
    })
    expect(customized.state.settings.siteRules.find(entry => entry.host === 'youtube.com')).toEqual({
      host: 'youtube.com',
      enabled: false,
      targetSpeed: 1.5,
      showIndicator: false,
    })

    const batchEdited = reduceEditor(customized.state, {
      type: 'patch-site-rules',
      hosts: ['youtube.com', 'example.com'],
      changes: { enabled: true, targetSpeed: 1.75, showIndicator: true },
    })
    expect(batchEdited.state.settings.siteRules).toEqual([
      { host: 'example.com', enabled: true, targetSpeed: 1.75, showIndicator: true },
      { host: 'youtube.com', enabled: true, targetSpeed: 1.75, showIndicator: true },
    ])
    expect(batchEdited.effect).toEqual({ type: 'save', settings: batchEdited.state.settings })

    const custom = { enabled: true, targetSpeed: 1.5, showIndicator: false }
    expect(appendSiteRules([], 'video.example.com', custom)).toEqual([{ ...custom, host: 'video.example.com' }])

    const removed = reduceEditor(multiple, {
      type: 'remove-site-rules',
      hosts: ['youtube.com', 'example.com'],
    })
    expect(removed.state.settings.siteRules).toEqual([])
    expect(removed.effect?.type).toBe('save')
  })

  it('keeps save status transitions separate from the edit policy', () => {
    const failed = reduceEditor(createEditorState(), { type: 'save-failed' })
    expect(failed.state.statusKey).toBe('saveFailed')
    expect(reduceEditor(failed.state, { type: 'save-succeeded' }).state.statusKey).toBe('autoSave')
  })

  it('keeps a submitted shortcut draft available when saving fails', () => {
    const binding = {
      ...DEFAULT_BINDINGS.speedUp,
      code: 'KeyS',
      key: 's',
    }
    const recording = reduceEditor(createEditorState(), {
      type: 'start-recording',
      action: 'speedUp',
    }).state
    const captured = reduceEditor(recording, {
      type: 'capture-bindings',
      bindings: [binding],
    }).state
    const submitted = reduceEditor(captured, { type: 'save-recording' })

    const failed = reduceEditor(submitted.state, { type: 'save-failed' })

    expect(failed.state.recordingAction).toBe('speedUp')
    expect(failed.state.recordingDraft).toEqual([binding])
    expect(failed.state.statusKey).toBe('saveFailed')
  })

  it('does not close a newer recording when an older save succeeds', () => {
    const firstRecording = reduceEditor(createEditorState(), {
      type: 'start-recording',
      action: 'speedUp',
    }).state
    const submitted = reduceEditor(firstRecording, { type: 'save-recording' })
    const cancelled = reduceEditor(submitted.state, { type: 'cancel-recording' }).state
    const reopened = reduceEditor(cancelled, {
      type: 'start-recording',
      action: 'speedUp',
    }).state

    const staleSuccess = reduceEditor(reopened, {
      type: 'save-succeeded',
      recording: submitted.effect?.recording,
    })

    expect(staleSuccess.state.recordingAction).toBe('speedUp')
    expect(staleSuccess.state.recordingDraft).toEqual(reopened.recordingDraft)
  })

  it('restores only the requested settings section', () => {
    const customized = createEditorState({
      ...DEFAULT_SETTINGS,
      enabled: false,
      minimumSpeed: 0.5,
      maximumSpeed: 8,
      speedStep: 0.5,
      targetSpeed: 3,
      holdSpeed: 3,
      holdDelayMs: 500,
      showIndicator: false,
      locale: 'en',
      theme: 'dark',
      bindings: {
        ...DEFAULT_SETTINGS.bindings,
        speedUp: [{ ...DEFAULT_BINDINGS.speedUp, code: 'KeyS', key: 's' }],
      },
      shortcutEnabled: {
        ...DEFAULT_SETTINGS.shortcutEnabled,
        speedUp: false,
      },
      siteRules: [{ host: 'youtube.com', enabled: true, targetSpeed: null, showIndicator: null }],
    })

    const restored = reduceEditor(customized, { type: 'reset-section', section: 'quickControls' })

    expect(restored.state.settings).toEqual({
      ...customized.settings,
      minimumSpeed: DEFAULT_SETTINGS.minimumSpeed,
      maximumSpeed: DEFAULT_SETTINGS.maximumSpeed,
      speedStep: DEFAULT_SETTINGS.speedStep,
      holdSpeed: DEFAULT_SETTINGS.holdSpeed,
      holdDelayMs: DEFAULT_SETTINGS.holdDelayMs,
      showIndicator: false,
    })
    expect(restored.state.settings.enabled).toBe(false)
    expect(restored.state.settings.locale).toBe('en')
    expect(restored.state.settings.siteRules).toEqual([
      { host: 'youtube.com', enabled: true, targetSpeed: null, showIndicator: null },
    ])
    expect(restored.effect).toEqual({ type: 'save', settings: restored.state.settings })
  })

  it('clears transient state when restoring shortcuts', () => {
    const recording = reduceEditor(createEditorState(), {
      type: 'start-recording',
      action: 'speedUp',
    }).state
    const shortcuts = reduceEditor(recording, { type: 'reset-section', section: 'shortcuts' })
    expect(shortcuts.state.recordingAction).toBeNull()
    expect(shortcuts.state.recordingDraft).toEqual([])
    expect(shortcuts.state.settings.bindings).toEqual(DEFAULT_SETTINGS.bindings)
    expect(shortcuts.state.settings.shortcutEnabled).toEqual(DEFAULT_SETTINGS.shortcutEnabled)
  })

  it('restores only the requested shortcut binding and enabled state', () => {
    const customized = createEditorState({
      ...DEFAULT_SETTINGS,
      bindings: {
        ...DEFAULT_SETTINGS.bindings,
        speedUp: [{
          ...DEFAULT_BINDINGS.speedUp,
          code: 'KeyS',
          key: 's',
        }],
        speedDown: [{
          ...DEFAULT_BINDINGS.speedDown,
          code: 'KeyD',
          key: 'd',
        }],
      },
      shortcutEnabled: {
        ...DEFAULT_SETTINGS.shortcutEnabled,
        speedUp: false,
        speedDown: false,
      },
    })

    const restored = reduceEditor(customized, {
      type: 'reset-shortcut',
      action: 'speedUp',
    })

    expect(restored.state.settings.bindings.speedUp).toEqual(DEFAULT_SETTINGS.bindings.speedUp)
    expect(restored.state.settings.shortcutEnabled.speedUp).toBe(DEFAULT_SETTINGS.shortcutEnabled.speedUp)
    expect(restored.state.settings.bindings.speedDown).toEqual(customized.settings.bindings.speedDown)
    expect(restored.state.settings.shortcutEnabled.speedDown).toBe(false)
    expect(restored.effect).toEqual({
      type: 'save',
      settings: restored.state.settings,
    })
  })

  it('opens a conflicting default binding as a recording draft instead of saving a duplicate', () => {
    const customized = createEditorState({
      ...DEFAULT_SETTINGS,
      bindings: {
        ...DEFAULT_SETTINGS.bindings,
        speedUp: [{
          ...DEFAULT_BINDINGS.speedUp,
          code: 'KeyS',
          key: 's',
        }],
        speedDown: structuredClone(DEFAULT_SETTINGS.bindings.speedUp),
      },
    })

    const restored = reduceEditor(customized, {
      type: 'reset-shortcut',
      action: 'speedUp',
    })

    expect(restored.state.settings).toBe(customized.settings)
    expect(restored.state.recordingAction).toBe('speedUp')
    expect(restored.state.recordingDraft).toEqual(DEFAULT_SETTINGS.bindings.speedUp)
    expect(recordingErrors(restored.state)).toEqual(['speedDown'])
    expect(restored.effect).toBeUndefined()
  })

  it('keeps the saved enabled state after restoring a conflicting reset draft', () => {
    const customized = createEditorState({
      ...DEFAULT_SETTINGS,
      bindings: {
        ...DEFAULT_SETTINGS.bindings,
        speedUp: [{
          ...DEFAULT_BINDINGS.speedUp,
          code: 'KeyS',
          key: 's',
        }],
        speedDown: structuredClone(DEFAULT_SETTINGS.bindings.speedUp),
      },
      shortcutEnabled: {
        ...DEFAULT_SETTINGS.shortcutEnabled,
        speedUp: false,
      },
    })
    const resetting = reduceEditor(customized, {
      type: 'reset-shortcut',
      action: 'speedUp',
    }).state
    const restored = reduceEditor(resetting, { type: 'restore-recording' }).state

    const saved = reduceEditor(restored, { type: 'save-recording' })

    expect(saved.state.settings.bindings.speedUp).toEqual(customized.settings.bindings.speedUp)
    expect(saved.state.settings.shortcutEnabled.speedUp).toBe(false)
  })

  it('restores the enabled default after resolving a reset binding conflict', () => {
    const customized = createEditorState({
      ...DEFAULT_SETTINGS,
      bindings: {
        ...DEFAULT_SETTINGS.bindings,
        speedUp: [{
          ...DEFAULT_BINDINGS.speedUp,
          code: 'KeyS',
          key: 's',
        }],
        speedDown: structuredClone(DEFAULT_SETTINGS.bindings.speedUp),
      },
      shortcutEnabled: {
        ...DEFAULT_SETTINGS.shortcutEnabled,
        speedUp: false,
      },
    })
    const resetting = reduceEditor(customized, {
      type: 'reset-shortcut',
      action: 'speedUp',
    }).state
    const resolved = reduceEditor(resetting, {
      type: 'capture-bindings',
      bindings: [{
        ...DEFAULT_BINDINGS.speedUp,
        code: 'KeyU',
        key: 'u',
      }],
    }).state

    const saved = reduceEditor(resolved, { type: 'save-recording' })

    expect(saved.state.settings.shortcutEnabled.speedUp).toBe(
      DEFAULT_SETTINGS.shortcutEnabled.speedUp
    )
    expect(saved.effect).toEqual({
      type: 'save',
      settings: saved.state.settings,
      recording: {
        action: 'speedUp',
        revision: resolved.recordingRevision,
      },
    })
  })

  it('replaces all settings and clears transient editor state after an import succeeds', () => {
    let state = reduceEditor(createEditorState(), {
      type: 'start-recording',
      action: 'speedUp',
    }).state
    state = reduceEditor(state, {
      type: 'capture-bindings',
      bindings: DEFAULT_SETTINGS.bindings.speedDown,
    }).state
    state = reduceEditor(state, { type: 'save-failed' }).state

    const imported = {
      ...DEFAULT_SETTINGS,
      enabled: false,
      locale: 'en' as const,
      theme: 'dark' as const,
      siteRules: [{ host: 'youtube.com', enabled: true, targetSpeed: 1.5, showIndicator: false }],
    }
    const replaced = reduceEditor(state, {
      type: 'replace-settings-succeeded',
      settings: imported,
    })

    expect(replaced.effect).toBeUndefined()
    expect(replaced.state.settings).toEqual(imported)
    expect(replaced.state.recordingAction).toBeNull()
    expect(replaced.state.recordingDraft).toEqual([])
    expect(recordingErrors(replaced.state).filter(Boolean)).toEqual([])
    expect(replaced.state.statusKey).toBe('autoSave')
    expect(replaced.state.draftNumbers.speedStep).toBe(String(imported.speedStep))
  })
})
