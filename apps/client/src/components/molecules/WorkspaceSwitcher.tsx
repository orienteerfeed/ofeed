import {
  Select,
  SelectContent,
  SelectGroup,
  SelectItem,
  SelectLabel,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select';
import { cn } from '@/lib/utils';
import { Building2, User } from 'lucide-react';
import { useId } from 'react';

export const PERSONAL_WORKSPACE = 'personal';

export interface WorkspaceOption {
  id: string;
  name: string;
  /** Localized role labels of the current user in this workspace. */
  roleLabels: string[];
}

export interface WorkspaceSwitcherProps {
  label: string;
  personalLabel: string;
  organizationsLabel: string;
  organizations: readonly WorkspaceOption[];
  /** Organization id, or `PERSONAL_WORKSPACE`. */
  value: string;
  onValueChange: (value: string) => void;
  disabled?: boolean;
  className?: string;
}

/** Selects the personal workspace or one organization workspace. */
export function WorkspaceSwitcher({
  label,
  personalLabel,
  organizationsLabel,
  organizations,
  value,
  onValueChange,
  disabled = false,
  className,
}: WorkspaceSwitcherProps) {
  const labelId = useId();
  return (
    <div className={cn('flex min-w-0 flex-col gap-1.5', className)}>
      <span id={labelId} className="text-xs font-medium text-muted-foreground">
        {label}
      </span>
      <Select value={value} onValueChange={onValueChange} disabled={disabled}>
        <SelectTrigger
          aria-labelledby={labelId}
          className="h-10 min-w-[16rem] max-w-full"
        >
          <SelectValue />
        </SelectTrigger>
        <SelectContent>
          <SelectItem value={PERSONAL_WORKSPACE}>
            <span className="flex items-center gap-2">
              <User aria-hidden className="h-4 w-4 shrink-0" />
              {personalLabel}
            </span>
          </SelectItem>
          {organizations.length > 0 ? (
            <SelectGroup>
              <SelectLabel>{organizationsLabel}</SelectLabel>
              {organizations.map(organization => (
                <SelectItem key={organization.id} value={organization.id}>
                  <span className="flex items-center gap-2">
                    <Building2 aria-hidden className="h-4 w-4 shrink-0" />
                    <span className="truncate">{organization.name}</span>
                    {organization.roleLabels.length > 0 ? (
                      <span className="truncate text-xs text-muted-foreground">
                        ({organization.roleLabels.join(', ')})
                      </span>
                    ) : null}
                  </span>
                </SelectItem>
              ))}
            </SelectGroup>
          ) : null}
        </SelectContent>
      </Select>
    </div>
  );
}
