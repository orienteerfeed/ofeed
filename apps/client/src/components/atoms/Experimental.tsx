import { FlaskConical } from 'lucide-react';
import { useTranslation } from 'react-i18next';

import { cn } from '@/lib/utils';

import { Badge } from './Badge';
import { Tooltip } from './Tooltip';

export type ExperimentalProps = {
  className?: string;
  tooltipContent?: React.ReactNode;
};

export const Experimental = ({
  className,
  tooltipContent,
}: ExperimentalProps) => {
  const { t } = useTranslation('common');

  return (
    <Tooltip
      content={
        <p className="max-w-64 text-sm leading-relaxed">
          {tooltipContent ??
            t(
              'Experimental.Description',
              'This feature is still in development and testing. It may change and can contain bugs.'
            )}
        </p>
      }
      side="top"
      align="center"
      sideOffset={8}
    >
      <span className="inline-flex" tabIndex={0}>
        <Badge
          variant="outline"
          className={cn(
            'cursor-help border-draft/50 bg-draft/10 text-draft shadow-none hover:bg-draft/15',
            className
          )}
          icon={<FlaskConical className="h-3 w-3" />}
        >
          {t('Experimental.Label', 'Experimental')}
        </Badge>
      </span>
    </Tooltip>
  );
};

export default Experimental;
