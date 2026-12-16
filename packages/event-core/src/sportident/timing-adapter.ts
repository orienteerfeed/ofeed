/**
 * Bridges decoded SPORTident readouts to the hardware-independent timing model.
 *
 * SI card memory stores control punches in whole seconds. Start and finish may
 * carry 1/256 s (`subsecond256`), which is not applied, so that the running time
 * and the splits use one resolution. Every observation therefore has
 * `precisionMs: 1000`, which
 * lets the result engine flag events timed in tenths or hundredths whose only
 * evidence is an SI card.
 */
import {
  siTransponder,
  type CardReadout,
  type ObservationKind,
  type ObservationSource,
  type TimingObservation,
} from '../timing/model.js';
import type { SiTimeRecord, SiTimingReadout, SiTimingTime } from './cards.js';

/** Resolution of times stored in SI card memory. */
export const SI_CARD_TIME_PRECISION_MS = 1000;

export interface SiCardReadoutOptions {
  /** Stable id of this readout (e.g. the offline command id). */
  readoutId: string;
  /** Reference to the stored raw frames (evidence blob id). */
  rawEvidenceRef: string;
  source?: Extract<ObservationSource, 'READOUT' | 'SIMULATION'>;
}

function rawTime(record: SiTimeRecord): number | null {
  return record.secondsOfHalfDay;
}

function observation(
  readout: SiTimingReadout,
  options: SiCardReadoutOptions,
  id: string,
  kind: ObservationKind,
  controlCode: number | null,
  time: { timeMs: number | null; ambiguous: boolean },
  raw: number | null
): TimingObservation {
  const cardNumber = Number(readout.transponderId.slice('si:'.length));
  return {
    observationId: `${options.readoutId}:${id}`,
    kind,
    transponderId: siTransponder(cardNumber),
    controlCode,
    deviceTimeRaw: raw,
    timeMs: time.timeMs,
    precisionMs: SI_CARD_TIME_PRECISION_MS,
    ambiguous: time.ambiguous,
    ambiguityReason: time.ambiguous ? 'SI_HALF_DAY' : null,
    source: options.source ?? 'READOUT',
    deviceId: readout.deviceId,
    stationSerial: null,
  };
}

/** Converts an SI timing readout into the engine's `CardReadout`. */
export function siReadoutToCardReadout(
  readout: SiTimingReadout,
  options: SiCardReadoutOptions
): CardReadout {
  const special = (kind: ObservationKind, time: SiTimingTime | null): TimingObservation | null =>
    time === null
      ? null
      : observation(readout, options, kind.toLowerCase(), kind, null, time, rawTime(time.raw));
  return {
    readoutId: options.readoutId,
    transponderId: siTransponder(Number(readout.transponderId.slice('si:'.length))),
    readAtMs: readout.readAtMs,
    start: special('START', readout.start),
    finish: special('FINISH', readout.finish),
    check: special('CHECK', readout.check),
    punches: readout.punches.map((punch, index) =>
      observation(readout, options, `p${index}`, 'CONTROL_PUNCH', punch.controlCode, punch, null)
    ),
    rawEvidenceRef: options.rawEvidenceRef,
    source: options.source ?? 'READOUT',
  };
}
