import type { VideoSpeedSettings } from './types'

export const resolveNextSpeed = (
  currentSpeed: number,
  direction: -1 | 1,
  settings: Pick<VideoSpeedSettings, 'minimumSpeed' | 'maximumSpeed' | 'speedStep'>
): number => {
  const safeCurrent = Number.isFinite(currentSpeed) && currentSpeed > 0 ? currentSpeed : 1
  // Preferred speeds and page controls can go past the range. Never step the opposite way.
  if (direction === 1 && safeCurrent >= settings.maximumSpeed) return safeCurrent
  if (direction === -1 && safeCurrent <= settings.minimumSpeed) return safeCurrent
  const stepped = safeCurrent + direction * settings.speedStep
  const next =
    direction === -1 && safeCurrent > 1 && stepped < 1
      ? 1
      : direction === 1 && safeCurrent < 1 && stepped > 1
        ? 1
        : stepped

  const limited = direction === 1
    ? Math.min(settings.maximumSpeed, next)
    : Math.max(settings.minimumSpeed, next)
  return Number(limited.toFixed(2))
}
