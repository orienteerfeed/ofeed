import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from '@/components/ui/card';
import { config } from '@/config';
import { TFunction } from 'i18next';
import { BookOpen, Code2, LifeBuoy, MessageCircle } from 'lucide-react';
import React from 'react';

const PILL_LINK_CLASS =
  'inline-flex items-center gap-2 rounded-full border border-line-strong px-3 py-1 text-xs font-medium text-ink transition-colors hover:bg-surface focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring';

interface TroubleShootingCardProps {
  t: TFunction;
  title?: string;
  description?: string;
  /** Overrides the default Discord URL from the config (if present)*/
  discordUrl?: string;
  /** Overrides the default GitHub issues URL from the config (if present) */
  githubIssuesUrl?: string;
  /** Overrides the default documentation URL (Getting Started) */
  docsUrl?: string;
}

export const TroubleShootingCard: React.FC<TroubleShootingCardProps> = ({
  t,
  title,
  description,
  discordUrl,
  githubIssuesUrl,
  docsUrl,
}) => {
  const resolvedDiscordUrl =
    discordUrl || config.DISCORD_INVITE_URL || undefined;
  const resolvedGithubIssuesUrl =
    githubIssuesUrl || `${config.GITHUB_REPO_URL}/issues` || undefined;
  const resolvedDocsUrl = docsUrl || `${config.DOCS_URL}/getting-started`;

  return (
    <Card className="w-full rounded-xl border-line bg-raised">
      <CardHeader className="pb-2">
        <div className="flex items-center gap-3">
          <div className="flex h-10 w-10 items-center justify-center rounded-md bg-surface">
            <LifeBuoy aria-hidden className="h-5 w-5 text-info" />
          </div>
          <div>
            <CardTitle className="text-lg text-ink">
              {title ||
                t('Pages.Event.TroublesShooting.Title', {
                  defaultValue: 'Potřebujete pomoc?',
                })}
            </CardTitle>
            <CardDescription className="text-sm mt-1 text-ink-muted">
              {description || t('Pages.Event.TroublesShooting.Description')}
            </CardDescription>
          </div>
        </div>
      </CardHeader>

      <CardContent className="space-y-3">
        <p className="text-sm text-ink-muted leading-relaxed">
          {t('Pages.Event.TroublesShooting.FeedbackDescription')}
        </p>

        {/* Badge / community and documentation buttons */}
        <div className="flex flex-wrap gap-2 pt-1">
          {resolvedDocsUrl && (
            <a
              href={resolvedDocsUrl}
              target="_blank"
              rel="noreferrer"
              className={PILL_LINK_CLASS}
            >
              <BookOpen aria-hidden className="h-3 w-3" />
              {t('Pages.Event.TroublesShooting.Docs')}
            </a>
          )}

          {resolvedDiscordUrl && (
            <a
              href={resolvedDiscordUrl}
              target="_blank"
              rel="noreferrer"
              className={PILL_LINK_CLASS}
            >
              <MessageCircle aria-hidden className="h-3 w-3" />
              {t('Pages.Event.TroublesShooting.Discord')}
            </a>
          )}

          {resolvedGithubIssuesUrl && (
            <a
              href={resolvedGithubIssuesUrl}
              target="_blank"
              rel="noreferrer"
              className={PILL_LINK_CLASS}
            >
              <Code2 aria-hidden className="h-3 w-3" />
              {t('Pages.Event.TroublesShooting.GitHubIssues')}
            </a>
          )}
        </div>
      </CardContent>
    </Card>
  );
};
