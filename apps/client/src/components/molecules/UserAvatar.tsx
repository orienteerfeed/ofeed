import { Skeleton } from '@/components/ui/skeleton';
import { useUser } from '@/hooks/useAuth';
import { cn } from '@/lib/utils';
import { FC } from 'react';
import { useTranslation } from 'react-i18next';

export interface UserAvatarProps {
  /** User ID pro načtení dat z cache */
  userId?: string | undefined;
  firstName?: string | undefined;
  lastName?: string | undefined;
  imageUrl?: string | undefined;
  size?: 'sm' | 'md' | 'lg' | 'xl';
  className?: string | undefined;
  onClick?: (() => void) | undefined;
  alt?: string | undefined;
  /** Zobrazit loading state */
  isLoading?: boolean;
  /** Zobrazit online status */
  showStatus?: boolean;
  /** Online status */
  isOnline?: boolean;
}

export const UserAvatar: FC<UserAvatarProps> = ({
  userId,
  firstName: propFirstName,
  lastName: propLastName,
  imageUrl: propImageUrl,
  size = 'md',
  className,
  onClick,
  alt,
  isLoading = false,
  showStatus = false,
  isOnline = false,
}) => {
  const { t } = useTranslation();
  // Resolve the current user's data when the avatar belongs to them.
  const currentUser = useUser();
  const isCurrentUser = userId === currentUser?.id;

  const userData = isCurrentUser ? currentUser : undefined;

  const firstName = propFirstName || userData?.firstname || '';
  const lastName = propLastName || userData?.lastname || '';
  const imageUrl = propImageUrl || userData?.avatarUrl || '';

  const initials =
    `${firstName?.charAt(0) ?? ''}${lastName?.charAt(0) ?? ''}`.toUpperCase();
  const hasImage = Boolean(imageUrl);
  const hasInitials = initials.length > 0;

  // Size variants
  const sizeClasses = {
    sm: 'h-8 w-8 text-xs',
    md: 'h-12 w-12 text-sm',
    lg: 'h-16 w-16 text-base',
    xl: 'h-20 w-20 text-lg',
  };

  // Status indicator size
  const statusSize = {
    sm: 'h-2 w-2',
    md: 'h-2.5 w-2.5',
    lg: 'h-3 w-3',
    xl: 'h-3.5 w-3.5',
  };

  if (isLoading) {
    return (
      <Skeleton className={cn('rounded-full', sizeClasses[size], className)} />
    );
  }

  return (
    <div className="relative inline-block">
      <div
        className={cn(
          'flex items-center justify-center overflow-hidden rounded-full bg-ink font-semibold uppercase text-background transition-colors duration-200',
          sizeClasses[size],
          onClick &&
            'cursor-pointer hover:bg-ink/90 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring',
          !hasImage && !hasInitials && 'bg-sunk text-ink-muted',
          className
        )}
        onClick={onClick}
        role={onClick ? 'button' : 'img'}
        aria-label={
          alt ||
          t('Molecules.UserAvatar.Label', {
            name: `${firstName} ${lastName}`.trim(),
          })
        }
        tabIndex={onClick ? 0 : undefined}
      >
        {hasImage ? (
          <img
            src={imageUrl}
            alt={
              alt ||
              t('Molecules.UserAvatar.Image', {
                name: `${firstName} ${lastName}`.trim(),
              })
            }
            className="w-full h-full object-cover"
            loading="lazy"
            onError={e => {
              // Hide a broken image so the background stays visible.
              const target = e.target as HTMLImageElement;
              target.style.display = 'none';
            }}
          />
        ) : (
          <span className="select-none tracking-wide">
            {hasInitials ? initials : '?'}
          </span>
        )}
      </div>

      {/* Online status indicator */}
      {showStatus && (
        <div
          className={cn(
            'absolute bottom-0 right-0 rounded-full border-2 border-background',
            isOnline ? 'bg-success' : 'bg-offline',
            statusSize[size]
          )}
          aria-hidden="true"
        />
      )}
    </div>
  );
};
