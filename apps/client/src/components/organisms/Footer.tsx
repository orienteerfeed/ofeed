import { TFunction } from 'i18next';
import { Code2, Coffee, Heart, MessageCircle } from 'lucide-react';
import { Link } from '@tanstack/react-router';
import React from 'react';
import { externalLinks } from '../../lib/paths/externalLinks';
import { PATHNAMES } from '../../lib/paths/pathnames';
import { BrandLogo, ExternalLink, Tooltip } from '../atoms';
import { ReportTrigger } from '../molecules/ReportTrigger';

interface FooterProps {
  t: TFunction;
}

export const Footer: React.FC<FooterProps> = ({ t }) => {
  const currentYear = new Date().getFullYear();

  const socialLinks = [
    {
      href: externalLinks.buyMeCoffee,
      icon: Coffee,
      label: t('Organisms.Footer.Donate'),
    },
    {
      href: externalLinks.discord,
      icon: MessageCircle,
      label: 'Discord',
    },
    {
      href: externalLinks.github,
      icon: Code2,
      label: t('Organisms.Footer.Collaborate'),
    },
  ];

  return (
    <footer className="no-print border-t border-line bg-background">
      <div className="mx-auto max-w-[1440px] px-4 py-6 md:px-8 lg:px-12">
        <div className="flex flex-wrap items-center justify-between gap-4">
          <BrandLogo size="sm" className="hidden md:inline-flex" />
          {/* Left side - Copyright + License + Heart */}
          <div className="flex items-center gap-3 text-sm text-muted-foreground">
            <div className="hidden md:inline-flex gap-2">
              <span>©{currentYear} OFeed</span>
              <span className="text-muted-foreground/50">•</span>
              <ExternalLink
                href="https://www.gnu.org/licenses/gpl-3.0.html"
                variant="minimal"
                className="text-sm text-muted-foreground hover:text-foreground"
                showIcon={true}
              >
                GPL v3
              </ExternalLink>
              <span className="text-muted-foreground/50">•</span>
            </div>
            <div className="flex items-center gap-1">
              <span className="text-xs">{t('Organisms.Footer.MadeWith')}</span>
              <Heart aria-hidden className="size-3 fill-live text-live" />
              <span className="text-xs">
                {t('Organisms.Footer.ForOrienteering')}
              </span>
            </div>
          </div>

          {/* Roadmap and feedback */}
          <nav
            aria-label={t('Organisms.Footer.SupportNav')}
            className="flex items-center gap-4 text-sm text-ink-muted"
          >
            <Link
              {...PATHNAMES.roadmap()}
              className="rounded-sm underline-offset-4 hover:text-ink hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
            >
              {t('Organisms.Footer.Roadmap')}
            </Link>
            <ReportTrigger className="rounded-sm underline-offset-4 hover:text-ink hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring">
              {t('Organisms.Footer.ReportIssue')}
            </ReportTrigger>
          </nav>

          {/* Right side - Social links with tooltips */}
          <div className="flex items-center gap-1">
            {socialLinks.map(social => {
              const Icon = social.icon;
              return (
                <Tooltip
                  key={social.label}
                  content={social.label}
                  side="top"
                  align="center"
                  sideOffset={8}
                >
                  <div>
                    <ExternalLink
                      href={social.href}
                      variant="minimal"
                      className="inline-flex size-9 items-center justify-center rounded-md text-ink-muted transition-colors hover:bg-surface hover:text-ink"
                      showIcon={false}
                    >
                      <Icon className="w-4 h-4" />
                      <span className="sr-only">{social.label}</span>
                    </ExternalLink>
                  </div>
                </Tooltip>
              );
            })}
          </div>
        </div>
      </div>
    </footer>
  );
};
