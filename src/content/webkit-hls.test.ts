import { describe, expect, it } from 'vitest'
import { preferMediaSourceHls } from './webkit-hls'

const setup = ({ webkit = true, mediaSource = true } = {}) => {
  class Media {
    canPlayType(_type: string): CanPlayTypeResult { return 'maybe' }
  }
  class Video extends Media {}
  if (webkit) Object.assign(Video.prototype, { webkitSupportsPresentationMode: () => true })
  const target = { HTMLMediaElement: Media, HTMLVideoElement: Video, ...(mediaSource ? { MediaSource: class {} } : {}) }
  preferMediaSourceHls(target as unknown as Parameters<typeof preferMediaSourceHls>[0])
  return new Video()
}

describe('HLS playback in WebKit', () => {
  it.each(['application/vnd.apple.mpegurl', 'application/x-mpegURL', 'audio/mpegurl'])('hides native %s', type => {
    expect(setup().canPlayType(type)).toBe('')
  })

  it('leaves other formats alone', () => {
    expect(setup().canPlayType('video/mp4')).toBe('maybe')
  })

  it('keeps native HLS in other engines', () => {
    expect(setup({ webkit: false }).canPlayType('application/vnd.apple.mpegurl')).toBe('maybe')
  })

  it('keeps native HLS when there is no Media Source to fall back to', () => {
    expect(setup({ mediaSource: false }).canPlayType('application/vnd.apple.mpegurl')).toBe('maybe')
  })
})
