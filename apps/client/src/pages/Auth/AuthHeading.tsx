import type { ReactNode } from 'react';

export interface AuthHeadingProps {
  /** Small uppercase section label above the title. */
  eyebrow: string;
  title: string;
  description?: ReactNode | undefined;
  /** Optional status icon (verification, reset e-mail sent …). */
  icon?: ReactNode;
  /** Announce the description to assistive tech (error states). */
  descriptionRole?: 'alert' | 'status' | undefined;
}

/** Left-aligned eyebrow, large title and lead text shared by the auth pages. */
export function AuthHeading({
  eyebrow,
  title,
  description,
  icon,
  descriptionRole,
}: AuthHeadingProps) {
  return (
    <div className="mb-6 space-y-3">
      {icon && <div className="mb-4">{icon}</div>}
      <p className="text-[11px] font-bold uppercase tracking-[0.12em] text-ink-muted">
        {eyebrow}
      </p>
      <h1 className="text-[34px] font-bold leading-[1.05] tracking-[-0.025em] text-ink md:text-[40px]">
        {title}
      </h1>
      {description && (
        <p
          className="text-[15px] leading-relaxed text-ink-muted"
          role={descriptionRole}
        >
          {description}
        </p>
      )}
    </div>
  );
}
