import { cn } from '@/lib/utils';
import type { SVGProps } from 'react';

export interface BrandSymbolProps extends Omit<
  SVGProps<SVGSVGElement>,
  'children'
> {
  /** Accessible name. Omit when the symbol sits next to the wordmark. */
  title?: string;
}

/**
 * OFeed symbol: an open ring (the lap) with a detached segment (the split).
 * The ring uses `currentColor`; the split uses `--symbol-accent`, which is ink in
 * light theme and Signal yellow in dark theme.
 */
export function BrandSymbol({ title, className, ...props }: BrandSymbolProps) {
  return (
    <svg
      viewBox="0 0 48.312 48"
      xmlns="http://www.w3.org/2000/svg"
      role={title ? 'img' : undefined}
      aria-hidden={title ? undefined : true}
      aria-label={title}
      focusable="false"
      className={cn('size-6 shrink-0', className)}
      {...props}
    >
      <path
        fill="currentColor"
        d="M45.205 16.274q.795 2.183 1.128 4.481.36 2.484.166 4.986-.206 2.645-1.019 5.171-.838 2.599-2.271 4.923-1.433 2.324-3.38 4.239-1.891 1.861-4.162 3.232-2.149 1.298-4.53 2.091-2.203.734-4.51 1.004-2.307.269-4.62.063-2.5-.222-4.89-.989-2.527-.81-4.796-2.184-2.336-1.415-4.267-3.345-1.93-1.931-3.345-4.267-1.374-2.269-2.184-4.796-.767-2.39-.989-4.89-.206-2.313.063-4.62.27-2.307 1.004-4.51.793-2.381 2.091-4.53 1.371-2.271 3.232-4.162 1.915-1.947 4.239-3.38 2.324-1.433 4.923-2.271 2.526-.813 5.171-1.019 2.502-.194 4.986.166 2.298.333 4.481 1.128l-2.3 6.314q-1.532-.558-3.146-.792-1.744-.253-3.501-.116-1.857.144-3.63.715-1.825.588-3.457 1.595-1.632 1.006-2.976 2.373-1.307 1.328-2.269 2.922-.911 1.509-1.468 3.181-.516 1.547-.705 3.167-.189 1.619-.045 3.243.156 1.756.695 3.434.569 1.774 1.533 3.367.993 1.64 2.349 2.996 1.356 1.356 2.996 2.349 1.593.964 3.367 1.533 1.678.539 3.434.695 1.624.144 3.243-.045 1.62-.189 3.167-.705 1.672-.557 3.181-1.468 1.594-.962 2.922-2.269 1.367-1.344 2.373-2.976 1.007-1.632 1.595-3.457.571-1.773.715-3.63.137-1.757-.116-3.501-.234-1.614-.792-3.146z"
      />
      <path
        className="fill-symbol-accent"
        d="M38.329 2.088q3.233 1.63 5.793 4.19 2.56 2.56 4.19 5.793l-6 3.026q-1.145-2.269-2.942-4.067-1.798-1.797-4.067-2.942z"
      />
    </svg>
  );
}
