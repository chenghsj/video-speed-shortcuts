const visibleArea = (video: HTMLVideoElement): number => {
  const rect = video.getBoundingClientRect()
  const viewportWidth = video.ownerDocument.defaultView?.innerWidth ?? rect.right
  const viewportHeight = video.ownerDocument.defaultView?.innerHeight ?? rect.bottom
  const width = Math.max(0, Math.min(rect.right, viewportWidth) - Math.max(rect.left, 0))
  const height = Math.max(0, Math.min(rect.bottom, viewportHeight) - Math.max(rect.top, 0))
  return width * height
}

const isPlaying = (video: HTMLVideoElement): boolean => !video.paused && !video.ended

// Muted loops without controls are page decoration, such as hero backgrounds.
const isDecorative = (video: HTMLVideoElement): boolean => video.muted && video.loop && !video.controls

const wasPlayed = (video: HTMLVideoElement): boolean => (video.played?.length ?? 0) > 0

const isInPictureInPicture = (video: HTMLVideoElement): boolean => {
  // The document only sees the outermost host of a video inside a shadow tree.
  const root = video.getRootNode() as Document | ShadowRoot
  return root.pictureInPictureElement === video
}

const isInFullscreen = (video: HTMLVideoElement): boolean => {
  const fullscreen = video.ownerDocument.fullscreenElement
  if (!fullscreen) return false
  let node: Node | null = video
  while (node && node !== fullscreen) node = node instanceof ShadowRoot ? node.host : node.parentNode
  return node === fullscreen
}

// A video the page never shows or plays must not take keys such as Space from the page.
const isControllable = (video: HTMLVideoElement): boolean => {
  if (isInPictureInPicture(video)) return true
  if (!isDecorative(video) && (isPlaying(video) || wasPlayed(video))) return true
  return video.checkVisibility?.({ visibilityProperty: true }) ?? true
}

const playbackTier = (video: HTMLVideoElement, area: number): number => {
  const decorative = isDecorative(video)
  if (isPlaying(video)) return decorative ? 1 : video.muted ? 2 : 3
  // The paused video someone was watching must stay reachable beside a playing background.
  return !decorative && wasPlayed(video) && area > 0 ? 2 : 0
}

const scoreVideo = (video: HTMLVideoElement): number => {
  if (isInPictureInPicture(video)) return Number.MAX_SAFE_INTEGER

  const area = visibleArea(video)
  const fullscreen = isInFullscreen(video) ? 100_000_000_000 : 0
  const hasFrame = video.readyState >= HTMLMediaElement.HAVE_CURRENT_DATA ? 1_000_000_000 : 0
  return fullscreen + playbackTier(video, area) * 10_000_000_000 + hasFrame + area
}

type ShadowRootCache = {
  roots: ShadowRoot[]
  refreshedAt: number
}

const SHADOW_ROOT_REFRESH_INTERVAL_MS = 500
const shadowRootsByDocument = new WeakMap<Document, ShadowRootCache>()

const discoverShadowRoots = (root: Document | ShadowRoot): ShadowRoot[] => {
  const shadowRoots: ShadowRoot[] = []

  for (const element of root.querySelectorAll<HTMLElement>('*')) {
    if (!element.shadowRoot) continue
    shadowRoots.push(element.shadowRoot, ...discoverShadowRoots(element.shadowRoot))
  }

  return shadowRoots
}

const refreshShadowRootCache = (targetDocument: Document): ShadowRootCache => {
  const cache: ShadowRootCache = {
    roots: discoverShadowRoots(targetDocument),
    refreshedAt: Date.now(),
  }

  shadowRootsByDocument.set(targetDocument, cache)
  return cache
}

export const findVideoRoots = (targetDocument: Document, refreshShadowRoots = true): (Document | ShadowRoot)[] => {
  let cache = shadowRootsByDocument.get(targetDocument)
  if (
    refreshShadowRoots ||
    !cache ||
    Date.now() - cache.refreshedAt >= SHADOW_ROOT_REFRESH_INTERVAL_MS ||
    cache.roots.some(root => !root.host.isConnected)
  ) {
    cache = refreshShadowRootCache(targetDocument)
  }

  return [targetDocument, ...cache.roots]
}

export const findActiveVideoInRoots = (roots: (Document | ShadowRoot)[], minimumReadyState = 0): HTMLVideoElement | null =>
  roots.flatMap(root => Array.from(root.querySelectorAll('video')))
    .filter(video => video.readyState >= minimumReadyState && isControllable(video))
    .reduce<HTMLVideoElement | null>(
      (best, video) => (!best || scoreVideo(video) > scoreVideo(best) ? video : best),
      null
    )

export const findActiveVideo = (
  targetDocument: Document = document,
  refreshShadowRoots = true
): HTMLVideoElement | null =>
  findActiveVideoInRoots(findVideoRoots(targetDocument, refreshShadowRoots))
