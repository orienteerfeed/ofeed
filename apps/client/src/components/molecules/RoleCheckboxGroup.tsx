import { Checkbox } from '@/components/ui/checkbox';
import { Label } from '@/components/ui/label';
import { cn } from '@/lib/utils';
import { useId } from 'react';

export interface RoleCheckboxGroupProps<TRole extends string> {
  legend: string;
  /** Roles offered, in display order. */
  roles: readonly TRole[];
  value: readonly TRole[];
  onChange: (roles: TRole[]) => void;
  getLabel: (role: TRole) => string;
  /** Roles shown but not changeable by the current user. */
  lockedRoles?: readonly TRole[];
  disabled?: boolean;
  /** Visually hides the legend (still announced to assistive technology). */
  hideLegend?: boolean;
  className?: string;
  error?: string | undefined;
}

/** Keyboard-operable multi-select of roles rendered as a checkbox fieldset. */
export function RoleCheckboxGroup<TRole extends string>({
  legend,
  roles,
  value,
  onChange,
  getLabel,
  lockedRoles = [],
  disabled = false,
  hideLegend = false,
  className,
  error,
}: RoleCheckboxGroupProps<TRole>) {
  const baseId = useId();
  const errorId = `${baseId}-error`;
  const toggle = (role: TRole, checked: boolean) => {
    const next = checked
      ? [...value.filter(candidate => candidate !== role), role]
      : value.filter(candidate => candidate !== role);
    onChange(roles.filter(candidate => next.includes(candidate)));
  };

  return (
    <fieldset
      className={cn('min-w-0 space-y-2', className)}
      aria-invalid={error ? true : undefined}
      aria-describedby={error ? errorId : undefined}
    >
      <legend
        className={cn('mb-1 text-sm font-medium', hideLegend && 'sr-only')}
      >
        {legend}
      </legend>
      <div className="flex flex-wrap gap-x-4 gap-y-2">
        {roles.map(role => {
          const id = `${baseId}-${role}`;
          const locked = lockedRoles.includes(role);
          return (
            <div key={role} className="flex items-center gap-2">
              <Checkbox
                id={id}
                checked={value.includes(role)}
                disabled={disabled || locked}
                onCheckedChange={checked => toggle(role, checked === true)}
              />
              <Label htmlFor={id} className="font-normal">
                {getLabel(role)}
              </Label>
            </div>
          );
        })}
      </div>
      {error ? (
        <p id={errorId} role="alert" className="text-sm text-destructive">
          {error}
        </p>
      ) : null}
    </fieldset>
  );
}
