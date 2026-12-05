import type { SettingsStorageAdapter } from './settings'
import type { VideoSpeedSettings } from './types'

export const LEGACY_STORAGE_KEY = 'videoSpeedSettings'
export const STORAGE_KEY = 'videoSpeedSettingsV10'
const ENABLED_KEY = `${STORAGE_KEY}.enabled`
const DEFAULTS_KEY = `${STORAGE_KEY}.defaults`
const UPGRADE_KEY = 'vssUpgrade'
const RECOVERY_KEY = `${STORAGE_KEY}.lastComplete`
const QUOTA_BACKUP_KEY = `${STORAGE_KEY}.quotaBackup`
const OLD_PART_PREFIX = `${STORAGE_KEY}.part.`
const SNAPSHOT_PREFIX = `${STORAGE_KEY}.snapshot.`
const ITEM_BYTES = 8192
const TOTAL_BYTES = 102400
const PART_BYTES = 5760
const INCOMPLETE = Symbol('incomplete sync snapshot')
// Earlier builds used an unversioned head. It comes after migration ('') and before every timestamp.
const UNVERSIONED_HEAD = '0'

type Items = Record<string, unknown>
type Snapshot = { revision: string; keys: string[] }
type SnapshotIndex = { snapshot: string; count: number }
type ToggleBase = SnapshotIndex | { legacy: true }
type RecoveryCopy = { revision: string; payload: unknown }
type QuotaBackup = { base: string; parts: Items }
let loadedBase: ToggleBase | undefined

const snapshotKey = (revision: string, count: number, index: number) =>
  `${SNAPSHOT_PREFIX}${revision}.${count}.${index}`

// Each part identifies the entire revision, including its size. Concurrent writers
// have different keys. Every device picks the same winner and can retire older keys.
function listSnapshots(items: Items): Snapshot[] {
  const revisions = new Map<string, Snapshot>()
  const add = (revision: unknown, count: unknown) => {
    if (typeof revision !== 'string' || !/^\d{16}-[a-f0-9-]{36}$/.test(revision) ||
        typeof count !== 'number' || !Number.isInteger(count) || count < 1 || count > 512 || revisions.has(revision)) return
    revisions.set(revision, { revision, keys: Array.from({ length: count }, (_, i) => snapshotKey(revision, count, i)) })
  }
  // Keep the index even for one part. If sync removes an old payload before
  // delivering its replacement, readers still know a snapshot is outstanding.
  for (const key of [STORAGE_KEY, ENABLED_KEY, UPGRADE_KEY]) {
    const index = items[key]
    if (index && typeof index === 'object' && 'snapshot' in index && 'count' in index) add(index.snapshot, index.count)
  }
  for (const [key, value] of Object.entries(items)) {
    if (value == null || !key.startsWith(SNAPSHOT_PREFIX)) continue
    const [revision, countText, indexText] = key.slice(SNAPSHOT_PREFIX.length).split('.')
    const count = Number(countText)
    const index = Number(indexText)
    if (Number.isInteger(index) && index >= 0 && index < count) add(revision, count)
  }
  return [...revisions.values()].sort((a, b) => a.revision > b.revision ? -1 : 1)
}

const complete = (snapshot: Snapshot, items: Items) => snapshot.keys.every(key => items[key] != null)
const isPayloadKey = (key: string) => key.startsWith(SNAPSHOT_PREFIX) || key.startsWith(OLD_PART_PREFIX)
let pendingWrite = Promise.resolve()
function withStorageLock<T>(task: () => Promise<T>): Promise<T> {
  if (navigator.locks) return navigator.locks.request(STORAGE_KEY, task)
  const result = pendingWrite.then(task)
  pendingWrite = result.then(() => {}, () => {})
  return result
}

async function inflate(parts: string[]): Promise<unknown> {
  const bytes = parts.map(part => Uint8Array.from(atob(part), char => char.charCodeAt(0)))
  const stream = new Blob(bytes).stream().pipeThrough(new DecompressionStream('gzip'))
  return JSON.parse(await new Response(stream).text())
}

function snapshotPayload(snapshot: Snapshot, items: Items): unknown {
  const values = snapshot.keys.map(key => items[key])
  if (values.every((value): value is string => typeof value === 'string')) return values
  if (values.length === 1 && typeof values[0] === 'object') return values[0]
  throw new Error('Invalid synchronized settings')
}

function selectPayload(items: Items, recover = false, cached?: RecoveryCopy): unknown {
  for (const snapshot of listSnapshots(items)) {
    if (recover && cached && cached.revision >= snapshot.revision) return cached.payload
    if (!complete(snapshot, items)) {
      if (recover) continue
      return INCOMPLETE
    }
    return snapshotPayload(snapshot, items)
  }
  if (recover && cached && cached.revision > UNVERSIONED_HEAD) return cached.payload

  // Accept snapshots from earlier builds, including their separate multipart index.
  const head = items[STORAGE_KEY]
  if (head && typeof head === 'object') {
    if ('gzip' in head && typeof head.gzip === 'string') return [head.gzip]
    if (!('snapshot' in head) && !('revision' in head && 'parts' in head)) return head
    if ('revision' in head && 'parts' in head && typeof head.revision === 'string' && typeof head.parts === 'number' &&
        Number.isInteger(head.parts) && head.parts > 0 && head.parts <= 512) {
      const parts = Array.from({ length: head.parts }, (_, i) => items[`${OLD_PART_PREFIX}${head.revision}.${i}`])
      if (parts.every((part): part is string => typeof part === 'string')) return parts
    }
    if (!recover) return INCOMPLETE
  }
  if (!recover && Object.keys(items).some(key => key.startsWith(OLD_PART_PREFIX) && items[key] != null)) return INCOMPLETE
  if (recover) return cached?.payload ?? items[UPGRADE_KEY]
  const legacy = items[UPGRADE_KEY] ?? items[LEGACY_STORAGE_KEY]
  const toggle = items[ENABLED_KEY]
  if (legacy == null && toggle && typeof toggle === 'object') {
    if ('legacy' in toggle || ('defaults' in toggle && items[DEFAULTS_KEY] !== true)) return INCOMPLETE
  }
  return legacy
}

const enabledValue = (value: unknown) =>
  value && typeof value === 'object' && 'enabled' in value ? value.enabled : value

function withEnabled(settings: unknown, toggle: unknown): unknown {
  const enabled = enabledValue(toggle)
  if (settings === INCOMPLETE || typeof enabled !== 'boolean') return settings
  return { ...(typeof settings === 'object' ? settings : {}), enabled }
}

async function decode(items: Items, recover = false, cached?: RecoveryCopy): Promise<unknown> {
  const payload = selectPayload(items, recover, cached)
  return withEnabled(Array.isArray(payload) ? await inflate(payload) : payload, items[ENABLED_KEY])
}

function rememberBase(items: Items) {
  const latest = listSnapshots(items)[0]
  if (latest) loadedBase = { snapshot: latest.revision, count: latest.keys.length }
  else if (items[UPGRADE_KEY] != null || items[LEGACY_STORAGE_KEY] != null || items[STORAGE_KEY] != null) loadedBase = { legacy: true }
  else loadedBase = undefined
}

function toggleBaseIsLoaded(toggle: unknown): boolean {
  if (typeof toggle === 'boolean') return true
  if (!toggle || typeof toggle !== 'object' || !loadedBase) return false
  if ('legacy' in toggle) return true
  return 'snapshot' in toggle && typeof toggle.snapshot === 'string' &&
    'snapshot' in loadedBase && loadedBase.snapshot >= toggle.snapshot
}

// Start the browser-owned write in the click handler, even if the popup closes immediately.
export const setShortcutsEnabled = (enabled: boolean): Promise<void> =>
  chrome.storage.sync.set({
    ...(!loadedBase && { [DEFAULTS_KEY]: true }),
    [ENABLED_KEY]: { ...(loadedBase ?? { defaults: true }), enabled },
  })

async function lastCompleteCopy(): Promise<RecoveryCopy | undefined> {
  return (await chrome.storage.local.get(RECOVERY_KEY))[RECOVERY_KEY] as RecoveryCopy | undefined
}

// Writers and background maintenance share the lock. A late older sync item
// must never replace the last complete revision already seen by this device.
async function rememberCompleteCopy(revision: string, payload: unknown) {
  const cached = await lastCompleteCopy()
  if (!cached || revision > cached.revision ||
      (revision === UNVERSIONED_HEAD && revision === cached.revision && JSON.stringify(payload) !== JSON.stringify(cached.payload))) {
    await chrome.storage.local.set({ [RECOVERY_KEY]: { revision, payload } })
  }
}

async function encode(settings: VideoSpeedSettings, revision: string, compress: boolean): Promise<Items> {
  const blob = new Blob([JSON.stringify(settings)])
  const key = snapshotKey(revision, 1, 0)
  if (!compress && blob.size + key.length <= ITEM_BYTES) return { [key]: settings }

  const stream = blob.stream().pipeThrough(new CompressionStream('gzip'))
  const bytes = new Uint8Array(await new Response(stream).arrayBuffer())
  const count = Math.ceil(bytes.length / PART_BYTES)
  const items: Items = {}
  for (let i = 0; i < count; i++) {
    const part = bytes.subarray(i * PART_BYTES, (i + 1) * PART_BYTES)
    items[snapshotKey(revision, count, i)] = btoa(String.fromCharCode(...part))
  }
  return items
}

const syncBytes = (items: Items) => new Blob(
  Object.entries(items).flatMap(([key, value]) => [key, JSON.stringify(value)])
).size

function quotaBase(items: Items) {
  const latest = listSnapshots(items)[0]
  if (latest) return latest.revision
  const head = items[STORAGE_KEY]
  if (head && typeof head === 'object' && 'parts' in head && 'revision' in head) return `legacy:${head.revision}`
}

// An interrupted quota retry leaves the old index in sync. Restore its immutable
// parts before the next edit, unless a newer snapshot has already taken over.
async function restoreQuotaBackup(backup: QuotaBackup) {
  const current = await chrome.storage.sync.get(null)
  if (quotaBase(current) === backup.base) {
    const missing = Object.entries(backup.parts).filter(([key]) => current[key] == null)
    if (missing.length) await chrome.storage.sync.set(Object.fromEntries(missing))
  }
  await chrome.storage.local.remove(QUOTA_BACKUP_KEY)
}

async function readForWrite(checkBackup = false): Promise<Items> {
  const items = await chrome.storage.sync.get(null)
  if (!checkBackup && selectPayload(items) !== INCOMPLETE) return items
  const backup = (await chrome.storage.local.get(QUOTA_BACKUP_KEY))[QUOTA_BACKUP_KEY] as QuotaBackup | undefined
  if (!backup) return items
  await restoreQuotaBackup(backup)
  return chrome.storage.sync.get(null)
}

async function publishSnapshot(stored: Items, retired: string[], updates: Items, recovering: boolean) {
  const cleared = Object.fromEntries(retired.map(key => [key, null]))
  const keys = retired.filter(isPayloadKey)
  try {
    await chrome.storage.sync.set({ ...cleared, ...updates })
    return true
  } catch (error) {
    // An old key still costs bytes when its value is null. Only evict parts
    // when removing the key names makes an otherwise valid replacement fit.
    if (!/quota/i.test(String(error)) || /per.?item|write.?operations/i.test(String(error)) || !keys.length) throw error
    const transient = { ...stored, ...cleared, ...updates }
    for (const key of keys) delete transient[key]
    if (syncBytes(transient) > TOTAL_BYTES) throw error
  }

  const previous = listSnapshots(stored)[0]
  const base = quotaBase(stored)
  const current = await chrome.storage.sync.get(null)
  if (recovering && selectPayload(current) !== INCOMPLETE) return false
  if (!base || quotaBase(current) !== base) throw new Error('Synchronized settings changed during save')
  const head = current[STORAGE_KEY]
  if (previous && !(head && typeof head === 'object' && 'snapshot' in head && head.snapshot === base)) {
    await chrome.storage.sync.set({ [STORAGE_KEY]: { snapshot: base, count: previous.keys.length } })
  }
  const backup: QuotaBackup = {
    base,
    parts: Object.fromEntries(keys.filter(key => current[key] != null).map(key => [key, current[key]])),
  }
  await chrome.storage.local.set({ [QUOTA_BACKUP_KEY]: backup })
  try {
    if (recovering && selectPayload(await chrome.storage.sync.get(null)) !== INCOMPLETE) {
      await chrome.storage.local.remove(QUOTA_BACKUP_KEY)
      return false
    }
    await chrome.storage.sync.remove(keys)
    const remaining = await chrome.storage.sync.get(null)
    if (quotaBase(remaining) !== base) throw new Error('Synchronized settings changed during save')
    if (recovering && selectPayload(remaining) !== INCOMPLETE) {
      await chrome.storage.local.remove(QUOTA_BACKUP_KEY)
      return false
    }
    for (const key of keys) delete cleared[key]
    await chrome.storage.sync.set({ ...cleared, ...updates })
  } catch (error) {
    await restoreQuotaBackup(backup)
    throw error
  }
  await chrome.storage.local.remove(QUOTA_BACKUP_KEY).catch(() => {})
  return true
}

async function replaceSnapshot(settings: VideoSpeedSettings, stored: Items, options: { writeEnabled: boolean; recover?: boolean }): Promise<void> {
  const previous = listSnapshots(stored)[0]
  const previousClock = previous ? Number(previous.revision.slice(0, 16)) : 0
  const clock = String(Math.max(Date.now(), previousClock + 1)).padStart(16, '0')
  const revision = `${clock}-${crypto.randomUUID()}`
  const retired = Object.keys(stored).filter(key => isPayloadKey(key) || key === DEFAULTS_KEY)
  const publish = async (parts: Items) => {
    if (options.recover) {
      // Sync can finish while the local copy is being loaded or compressed.
      const current = await chrome.storage.sync.get(null)
      if (selectPayload(current) !== INCOMPLETE || listSnapshots(current)[0]?.revision !== previous?.revision) return false
    }
    const index = { snapshot: revision, count: Object.keys(parts).length }
    // Replace the frozen legacy data in place. Even if this key arrives first,
    // it identifies the snapshot to wait for and never exposes a later legacy edit.
    const migrated = stored[UPGRADE_KEY] != null || stored[LEGACY_STORAGE_KEY] != null
    return publishSnapshot(stored, retired, {
      ...parts, [STORAGE_KEY]: index, ...(migrated && { [UPGRADE_KEY]: index }),
      ...(options.writeEnabled && { [ENABLED_KEY]: { ...index, enabled: settings.enabled } }),
    }, options.recover === true)
  }
  let next = await encode(settings, revision, false)
  try {
    if (!await publish(next)) return
  } catch (error) {
    // Chromium's serialized size can exceed JSON.stringify's estimate (for example a '<' key).
    if (typeof Object.values(next)[0] !== 'object' || !/quota.*bytes.*per.*item/i.test(String(error))) throw error
    next = await encode(settings, revision, true)
    if (!await publish(next)) return
  }
  const written = { revision, keys: Object.keys(next) }
  loadedBase = { snapshot: revision, count: written.keys.length }
  await rememberCompleteCopy(revision, snapshotPayload(written, next)).catch(() => {})
  if (retired.length) await chrome.storage.sync.remove(retired).catch(() => {})
}

// Run in the background on startup and on incoming payloads, including late legacy sync.
export async function maintainSettingsStorage(observedLegacy?: unknown): Promise<void> {
  await withStorageLock(async () => {
    const items = await readForWrite(true)
    const latest = listSnapshots(items)[0]
    if (latest) {
      if (!complete(latest, items)) return
      await rememberCompleteCopy(latest.revision, snapshotPayload(latest, items)).catch(() => {})
      const head = items[STORAGE_KEY]
      if (!head || typeof head !== 'object' || !('snapshot' in head) || head.snapshot !== latest.revision) {
        await chrome.storage.sync.set({ [STORAGE_KEY]: { snapshot: latest.revision, count: latest.keys.length } })
      }
      const keep = new Set(latest.keys)
      const obsolete = Object.keys(items).filter(key => isPayloadKey(key) && !keep.has(key))
      if (obsolete.length) await chrome.storage.sync.remove(obsolete)
    } else if (items[STORAGE_KEY] != null) {
      const payload = selectPayload(items)
      if (payload !== INCOMPLETE) await rememberCompleteCopy(UNVERSIONED_HEAD, payload)
    } else {
      const frozen = items[UPGRADE_KEY] ?? observedLegacy ?? items[LEGACY_STORAGE_KEY]
      if (frozen != null) {
        if (items[UPGRADE_KEY] == null) await chrome.storage.sync.set({ [UPGRADE_KEY]: frozen })
        await rememberCompleteCopy('', frozen).catch(() => {})
      }
    }
  })
}

export const isSettingsPayloadChange = (changes: Record<string, chrome.storage.StorageChange>): boolean =>
  Object.entries(changes).some(([key, change]) => change.newValue != null &&
    (isPayloadKey(key) || key === STORAGE_KEY || key === LEGACY_STORAGE_KEY || key === UPGRADE_KEY))

// An explicit recovery can supersede an abandoned partial revision. Recheck under
// the writer lock so a snapshot that finished syncing in the meantime wins intact.
export async function recoverIncompleteSettings(normalize: (value: unknown) => VideoSpeedSettings): Promise<void> {
  await withStorageLock(async () => {
    const items = await readForWrite()
    if (selectPayload(items) !== INCOMPLETE) return
    const recovered = await decode(items, true, await lastCompleteCopy())
    await replaceSnapshot(normalize(recovered), items, { writeEnabled: false, recover: true })
  })
}

export function writeStoredSettings(
  update: VideoSpeedSettings | ((stored: unknown) => VideoSpeedSettings | null),
  writeEnabled = true
): Promise<void> {
  return withStorageLock(async () => {
    const items = await readForWrite()
    const stored = typeof update === 'function' ? await decode(items) : selectPayload(items)
    if (stored === INCOMPLETE) throw new Error('Waiting for synchronized settings')
    const settings = typeof update === 'function' ? update(stored) : update
    if (settings) await replaceSnapshot(settings, items, { writeEnabled })
  })
}

export const chromeSettingsStorage: SettingsStorageAdapter = {
  read: async () => {
    const readComplete = async () => {
      const baseAtStart = loadedBase
      const items = await chrome.storage.sync.get(null)
      const value = await decode(items)
      // A newer subscription notification may have loaded while this read was decoding.
      if (value !== INCOMPLETE && loadedBase === baseAtStart) rememberBase(items)
      return value
    }
    const value = await readComplete()
    if (value !== INCOMPLETE) return value
    return new Promise((resolve, reject) => {
      const retry = () => {
        void readComplete().then(result => {
          if (result === INCOMPLETE) return
          chrome.storage.onChanged.removeListener(retry)
          resolve(result)
        }).catch(error => {
          chrome.storage.onChanged.removeListener(retry)
          reject(error)
        })
      }
      chrome.storage.onChanged.addListener(retry)
      retry()
    })
  },

  write: writeStoredSettings,

  subscribe: (listener, applyEnabled, onSyncPending) => {
    let active = true
    let requested = 0
    let delivered = 0
    let lastToggle: { request: number; enabled: boolean } | undefined
    const handleChange = (changes: Record<string, chrome.storage.StorageChange>, area: string) => {
      if (area !== 'sync') return
      const changed = Object.keys(changes)
      if (!changed.some(key => isPayloadKey(key) || key === STORAGE_KEY || key === ENABLED_KEY || key === DEFAULTS_KEY || key === UPGRADE_KEY || key === LEGACY_STORAGE_KEY)) return
      const request = ++requested
      if (ENABLED_KEY in changes) {
        const toggle = changes[ENABLED_KEY].newValue
        const enabled = enabledValue(toggle)
        lastToggle = typeof enabled === 'boolean' ? { request, enabled } : undefined
        if (changed.length === 1 && toggleBaseIsLoaded(toggle) && typeof enabled === 'boolean' && applyEnabled?.(enabled)) return
      }
      void chrome.storage.sync.get(null).then(async items => {
        const latest = listSnapshots(items)[0]
        if (latest && !(ENABLED_KEY in changes) && !(STORAGE_KEY in changes) && !(UPGRADE_KEY in changes) && !latest.keys.some(key => key in changes) &&
            !changed.some(key => key.startsWith(SNAPSHOT_PREFIX) && changes[key].oldValue != null &&
              key.slice(SNAPSHOT_PREFIX.length).split('.')[0] > latest.revision)) return
        if (!latest && changed.every(key => key === LEGACY_STORAGE_KEY) &&
            (items[UPGRADE_KEY] != null || items[STORAGE_KEY] != null)) return
        // Ignore cleanup of a superseded legacy revision.
        if (!latest && changed.every(key => key.startsWith(OLD_PART_PREFIX)) &&
            !changed.some(key => typeof changes[key].newValue === 'string')) return
        const value = await decode(items)
        if (active && request > delivered) {
          delivered = request
          onSyncPending?.(value === INCOMPLETE)
          if (value === INCOMPLETE) return
          rememberBase(items)
          // A full settings read can finish decompressing after a newer toggle.
          listener(lastToggle && lastToggle.request > request ? withEnabled(value, lastToggle.enabled) : value)
        }
      }).catch(() => { /* A later change retries the read. */ })
    }
    chrome.storage.onChanged.addListener(handleChange)
    return () => {
      active = false
      chrome.storage.onChanged.removeListener(handleChange)
    }
  },
}
