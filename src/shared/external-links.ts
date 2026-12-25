type Browser = 'chrome' | 'edge' | 'firefox'

export const EXTERNAL_LINKS = {
  githubRepository: 'https://github.com/chenghsj/video-speed-shortcuts',
  chromeWebStore:
    'https://chromewebstore.google.com/detail/video-speed-shortcuts/bpeaikhaccabhfijfgijmgbmjbbhipjg/reviews',
  edgeAddons:
    'https://microsoftedge.microsoft.com/addons/detail/video-speed-shortcuts/doffmlcohipbjamkfdeaamnlbfjcegob',
  firefoxAddons: 'https://addons.mozilla.org/firefox/addon/video-speed-shortcuts/reviews/',
} as const

// List only the stores that carry each product, so no browser is sent to a store it cannot install from.
const OTHER_PRODUCTS: { name: string; icon: string; stores: Partial<Record<Browser, string>> }[] = [
  {
    name: 'Stream Danmaku',
    icon: '/icons/stream-danmaku.svg',
    stores: {
      chrome: 'https://chromewebstore.google.com/detail/stream-danmaku/kdiacdhfefjobidmfgjfnemcihgkejhc',
      edge: 'https://microsoftedge.microsoft.com/addons/detail/stream-danmaku/bangbnionoomjnekkplkdgckenkpkikk',
    },
  },
  {
    name: 'Netflix Enhanced Controls',
    icon: '/icons/netflix-enhanced-controls.png',
    stores: {
      chrome: 'https://chromewebstore.google.com/detail/shortcut-override-for-net/jebnhiecgnchnioahfagmnebdknddbom',
      edge: 'https://microsoftedge.microsoft.com/addons/detail/shortcut-override-for-netflix/ddfnieehcebicbmnejlafjphppdjmdhi',
      firefox: 'https://addons.mozilla.org/firefox/addon/70ea1dc7212746bd96bd/',
    },
  },
]

const currentUserAgent = () => globalThis.navigator?.userAgent ?? ''

const detectBrowser = (userAgent: string): Browser => {
  if (/\bEdg\/\d/i.test(userAgent)) return 'edge'
  if (/\bFirefox\/\d/i.test(userAgent) && !/\bSeamonkey\/\d/i.test(userAgent)) return 'firefox'
  return 'chrome'
}

export const getRatingUrl = (userAgent = currentUserAgent()) => ({
  chrome: EXTERNAL_LINKS.chromeWebStore,
  edge: EXTERNAL_LINKS.edgeAddons,
  firefox: EXTERNAL_LINKS.firefoxAddons,
})[detectBrowser(userAgent)]

export const getOtherProducts = (userAgent = currentUserAgent()) => {
  const browser = detectBrowser(userAgent)
  return OTHER_PRODUCTS.flatMap(({ name, icon, stores }) => {
    const url = stores[browser]
    return url ? [{ name, icon, url }] : []
  })
}
