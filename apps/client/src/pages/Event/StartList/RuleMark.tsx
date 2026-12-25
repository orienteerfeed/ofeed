import { Info } from 'lucide-react';
import { useTranslation } from 'react-i18next';

import {
  Tooltip,
  TooltipContent,
  TooltipProvider,
  TooltipTrigger,
} from '@/components/ui/tooltip';
import { cn } from '@/lib/utils';

import { toneOf } from './start-list.rules';

const P = 'Pages.StartList';

/** Name and explanation of a rule; the explanation falls back to `fallback`. */
export function useRuleTexts() {
  const { t } = useTranslation();
  return (code: string, fallback = '') => ({
    title: t(`${P}.Codes.${code}`, { defaultValue: code }),
    help: t(`${P}.CodeHelp.${code}`, { defaultValue: fallback }),
  });
}

/**
 * Coloured square of a rule with its name as text for screen readers and the
 * explanation in a tooltip (hover, focus).
 */
export function RuleMark({
  code,
  blocking,
  label = false,
  fallback,
}: {
  code: string;
  blocking: boolean;
  /** Show the name of the rule next to the swatch (legend). */
  label?: boolean;
  fallback?: string;
}) {
  const texts = useRuleTexts();
  const { title, help } = texts(code, fallback);
  const tone = toneOf(code, blocking);
  return (
    <TooltipProvider delayDuration={100}>
      <Tooltip>
        <TooltipTrigger asChild>
          <span
            tabIndex={0}
            className="inline-flex cursor-help items-center gap-1.5 rounded-sm text-xs text-ink focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
          >
            <span
              aria-hidden="true"
              className={cn('size-3 shrink-0 rounded-sm', tone.swatch)}
            />
            <span className={label ? undefined : 'sr-only'}>{title}</span>
          </span>
        </TooltipTrigger>
        <TooltipContent className="max-w-xs space-y-1">
          <p className="font-semibold">{title}</p>
          {help && <p>{help}</p>}
        </TooltipContent>
      </Tooltip>
    </TooltipProvider>
  );
}

/** Info icon that explains a rule in a tooltip. */
export function RuleHelp({
  code,
  fallback,
}: {
  code: string;
  fallback?: string;
}) {
  const texts = useRuleTexts();
  const { title, help } = texts(code, fallback);
  if (!help) return null;
  return (
    <TooltipProvider delayDuration={100}>
      <Tooltip>
        <TooltipTrigger asChild>
          <span
            tabIndex={0}
            role="img"
            aria-label={`${title}: ${help}`}
            className="inline-flex cursor-help rounded-sm align-middle text-ink-muted focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
          >
            <Info aria-hidden="true" className="size-3.5" />
          </span>
        </TooltipTrigger>
        <TooltipContent className="max-w-xs">{help}</TooltipContent>
      </Tooltip>
    </TooltipProvider>
  );
}
