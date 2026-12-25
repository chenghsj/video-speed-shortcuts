import { bindingsEqual, MAX_SHORTCUT_KEYS } from '../shared/keys'
import { keyCode } from '../shared/media-keys'
import { NUMERIC_SETTING_CONSTRAINTS } from '../shared/numeric-settings'
import { DEFAULT_SETTINGS, normalizeSettings } from '../shared/settings'
import { findBoundShortcut, getShortcut, isPreferredSpeedId } from '../shared/shortcuts'
import { normalizeHostname } from '../shared/site-matching'
import {
  type KeyBinding,
  type PreferredSpeedId,
  type ShortcutAction,
  type ShortcutId,
  type SiteRule,
  type VideoSpeedSettings,
} from '../shared/types'

export const NUMBER_FIELDS = [
  { id: 'minimumSpeed', label: 'minimumSpeed', ...NUMERIC_SETTING_CONSTRAINTS.minimumSpeed },
  { id: 'maximumSpeed', label: 'maximumSpeed', ...NUMERIC_SETTING_CONSTRAINTS.maximumSpeed },
  { id: 'speedStep', label: 'speedStep', ...NUMERIC_SETTING_CONSTRAINTS.speedStep },
] as const

export const HOLD_FIELDS = [
  { id: 'holdSpeed', label: 'holdSpeed', ...NUMERIC_SETTING_CONSTRAINTS.holdSpeed },
  {
    id: 'holdDelayMs',
    label: 'holdDelay',
    ...NUMERIC_SETTING_CONSTRAINTS.holdDelayMs,
    suffix: 'ms',
  },
] as const

export type NumberFieldId =
  | (typeof NUMBER_FIELDS)[number]['id']
  | (typeof HOLD_FIELDS)[number]['id']
export type EditorStatusKey = 'autoSave' | 'saveFailed'
export type NewSiteRule = Omit<SiteRule, 'host'>
export class SiteRuleInputError extends Error {
  constructor(readonly key: 'invalid' | 'duplicate', readonly line: number) {
    super(`Site rule ${key} on line ${line}`)
  }
}

export const appendSiteRules = (rules: SiteRule[], text: string, rule: NewSiteRule): SiteRule[] => {
  const hosts = new Set(rules.map(entry => entry.host))
  const added: SiteRule[] = []
  let firstDuplicate = 0
  for (const [index, value] of text.split(/\r?\n/).entries()) {
    if (!value.trim()) continue
    // A bare word is more likely a typo than an intranet host, so those need a full URL.
    const host = normalizeHostname(value, { allowSingleLabel: value.includes('://') })
    if (!host) throw new SiteRuleInputError('invalid', index + 1)
    if (hosts.has(host)) firstDuplicate ||= index + 1
    hosts.add(host)
    added.push({ ...rule, host })
  }
  if (!added.length) throw new SiteRuleInputError('invalid', 1)
  if (firstDuplicate) throw new SiteRuleInputError('duplicate', firstDuplicate)
  return [...rules, ...added]
}

export type SiteRuleEdit = Partial<NewSiteRule> | ((latest: SiteRule) => Partial<NewSiteRule>)
const applySiteRuleEdit = (rule: SiteRule, edit: SiteRuleEdit): SiteRule =>
  ({ ...rule, ...(typeof edit === 'function' ? edit(rule) : edit) })
export type EditorSection = 'quickControls' | 'shortcuts' | 'appearance'
type RecordingSaveAttempt = { action: ShortcutId; revision: number }

export type EditorState = {
  settings: VideoSpeedSettings
  recordingAction: ShortcutId | null
  recordingNew: boolean
  recordingSpeedDraft: string | null
  recordingDraft: (KeyBinding | null)[]
  initialBindings: KeyBinding[]
  initialSpeed: number | null
  recordingDraftDirty: boolean
  recordingRestoresEnabled: boolean
  recordingRevision: number
  recordingSaveFailed: boolean
  statusKey: EditorStatusKey
  draftNumbers: Record<NumberFieldId, string>
}

export type EditorEvent =
  | { type: 'settings-changed'; settings: VideoSpeedSettings }
  | { type: 'patch-settings'; changes: Partial<VideoSpeedSettings> }
  | { type: 'set-number-draft'; id: NumberFieldId; value: string }
  | { type: 'commit-number'; id: NumberFieldId }
  | { type: 'start-recording'; action: ShortcutId }
  | { type: 'add-preferred-speed'; id: PreferredSpeedId }
  | { type: 'set-recording-speed'; value: string }
  | { type: 'cancel-recording' }
  | { type: 'capture-bindings'; bindings: (KeyBinding | null)[] }
  | { type: 'restore-recording' }
  | { type: 'save-recording' }
  | { type: 'reset-shortcut'; action: ShortcutAction }
  | { type: 'toggle-shortcut'; id: ShortcutId; enabled: boolean }
  | { type: 'remove-preferred-speed'; id: PreferredSpeedId }
  | { type: 'patch-site-rule'; host: string; changes: SiteRuleEdit }
  | { type: 'patch-site-rules'; hosts: string[]; changes: SiteRuleEdit }
  | { type: 'remove-site-rules'; hosts: string[] }
  | {
      type: 'save-succeeded'
      recording?: RecordingSaveAttempt
    }
  | {
      type: 'save-failed'
      recording?: RecordingSaveAttempt
    }
  | { type: 'replace-settings-succeeded'; settings: VideoSpeedSettings }
  | { type: 'reset-section'; section: EditorSection }

export type EditorEffect = {
  type: 'save'
  settings: VideoSpeedSettings
  recording?: RecordingSaveAttempt
}

export type EditorTransition = {
  state: EditorState
  effect?: EditorEffect
}

const draftNumbersFor = (settings: VideoSpeedSettings): Record<NumberFieldId, string> => ({
  minimumSpeed: String(settings.minimumSpeed),
  maximumSpeed: String(settings.maximumSpeed),
  speedStep: String(settings.speedStep),
  holdSpeed: String(settings.holdSpeed),
  holdDelayMs: String(settings.holdDelayMs),
})

export const createEditorState = (settings: VideoSpeedSettings = DEFAULT_SETTINGS): EditorState => ({
  settings,
  recordingAction: null,
  recordingNew: false,
  recordingSpeedDraft: null,
  recordingDraft: [],
  initialBindings: [],
  initialSpeed: null,
  recordingDraftDirty: false,
  recordingRestoresEnabled: false,
  recordingRevision: 0,
  recordingSaveFailed: false,
  statusKey: 'autoSave',
  draftNumbers: draftNumbersFor(settings),
})

const withSettings = (state: EditorState, settings: VideoSpeedSettings): EditorState => ({
  ...state,
  settings,
  draftNumbers: draftNumbersFor(settings),
})

const save = (state: EditorState, settings: VideoSpeedSettings): EditorTransition => ({
  state: withSettings(state, settings),
  effect: { type: 'save', settings },
})

export const recordingSpeedField = (state: EditorState) => {
  const id = state.recordingAction
  if (!id || (id !== 'toggleTargetSpeed' && !isPreferredSpeedId(id))) return null
  const saved = state.initialSpeed ?? 1.5
  const value = state.recordingSpeedDraft ?? String(getShortcut(state.settings, id)?.speed ?? saved)
  const speed = Number(value)
  const valid = Boolean(value.trim()) && Number.isFinite(speed) &&
    speed >= state.settings.minimumSpeed && speed <= NUMERIC_SETTING_CONSTRAINTS.targetSpeed.max
  return { saved, value, valid }
}

const clearRecordingState = (state: EditorState): EditorState => ({
  ...state,
  recordingAction: null,
  recordingNew: false,
  recordingSpeedDraft: null,
  recordingDraft: [],
  initialBindings: [],
  initialSpeed: null,
  recordingDraftDirty: false,
  recordingRestoresEnabled: false,
  recordingRevision: state.recordingRevision + 1,
  recordingSaveFailed: false,
})

const matchesRecordingSaveAttempt = (state: EditorState, attempt?: RecordingSaveAttempt): boolean =>
  Boolean(attempt && state.recordingAction === attempt.action && state.recordingRevision === attempt.revision)

export const recordingErrors = (state: EditorState) => state.recordingDraft.map((key, index) => {
  if (!key || !state.recordingAction) return null
  if (!keyCode(key)) return 'invalid'
  if (state.recordingDraft.some((other, i) => i !== index && other && bindingsEqual(other, key))) return 'duplicate'
  return findBoundShortcut(state.settings, key, state.recordingAction)?.id ?? null
})

// Replay the user's edit against the settings read under the storage lock.
// Keep the submitted input even if another setting changed before the write.
export const applyEditorEdit = (state: EditorState, event: EditorEvent, latest: VideoSpeedSettings): VideoSpeedSettings => {
  const refreshed = reduceEditor(state, { type: 'settings-changed', settings: latest }).state
  const { effect } = reduceEditor({ ...refreshed, draftNumbers: state.draftNumbers }, event)
  if (effect) return effect.settings
  // The latest settings can already hold the submitted number.
  if (event.type === 'commit-number') return latest
  throw new Error('Edit conflicts with the current settings')
}

export const reduceEditor = (state: EditorState, event: EditorEvent): EditorTransition => {
  switch (event.type) {
    case 'settings-changed': {
      const saved = state.recordingAction && getShortcut(event.settings, state.recordingAction)
      if (state.recordingAction && !state.recordingNew && !saved) {
        return { state: clearRecordingState(withSettings(state, event.settings)) }
      }
      const recordingDraft = state.recordingDraftDirty ? state.recordingDraft : saved?.bindings ?? []
      return { state: { ...withSettings(state, event.settings), recordingDraft } }
    }
    case 'patch-settings':
      return save(state, { ...state.settings, ...event.changes })
    case 'set-number-draft':
      return {
        state: {
          ...state,
          draftNumbers: { ...state.draftNumbers, [event.id]: event.value },
        },
      }
    case 'commit-number': {
      const draft = state.draftNumbers[event.id].trim()
      const value = Number(draft)
      if (!draft || !Number.isFinite(value)) {
        return {
          state: {
            ...state,
            draftNumbers: { ...state.draftNumbers, [event.id]: String(state.settings[event.id]) },
          },
        }
      }
      const settings = normalizeSettings({ ...state.settings, [event.id]: value })
      // Leaving an unchanged field must not rewrite the synchronized settings.
      if (settings[event.id] === state.settings[event.id]) return { state: withSettings(state, state.settings) }
      return save(state, settings)
    }
    case 'start-recording':
    case 'add-preferred-speed': {
      const isNew = event.type === 'add-preferred-speed'
      const id = isNew ? event.id : event.action
      const saved = getShortcut(state.settings, id)
      if (!isNew && !saved) return { state }
      return {
        state: {
          ...clearRecordingState(state),
          recordingAction: id,
          recordingNew: isNew,
          recordingDraft: saved?.bindings ?? [],
          initialBindings: saved?.bindings ?? [],
          initialSpeed: saved?.speed ?? null,
        },
      }
    }
    case 'set-recording-speed':
      return {
        state: {
          ...state,
          recordingSpeedDraft: event.value,
          recordingRevision: state.recordingRevision + 1,
          recordingSaveFailed: false,
        },
      }
    case 'cancel-recording':
      return { state: clearRecordingState(state) }
    case 'capture-bindings':
      if (!state.recordingAction || event.bindings.length > MAX_SHORTCUT_KEYS) return { state }
      return {
        state: {
          ...state,
          recordingDraft: event.bindings,
          recordingDraftDirty: true,
          recordingRevision: state.recordingRevision + 1,
          recordingSaveFailed: false,
        },
      }
    case 'restore-recording':
      if (!state.recordingAction) return { state }
      return {
        state: {
          ...state,
          recordingDraft: state.initialBindings,
          recordingSpeedDraft: state.initialSpeed === null ? null : String(state.initialSpeed),
          recordingDraftDirty: true,
          recordingRestoresEnabled: false,
          recordingRevision: state.recordingRevision + 1,
          recordingSaveFailed: false,
        },
      }
    case 'save-recording': {
      const { recordingAction: id, recordingDraft, settings } = state
      if (!id) return { state }
      const field = recordingSpeedField(state)
      if (field && !field.valid) return { state }
      if (recordingErrors(state).some(Boolean)) return { state }
      const bindings = recordingDraft.filter(key => key !== null)
      let next: VideoSpeedSettings
      if (isPreferredSpeedId(id)) {
        const existing = settings.preferredSpeeds.find(entry => entry.id === id)
        if (!field || (!existing && !state.recordingNew)) return { state }
        const entry = { id, speed: Number(field.value), bindings, enabled: existing?.enabled ?? true }
        next = {
          ...settings,
          preferredSpeeds: existing
            ? settings.preferredSpeeds.map(item => item.id === id ? entry : item)
            : [...settings.preferredSpeeds, entry],
        }
      } else {
        next = {
          ...settings,
          targetSpeed: field ? Number(field.value) : settings.targetSpeed,
          bindings: { ...settings.bindings, [id]: bindings },
          shortcutEnabled: state.recordingRestoresEnabled
            ? { ...settings.shortcutEnabled, [id]: DEFAULT_SETTINGS.shortcutEnabled[id] }
            : settings.shortcutEnabled,
        }
      }
      const transition = save({ ...state, recordingSaveFailed: false }, normalizeSettings(next))
      return {
        ...transition,
        effect: {
          type: 'save',
          settings: transition.state.settings,
          recording: {
            action: id,
            revision: state.recordingRevision,
          },
        },
      }
    }
    case 'reset-shortcut': {
      const defaultBindings = DEFAULT_SETTINGS.bindings[event.action]
      const conflict = findBoundShortcut(state.settings, defaultBindings[0], event.action)?.id
      if (conflict) {
        return {
          state: {
            ...clearRecordingState(state),
            recordingAction: event.action,
            recordingSpeedDraft: event.action === 'toggleTargetSpeed' ? String(DEFAULT_SETTINGS.targetSpeed) : null,
            recordingDraft: defaultBindings,
            initialBindings: state.settings.bindings[event.action],
            initialSpeed: state.settings.targetSpeed,
            recordingDraftDirty: true,
            recordingRestoresEnabled: true,
            recordingRevision: state.recordingRevision + 1,
            recordingSaveFailed: false,
          },
        }
      }
      return save(state, {
        ...state.settings,
        targetSpeed: event.action === 'toggleTargetSpeed' ? DEFAULT_SETTINGS.targetSpeed : state.settings.targetSpeed,
        bindings: {
          ...state.settings.bindings,
          [event.action]: defaultBindings,
        },
        shortcutEnabled: {
          ...state.settings.shortcutEnabled,
          [event.action]: DEFAULT_SETTINGS.shortcutEnabled[event.action],
        },
      })
    }
    case 'toggle-shortcut':
      if (isPreferredSpeedId(event.id)) {
        return save(state, {
          ...state.settings,
          preferredSpeeds: state.settings.preferredSpeeds.map(entry =>
            entry.id === event.id ? { ...entry, enabled: event.enabled } : entry),
        })
      }
      return save(state, {
        ...state.settings,
        shortcutEnabled: { ...state.settings.shortcutEnabled, [event.id]: event.enabled },
      })
    case 'remove-preferred-speed':
      return save(state, normalizeSettings({
        ...state.settings,
        preferredSpeeds: state.settings.preferredSpeeds.filter(entry => entry.id !== event.id),
      }))
    case 'patch-site-rule':
      return save(state, normalizeSettings({
        ...state.settings,
        siteRules: state.settings.siteRules.map(entry =>
          entry.host === event.host
            ? applySiteRuleEdit(entry, event.changes)
            : entry
        ),
      }))
    case 'patch-site-rules': {
      if (event.hosts.length === 0) return { state }
      const hosts = new Set(event.hosts)
      return save(state, normalizeSettings({
        ...state.settings,
        siteRules: state.settings.siteRules.map(entry =>
          hosts.has(entry.host) ? applySiteRuleEdit(entry, event.changes) : entry
        ),
      }))
    }
    case 'remove-site-rules':
      if (event.hosts.length === 0) return { state }
      {
        const hosts = new Set(event.hosts)
        return save(state, {
          ...state.settings,
          siteRules: state.settings.siteRules.filter(entry => !hosts.has(entry.host)),
        })
      }
    case 'save-succeeded': {
      const nextState = matchesRecordingSaveAttempt(state, event.recording)
        ? clearRecordingState(state)
        : state
      return {
        state: {
          ...nextState,
          statusKey: 'autoSave',
        },
      }
    }
    case 'save-failed': {
      const recordingSaveFailed = matchesRecordingSaveAttempt(state, event.recording)
      return {
        state: {
          ...state,
          recordingSaveFailed: recordingSaveFailed || state.recordingSaveFailed,
          statusKey: 'saveFailed',
        },
      }
    }
    case 'replace-settings-succeeded':
      return {
        state: {
          ...clearRecordingState(withSettings(state, event.settings)),
          statusKey: 'autoSave',
        },
      }
    case 'reset-section': {
      switch (event.section) {
        case 'quickControls':
          return save(state, {
            ...state.settings,
            minimumSpeed: DEFAULT_SETTINGS.minimumSpeed,
            maximumSpeed: DEFAULT_SETTINGS.maximumSpeed,
            speedStep: DEFAULT_SETTINGS.speedStep,
            holdSpeed: DEFAULT_SETTINGS.holdSpeed,
            holdDelayMs: DEFAULT_SETTINGS.holdDelayMs,
          })
        case 'shortcuts':
          return save(
            clearRecordingState(state),
            normalizeSettings({
              ...state.settings,
              bindings: structuredClone(DEFAULT_SETTINGS.bindings),
              shortcutEnabled: structuredClone(DEFAULT_SETTINGS.shortcutEnabled),
              targetSpeed: DEFAULT_SETTINGS.targetSpeed,
              preferredSpeeds: [],
            })
          )
        case 'appearance':
          return save(state, {
            ...state.settings,
            locale: DEFAULT_SETTINGS.locale,
            theme: DEFAULT_SETTINGS.theme,
          })
      }
    }
  }
}
