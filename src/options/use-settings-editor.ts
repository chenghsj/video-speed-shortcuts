import { useCallback, useEffect, useRef, useState } from 'react'
import { useSettings } from '../shared/use-settings'
import { saveSettings } from '../shared/settings'
import { getShortcut } from '../shared/shortcuts'
import type { KeyBinding, PreferredSpeedId, ShortcutAction, ShortcutId, VideoSpeedSettings } from '../shared/types'
import {
  appendSiteRules,
  applyEditorEdit,
  createEditorState,
  reduceEditor,
  recordingSpeedField,
  recordingErrors,
  type EditorEvent,
  type EditorEffect,
  type EditorSection,
  type EditorState,
  type NumberFieldId,
  type NewSiteRule,
  type SiteRuleEdit,
} from './editor'

export const useSettingsEditor = () => {
  const { settings: storedSettings, isLoading, syncPending, updateSettings } = useSettings()
  const [editor, setEditor] = useState<EditorState>(() => createEditorState())
  const editorRef = useRef(editor)
  const dispatchRef = useRef<((event: EditorEvent) => void) | null>(null)

  const persist = useCallback(
    async (effect: EditorEffect, state: EditorState, event: EditorEvent): Promise<boolean> => {
      try {
        await updateSettings(latest => applyEditorEdit(state, event, latest))
        dispatchRef.current?.({
          type: 'save-succeeded',
          recording: effect.recording,
        })
        return true
      } catch {
        dispatchRef.current?.({ type: 'save-failed', recording: effect.recording })
        return false
      }
    },
    [updateSettings]
  )

  const dispatch = useCallback(
    async (event: EditorEvent): Promise<boolean> => {
      const previous = editorRef.current
      const transition = reduceEditor(previous, event)
      editorRef.current = transition.state
      setEditor(transition.state)
      return transition.effect ? persist(transition.effect, previous, event) : true
    },
    [persist]
  )

  dispatchRef.current = dispatch

  const replaceSettings = useCallback(
    async (settings: VideoSpeedSettings): Promise<void> => {
      try {
        await saveSettings(settings)
        dispatchRef.current?.({ type: 'replace-settings-succeeded', settings })
      } catch (error) {
        dispatchRef.current?.({ type: 'save-failed' })
        throw error
      }
    },
    []
  )

  useEffect(() => {
    dispatch({ type: 'settings-changed', settings: storedSettings })
  }, [dispatch, storedSettings])

  return {
    settings: editor.settings,
    isLoading,
    syncPending,
    recordingAction: editor.recordingAction,
    recordingNew: editor.recordingNew,
    recordingShortcut: editor.recordingAction ? getShortcut(editor.settings, editor.recordingAction) : undefined,
    speedField: recordingSpeedField(editor),
    recordingDraft: editor.recordingDraft,
    recordingSaveFailed: editor.recordingSaveFailed,
    recordingErrors: recordingErrors(editor),
    initialBindings: editor.initialBindings,
    statusKey: editor.statusKey,
    draftNumbers: editor.draftNumbers,
    startRecording: (action: ShortcutId) => dispatch({ type: 'start-recording', action }),
    addPreferredSpeed: () => dispatch({ type: 'add-preferred-speed', id: `preferred-speed:${crypto.randomUUID()}` }),
    removePreferredSpeed: (id: PreferredSpeedId) => dispatch({ type: 'remove-preferred-speed', id }),
    toggleShortcut: (id: ShortcutId, enabled: boolean) => dispatch({ type: 'toggle-shortcut', id, enabled }),
    setRecordingSpeed: (value: string) => dispatch({ type: 'set-recording-speed', value }),
    captureRecording: (bindings: (KeyBinding | null)[]) => dispatch({ type: 'capture-bindings', bindings }),
    cancelRecording: () => dispatch({ type: 'cancel-recording' }),
    restoreRecording: () => dispatch({ type: 'restore-recording' }),
    saveRecording: () => dispatch({ type: 'save-recording' }),
    resetShortcut: (action: ShortcutAction) => dispatch({ type: 'reset-shortcut', action }),
    setNumberDraft: (id: NumberFieldId, value: string) =>
      dispatch({ type: 'set-number-draft', id, value }),
    commitNumber: (id: NumberFieldId) => dispatch({ type: 'commit-number', id }),
    addSiteRules: async (hosts: string, rule: NewSiteRule): Promise<string[]> => {
      let added: string[] = []
      await updateSettings(latest => {
        const siteRules = appendSiteRules(latest.siteRules, hosts, rule)
        added = siteRules.slice(latest.siteRules.length).map(entry => entry.host)
        return { ...latest, siteRules }
      })
      await dispatch({ type: 'save-succeeded' })
      return added
    },
    patchSiteRule: (host: string, changes: SiteRuleEdit) =>
      dispatch({ type: 'patch-site-rule', host, changes }),
    patchSiteRules: (hosts: string[], changes: SiteRuleEdit) =>
      dispatch({ type: 'patch-site-rules', hosts, changes }),
    removeSiteRules: (hosts: string[]) => dispatch({ type: 'remove-site-rules', hosts }),
    resetSection: (section: EditorSection) => dispatch({ type: 'reset-section', section }),
    patchSettings: (changes: Partial<VideoSpeedSettings>) =>
      dispatch({ type: 'patch-settings', changes }),
    replaceSettings,
  }
}
