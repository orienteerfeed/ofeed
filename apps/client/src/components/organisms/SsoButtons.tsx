import googleLogo from '@/assets/icons/google-sign-in.png';
import orisLogo from '@/assets/icons/oris_icon.svg';
import orisLogoNegative from '@/assets/icons/oris_icon_negative.svg';
import { Button } from '@/components/ui/button';
import { useApi } from '@/hooks/useApi';
import { ENDPOINTS } from '@/lib/api/endpoints';
import { SSO_PROVIDER_LABELS, startSso } from '@/lib/auth/sso';
import { toast } from '@/utils';
import { useQuery } from '@tanstack/react-query';
import { useState, type ReactNode } from 'react';
import { useTranslation } from 'react-i18next';

type SsoProvidersResponse = { data: { providers: string[] } };

/** Providers enabled on the server; empty when none has credentials configured. */
export function useSsoProviders() {
  const { get } = useApi();
  const { data } = useQuery({
    queryKey: ['sso-providers'],
    queryFn: () =>
      get<SsoProvidersResponse>(ENDPOINTS.ssoProviders(), { skipAuth: true }),
    staleTime: 5 * 60_000,
    retry: 1,
  });
  return data?.data.providers ?? [];
}

/** Marker used to split a translated label around the provider logo. */
const PROVIDER_SLOT = '\u0000';

export interface SsoButtonsProps {
  /**
   * `signin` labels buttons "Sign in with …", `signup` uses
   * `Sso.ContinueWith`. Both show the provider logos.
   */
  mode?: 'signin' | 'signup';
}

/** Brand logo; the negative (white) variant is used in dark mode. */
function OrisLogo() {
  return (
    <>
      <img src={orisLogo} alt="" className="h-4 w-auto dark:hidden" />
      <img
        src={orisLogoNegative}
        alt=""
        className="hidden h-4 w-auto dark:block"
      />
    </>
  );
}

/**
 * SSO provider buttons shown above the e-mail form on sign-in and
 * registration, followed by an "or with e-mail" divider. Renders nothing when
 * the server enables no provider.
 */
export function SsoButtons({ mode = 'signin' }: SsoButtonsProps) {
  const { t } = useTranslation(['translation', 'common']);
  const providers = useSsoProviders();
  const [pending, setPending] = useState<string | null>(null);

  if (providers.length === 0) return null;

  const start = async (provider: string) => {
    setPending(provider);
    try {
      await startSso(provider, 'login');
    } catch (error: unknown) {
      setPending(null);
      toast({
        title: t('Sso.StartFailed'),
        description:
          error instanceof Error
            ? error.message
            : t('Errors.Generic', 'Something went wrong'),
        variant: 'error',
      });
    }
  };

  const labelKey = mode === 'signup' ? 'Sso.ContinueWith' : 'Sso.SignInWith';

  return (
    <div className="w-full space-y-2.5" data-testid="sso-buttons">
      {providers.map(provider => {
        const providerLabel = SSO_PROVIDER_LABELS[provider] ?? provider;
        let content: ReactNode;
        if (provider === 'oris') {
          const [before = '', after = ''] = t(labelKey, {
            provider: PROVIDER_SLOT,
          }).split(PROVIDER_SLOT);
          content = (
            <>
              {before.trim() && <span>{before.trim()}</span>}
              <OrisLogo />
              {after.trim() && <span>{after.trim()}</span>}
            </>
          );
        } else {
          content = (
            <>
              {provider === 'google' && (
                <img
                  src={googleLogo}
                  alt=""
                  className="size-[18px] object-contain"
                />
              )}
              <span>{t(labelKey, { provider: providerLabel })}</span>
            </>
          );
        }

        return (
          <Button
            key={provider}
            type="button"
            variant="outline"
            size="lg"
            className="w-full"
            disabled={pending !== null}
            aria-busy={pending === provider}
            aria-label={t(labelKey, { provider: providerLabel })}
            onClick={() => void start(provider)}
          >
            {content}
          </Button>
        );
      })}
      <div className="flex items-center gap-3 pt-2" role="separator">
        <span aria-hidden className="h-px flex-1 bg-line" />
        <span className="text-[11px] font-bold uppercase tracking-[0.12em] text-ink-muted">
          {t('Sso.OrWithEmail')}
        </span>
        <span aria-hidden className="h-px flex-1 bg-line" />
      </div>
    </div>
  );
}
