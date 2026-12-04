import { useTranslation } from 'react-i18next';

import { cn } from '@/lib/utils';

interface PasswordStrengthIndicatorProps {
  password: string;
  className?: string;
}

export const PasswordStrengthIndicator = ({
  password,
  className,
}: PasswordStrengthIndicatorProps) => {
  const { t } = useTranslation();
  const calculateStrength = (
    pwd: string
  ): {
    score: number;
    label: string;
    color: string;
  } => {
    let score = 0;

    // Length check
    if (pwd.length >= 8) score += 1;
    if (pwd.length >= 12) score += 1;

    // Character variety checks
    if (/[a-z]/.test(pwd)) score += 1;
    if (/[A-Z]/.test(pwd)) score += 1;
    if (/[0-9]/.test(pwd)) score += 1;
    if (/[^a-zA-Z0-9]/.test(pwd)) score += 1;

    const strengthMap = [
      { label: 'VeryWeak', color: 'bg-error' } as const,
      { label: 'Weak', color: 'bg-error' } as const,
      { label: 'Fair', color: 'bg-warning' } as const,
      { label: 'Good', color: 'bg-warning' } as const,
      { label: 'Strong', color: 'bg-success' } as const,
      { label: 'VeryStrong', color: 'bg-success' } as const,
    ];

    const index = Math.min(Math.max(score, 0), strengthMap.length - 1);
    const strengthLevel = strengthMap[index]!;

    return {
      score: (score / 5) * 100,
      label: t(`Molecules.PasswordStrength.Levels.${strengthLevel.label}`),
      color: strengthLevel.color,
    };
  };

  const strength = calculateStrength(password);

  return (
    <div className={cn('space-y-2', className)}>
      <div className="flex justify-between items-center text-xs">
        <span className="text-ink-muted">
          {t('Molecules.PasswordStrength.Label')}
        </span>
        <span
          className={cn(
            'font-medium',
            strength.score < 40 && 'text-error',
            strength.score >= 40 && strength.score < 80 && 'text-warning',
            strength.score >= 80 && 'text-success'
          )}
        >
          {strength.label}
        </span>
      </div>
      <div
        className="h-2 w-full rounded-full bg-sunk"
        role="meter"
        aria-label={t('Molecules.PasswordStrength.Label')}
        aria-valuemin={0}
        aria-valuemax={100}
        aria-valuenow={Math.round(strength.score)}
        aria-valuetext={strength.label}
      >
        <div
          className={cn(
            'h-2 rounded-full transition-all duration-300',
            strength.color
          )}
          style={{ width: `${strength.score}%` }}
        />
      </div>
    </div>
  );
};
