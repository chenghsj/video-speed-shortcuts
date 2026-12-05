import { Star } from 'lucide-react'
import { EXTERNAL_LINKS, getRatingUrl } from '../shared/external-links'
import type { TranslationKey } from '../shared/i18n'
import { GitHubIcon } from './github-icon'
import { buttonVariants } from './ui/button'
import { Tooltip, TooltipContent, TooltipProvider, TooltipTrigger } from './ui/tooltip'

type ExtensionLinksProps = {
  t: (key: TranslationKey) => string
  tooltipSide: 'top' | 'bottom'
}

export function ExtensionLinks({ t, tooltipSide }: ExtensionLinksProps) {
  const links = [
    { href: EXTERNAL_LINKS.githubRepository, icon: GitHubIcon, label: 'githubRepository', ariaLabel: 'githubRepositoryAriaLabel' },
    { href: getRatingUrl(), icon: Star, label: 'rateExtension', ariaLabel: 'rateExtensionAriaLabel' },
  ] as const

  return (
    <TooltipProvider>
      {links.map(({ href, icon: Icon, label, ariaLabel }) => (
        <Tooltip key={label}>
          <TooltipTrigger asChild>
            <a href={href} target="_blank" rel="noreferrer" aria-label={t(ariaLabel)}
              className={buttonVariants({ variant: 'outline', size: 'icon' })}>
              <Icon aria-hidden="true" className="size-4" />
            </a>
          </TooltipTrigger>
          <TooltipContent side={tooltipSide} sideOffset={4} collisionPadding={8}>{t(label)}</TooltipContent>
        </Tooltip>
      ))}
    </TooltipProvider>
  )
}
