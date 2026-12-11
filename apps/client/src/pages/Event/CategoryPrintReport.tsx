import { BrandLogo } from '@/components/atoms';
import { formatDateTime, formatDateWithDay, getLocaleKey } from '@/lib/date';
import type { Event, EventClass } from '@/types/event';
import type { TFunction } from 'i18next';
import { QRCodeSVG } from 'qrcode.react';
import { createPortal } from 'react-dom';
import { useTranslation } from 'react-i18next';
import './CategoryPrintReport.css';

/** One printed result row, already formatted by the results view. */
export interface CategoryPrintRow {
  id: string;
  rank: string;
  name: string;
  club: string;
  start: string;
  /** Final time, or the status label when the result mode hides times or no valid time is available. */
  result: string;
  loss: string;
  /** Rows without a valid result are printed muted, even in status-only reports. */
  muted: boolean;
}

interface CategoryPrintReportProps {
  t: TFunction;
  event: Pick<
    Event,
    'name' | 'date' | 'location' | 'country' | 'organizer' | 'discipline'
  >;
  classInfo?: EventClass | undefined;
  className: string;
  rows: readonly CategoryPrintRow[];
  showTimes: boolean;
  showTimeLoss: boolean;
}

const formatKm = (meters: number, language: string) =>
  (meters / 1000).toLocaleString(language, {
    minimumFractionDigits: 1,
    maximumFractionDigits: 1,
  });

/**
 * Print-only category results report: an event header and a plain results
 * table. It is portalled to <body> and is the only thing printed while it is
 * mounted (see CategoryPrintReport.css); on screen it is never shown.
 */
export function CategoryPrintReport({
  t,
  event,
  classInfo,
  className,
  rows,
  showTimes,
  showTimeLoss,
}: CategoryPrintReportProps) {
  const { i18n } = useTranslation();
  const localeKey = getLocaleKey(i18n.language);

  const disciplineLabel = event.discipline
    ? t(`Pages.Event.Form.DisciplineOptions.${event.discipline}`, {
        defaultValue: event.discipline,
      })
    : '';
  const meta = [
    formatDateWithDay(event.date, localeKey),
    [event.location, event.country?.countryName].filter(Boolean).join(', '),
    disciplineLabel,
    event.organizer
      ? t('Pages.Event.Detail.OrganizedByName', { organizer: event.organizer })
      : '',
  ].filter(Boolean);

  const facts = [
    classInfo?.length ? `${formatKm(classInfo.length, i18n.language)} km` : '',
    classInfo?.climb ? `${classInfo.climb} m` : '',
    classInfo?.controls
      ? t('Pages.Event.Results.ControlsCount', { count: classInfo.controls })
      : '',
    t('Pages.Event.Results.RunnersCount', { count: rows.length }),
  ].filter(Boolean);

  const sourceUrl =
    typeof window === 'undefined' ? '' : window.location.href.split('#')[0];

  return createPortal(
    // Hidden from assistive tech: on screen the report is never displayed.
    <div
      className="print-report"
      data-testid="category-print-report"
      aria-hidden="true"
    >
      <header className="print-report__header">
        {sourceUrl && (
          // Small QR code to this class's live results, top right.
          <QRCodeSVG
            value={sourceUrl}
            size={72}
            level="M"
            marginSize={0}
            className="print-report__qr"
            data-testid="category-print-qr"
          />
        )}
        <div className="print-report__brand">
          <BrandLogo size="sm" />
          <span>
            {t('Pages.Event.Results.PrintReport.Title')} ·{' '}
            {t('Pages.Event.Results.PrintReport.PrintedAt', {
              date: formatDateTime(Date.now(), localeKey),
            })}
          </span>
        </div>
        <h1 className="print-report__event">{event.name}</h1>
        <p className="print-report__meta">{meta.join(' · ')}</p>
      </header>

      <section className="print-report__class">
        <h2>{className}</h2>
        <p>{facts.join(' · ')}</p>
      </section>

      <table className="print-report__table">
        <thead>
          <tr>
            <th className="print-report__num">#</th>
            <th>{t('Pages.Event.Results.Relay.Name')}</th>
            <th>{t('Pages.Event.Results.Relay.Club')}</th>
            {showTimes && (
              <th className="print-report__num">
                {t('Pages.Event.Results.Relay.Start')}
              </th>
            )}
            <th className="print-report__num">
              {showTimes
                ? t('Pages.Event.Results.Relay.Time')
                : t('Pages.Event.Live.Columns.Status')}
            </th>
            {showTimes && showTimeLoss && (
              <th className="print-report__num">
                {t('Pages.Event.Results.Relay.Diff')}
              </th>
            )}
          </tr>
        </thead>
        <tbody>
          {rows.map(row => (
            <tr key={row.id} data-muted={row.muted || undefined}>
              <td className="print-report__num print-report__rank">
                {row.rank}
              </td>
              <td className="print-report__name">{row.name}</td>
              <td>{row.club}</td>
              {showTimes && (
                <td className="print-report__num">{row.start}</td>
              )}
              <td className="print-report__num print-report__result">
                {row.result}
              </td>
              {showTimes && showTimeLoss && (
                <td className="print-report__num">{row.loss}</td>
              )}
            </tr>
          ))}
        </tbody>
      </table>

      {sourceUrl && (
        <footer className="print-report__footer">
          {t('Pages.Event.Results.PrintReport.Source', { url: sourceUrl })}
        </footer>
      )}
    </div>,
    document.body
  );
}
