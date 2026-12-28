import { useMutation, useQuery } from '@apollo/client/react';
import { Link } from '@tanstack/react-router';
import { useEffect, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';

import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from '@/components/ui/card';
import { PATHNAMES } from '@/lib/paths/pathnames';
import { MainPageLayout } from '@/templates';

import {
  APPROVE_OPERATION_PROPOSAL,
  OPERATION_PROPOSAL,
  REJECT_OPERATION_PROPOSAL,
  type OperationProposalDecision,
  type OperationProposalView,
} from './connect.graphql';
import { graphQLErrorCode } from './graphql-error';

type DecisionData = {
  approveOperationProposal?: OperationProposalDecision;
  rejectOperationProposal?: OperationProposalDecision;
};

/** Formats an amount in the event currency; falls back to a plain number. */
export function formatMoney(
  amount: number | null,
  currency: string | null,
  locale: string
): string {
  if (amount === null) return '–';
  if (!currency) return amount.toFixed(2);
  try {
    return new Intl.NumberFormat(locale, {
      style: 'currency',
      currency,
    }).format(amount);
  } catch {
    return `${amount.toFixed(2)} ${currency}`;
  }
}

const STATUS_VARIANT: Record<string, 'default' | 'secondary' | 'outline'> = {
  PENDING: 'default',
  EXECUTED: 'default',
};

/**
 * Trusted approval of an operation an AI assistant proposed (binding entry
 * order or cancellation). Nothing is executed until the signed-in user
 * approves here; the server re-prices and re-validates on approval.
 */
export function ConnectApprovePage({ proposalId }: { proposalId: string }) {
  const { t, i18n } = useTranslation();
  const heading = useRef<HTMLHeadingElement>(null);
  const [outcome, setOutcome] = useState<OperationProposalDecision | null>(
    null
  );
  const { data, loading, error, refetch } = useQuery<
    { operationProposal: OperationProposalView },
    { id: string }
  >(OPERATION_PROPOSAL, {
    variables: { id: proposalId },
    fetchPolicy: 'network-only',
  });
  const [approve, approveState] = useMutation<DecisionData>(
    APPROVE_OPERATION_PROPOSAL
  );
  const [reject, rejectState] = useMutation<DecisionData>(
    REJECT_OPERATION_PROPOSAL
  );
  const pending = approveState.loading || rejectState.loading;
  const decisionError = approveState.error ?? rejectState.error;
  const proposal = data?.operationProposal;

  useEffect(() => {
    heading.current?.focus();
  }, [loading, outcome]);

  const decide = async (kind: 'approve' | 'reject') => {
    const result =
      kind === 'approve'
        ? await approve({ variables: { id: proposalId } })
        : await reject({ variables: { id: proposalId } });
    const decision =
      result.data?.approveOperationProposal ??
      result.data?.rejectOperationProposal ??
      null;
    setOutcome(decision);
    await refetch().catch(() => {});
  };

  const money = (amount: number | null) =>
    formatMoney(amount, proposal?.currency ?? null, i18n.language);
  const status = outcome?.status ?? proposal?.status;
  const errorCode = outcome?.errorCode ?? proposal?.errorCode ?? null;
  const expired =
    proposal &&
    status === 'PENDING' &&
    Date.parse(proposal.expiresAt) < Date.now();
  const isOrder = proposal?.kind === 'ENTRY_ORDER_SUBMIT';

  return (
    <MainPageLayout t={t} pageName={t('Connector.Approve.PageTitle')}>
      <div className="mx-auto max-w-3xl space-y-6 px-4 py-6 md:py-10">
        {loading && (
          <p role="status" className="text-ink-muted">
            {t('Connector.Common.Loading')}
          </p>
        )}
        {error && !loading && (
          <div role="alert" className="space-y-2">
            <h1
              ref={heading}
              tabIndex={-1}
              className="text-2xl font-bold text-ink outline-none"
            >
              {t('Connector.Approve.NotFoundTitle')}
            </h1>
            <p className="text-ink-muted">{t('Connector.Approve.NotFound')}</p>
          </div>
        )}

        {proposal && (
          <Card>
            <CardHeader>
              <div className="flex flex-wrap items-center justify-between gap-2">
                <CardTitle>
                  <h1
                    ref={heading}
                    tabIndex={-1}
                    className="text-xl font-bold outline-none"
                  >
                    {isOrder
                      ? t('Connector.Approve.OrderTitle')
                      : t('Connector.Approve.CancelTitle')}
                  </h1>
                </CardTitle>
                {status && (
                  <Badge variant={STATUS_VARIANT[status] ?? 'secondary'}>
                    {t(`Connector.Approve.Status.${status}`, {
                      defaultValue: status,
                    })}
                  </Badge>
                )}
              </div>
              <CardDescription>
                {t('Connector.Approve.RequestedBy', {
                  client:
                    proposal.clientName ?? t('Connector.Common.UnknownClient'),
                })}
              </CardDescription>
            </CardHeader>
            <CardContent className="space-y-6">
              <dl className="grid gap-x-6 gap-y-2 text-sm sm:grid-cols-[max-content_1fr]">
                <dt className="text-ink-muted">
                  {t('Connector.Approve.Event')}
                </dt>
                <dd className="font-medium text-ink">
                  <Link
                    {...PATHNAMES.eventDetail(proposal.eventId)}
                    className="underline-offset-2 hover:underline"
                  >
                    {proposal.eventName ?? proposal.eventId}
                  </Link>
                  {proposal.eventDate && (
                    <span className="text-ink-muted">
                      {' · '}
                      {new Date(proposal.eventDate).toLocaleDateString(
                        i18n.language
                      )}
                    </span>
                  )}
                  {proposal.eventLocation && (
                    <span className="text-ink-muted">
                      {' · '}
                      {proposal.eventLocation}
                    </span>
                  )}
                </dd>
                {proposal.contactName && (
                  <>
                    <dt className="text-ink-muted">
                      {t('Connector.Approve.Contact')}
                    </dt>
                    <dd className="text-ink">
                      {proposal.contactName}
                      {proposal.contactEmail && ` · ${proposal.contactEmail}`}
                    </dd>
                  </>
                )}
                {proposal.paymentMethod && (
                  <>
                    <dt className="text-ink-muted">
                      {t('Connector.Approve.PaymentMethod')}
                    </dt>
                    <dd className="text-ink">
                      {t(
                        `Connector.Approve.PaymentMethods.${proposal.paymentMethod}`,
                        {
                          defaultValue: proposal.paymentMethod,
                        }
                      )}
                    </dd>
                  </>
                )}
                <dt className="text-ink-muted">
                  {t('Connector.Approve.Expires')}
                </dt>
                <dd className="text-ink">
                  {new Date(proposal.expiresAt).toLocaleString(i18n.language)}
                </dd>
              </dl>

              {isOrder && proposal.items.length > 0 && (
                <div className="overflow-x-auto">
                  <table className="w-full text-sm">
                    <caption className="sr-only">
                      {t('Connector.Approve.ItemsCaption')}
                    </caption>
                    <thead className="text-left text-ink-muted">
                      <tr>
                        <th scope="col" className="py-2 pr-4 font-medium">
                          {t('Connector.Approve.Competitor')}
                        </th>
                        <th scope="col" className="py-2 pr-4 font-medium">
                          {t('Connector.Approve.Class')}
                        </th>
                        <th scope="col" className="py-2 pr-4 font-medium">
                          {t('Connector.Approve.Card')}
                        </th>
                        <th scope="col" className="py-2 pr-4 font-medium">
                          {t('Connector.Approve.Start')}
                        </th>
                        <th scope="col" className="py-2 text-right font-medium">
                          {t('Connector.Approve.Fee')}
                        </th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-line">
                      {proposal.items.map(item => (
                        <tr key={item.index}>
                          <td className="py-2 pr-4 text-ink">{item.name}</td>
                          <td className="py-2 pr-4">
                            {item.className ?? item.classId}
                          </td>
                          <td className="py-2 pr-4 tabular-nums">
                            {proposal.cards[item.index] ??
                              t('Connector.Approve.NoCard')}
                          </td>
                          <td className="py-2 pr-4 tabular-nums">
                            {item.startTime
                              ? new Date(item.startTime).toLocaleTimeString(
                                  i18n.language
                                )
                              : '–'}
                          </td>
                          <td className="py-2 text-right tabular-nums">
                            {money(item.fee + (item.cardRentalFee ?? 0))}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                    <tfoot className="tabular-nums">
                      {!!proposal.discount && (
                        <tr>
                          <td colSpan={4} className="pt-2 text-ink-muted">
                            {t('Connector.Approve.Discount')}
                          </td>
                          <td className="pt-2 text-right">
                            −{money(proposal.discount)}
                          </td>
                        </tr>
                      )}
                      <tr className="font-semibold text-ink">
                        <td colSpan={4} className="pt-2">
                          {t('Connector.Approve.Total')}
                        </td>
                        <td className="pt-2 text-right">
                          {money(proposal.total)}
                        </td>
                      </tr>
                    </tfoot>
                  </table>
                </div>
              )}

              {!isOrder && (
                <p className="text-sm text-ink">
                  {proposal.cancelEntryPaid
                    ? t('Connector.Approve.CancelPaid', {
                        amount: money(proposal.total),
                      })
                    : t('Connector.Approve.CancelUnpaid')}
                </p>
              )}

              {proposal.problems.length > 0 && (
                <ul role="alert" className="space-y-1 text-sm text-destructive">
                  {proposal.problems.map(problem => (
                    <li key={problem.code}>{problem.message}</li>
                  ))}
                </ul>
              )}

              {status && status !== 'PENDING' && (
                <p
                  role="status"
                  className="rounded-md border border-line p-3 text-sm"
                >
                  {t(`Connector.Approve.Outcome.${status}`, {
                    defaultValue: status,
                  })}
                  {errorCode &&
                    status !== 'EXECUTED' &&
                    ` ${t(`Connector.Approve.Reasons.${errorCode}`, {
                      defaultValue: t('Connector.Approve.Reasons.OTHER'),
                    })}`}
                </p>
              )}
              {expired && (
                <p role="status" className="text-sm text-ink-muted">
                  {t('Connector.Approve.Outcome.EXPIRED')}
                </p>
              )}
              {decisionError && (
                <p role="alert" className="text-sm text-destructive">
                  {t(
                    `Connector.Approve.Errors.${graphQLErrorCode(decisionError) ?? 'OTHER'}`,
                    { defaultValue: t('Connector.Approve.Errors.OTHER') }
                  )}
                </p>
              )}

              {status === 'PENDING' && !expired && (
                <div className="space-y-3">
                  <p className="text-sm text-ink-muted">
                    {isOrder
                      ? t('Connector.Approve.OrderNotice')
                      : t('Connector.Approve.CancelNotice')}
                  </p>
                  <div className="flex flex-col-reverse gap-2 sm:flex-row sm:justify-end">
                    <Button
                      variant="outline"
                      disabled={pending}
                      onClick={() => void decide('reject').catch(() => {})}
                    >
                      {t('Connector.Approve.Reject')}
                    </Button>
                    <Button
                      disabled={pending || !proposal.valid}
                      onClick={() => void decide('approve').catch(() => {})}
                    >
                      {isOrder
                        ? t('Connector.Approve.ApproveOrder', {
                            amount: money(proposal.total),
                          })
                        : t('Connector.Approve.ApproveCancel')}
                    </Button>
                  </div>
                </div>
              )}
            </CardContent>
          </Card>
        )}
      </div>
    </MainPageLayout>
  );
}
