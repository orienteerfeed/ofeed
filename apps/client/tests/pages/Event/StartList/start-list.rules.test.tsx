import { fireEvent, render, screen, within } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';

import type {
  StartListRevision,
  StartListStart,
} from '@/pages/Event/StartList/start-list.gql';
import {
  competitorRules,
  toneOf,
} from '@/pages/Event/StartList/start-list.rules';

import { translate } from '../../../utils/translate';

vi.mock('react-i18next', () => ({
  useTranslation: () => ({
    t: translate,
    i18n: { language: 'en', resolvedLanguage: 'en' },
  }),
}));

import { StartListTable } from '@/pages/Event/StartList/StartListTable';

const ZERO = Date.parse('2026-06-01T08:00:00.000Z');
const at = (minutes: number) => new Date(ZERO + minutes * 60_000).toISOString();
const start = (
  id: number,
  classId: number,
  minutes: number
): StartListStart => ({
  competitorId: id,
  classId,
  corridorId: '1',
  startTime: at(minutes),
  bibNumber: null,
  pinned: false,
  firstname: `F${id}`,
  lastname: `L${id}`,
  organisation: `Club ${id}`,
  organisationId: id,
});

const violation = (
  code: string,
  blocking: boolean,
  classIds: number[],
  competitorIds: number[]
) => ({
  code,
  strength: blocking ? 'MANDATORY' : 'RECOMMENDATION',
  blocking,
  message: '',
  suggestion: null,
  classIds,
  competitorIds,
  corridorIds: [],
});

const revision = {
  id: 'r',
  summary: {},
  contentHash: 'h',
  inputChanged: false,
  zeroTime: at(0),
  startDefinitions: [],
  skippedClassIds: [],
  corridors: [{ id: '1', name: 'A', startLocationId: null, maxPerStart: null }],
  classes: [1, 2].map(classId => ({
    classId,
    className: `C${classId}`,
    corridorId: '1',
    intervalSeconds: 120,
    drawMethod: 'RANDOM',
    firstStart: null,
    vacantSlotsBefore: 0,
    vacantSlotsAfter: 0,
    firstControl: null,
  })),
  firstBibNumber: null,
  // Class 1 has a gap of one interval before competitor 3.
  starts: [start(1, 1, 0), start(2, 1, 2), start(3, 1, 6), start(4, 2, 0)],
  vacancies: [],
  unassigned: [],
  violations: [
    violation('START_CLUB_ADJACENT', false, [1], [1, 2]),
    violation('START_SAME_TIME_IN_CLASS', true, [1], [2]),
  ],
} as unknown as StartListRevision;

describe('rule colours', () => {
  it('gives every rule its own colour and a fallback by strength', () => {
    const codes = [
      'START_CLUB_ADJACENT',
      'START_CORRIDOR_OVERLOADED',
      'START_SAME_FIRST_CONTROL',
      'START_CLASS_GAP',
      'START_SAME_TIME_IN_CLASS',
      'START_SHARED_COURSE_GAP',
      'START_UNEQUAL_INTERVAL',
      'START_INTERVAL_TOO_SHORT',
      'START_OUTSIDE_WINDOW',
      'START_IN_BLOCKED_SLOT',
      'START_BEFORE_ZERO_TIME',
    ];
    const swatches = codes.map(code => toneOf(code, false).swatch);
    expect(new Set(swatches).size).toBe(codes.length);
    expect(toneOf('UNKNOWN', true)).not.toEqual(toneOf('UNKNOWN', false));
  });

  it('lists the rules per competitor, blocking first, and marks the gap', () => {
    const rules = competitorRules(revision);
    expect(rules.get(2)?.map(item => item.code)).toEqual([
      'START_SAME_TIME_IN_CLASS',
      'START_CLUB_ADJACENT',
    ]);
    expect(rules.get(1)?.map(item => item.code)).toEqual([
      'START_CLUB_ADJACENT',
    ]);
    expect(rules.get(3)?.map(item => item.code)).toEqual(['START_CLASS_GAP']);
    expect(rules.has(4)).toBe(false);
  });
});

describe('start table colouring', () => {
  const show = (selectedClass: number | null) =>
    render(
      <StartListTable
        revision={revision}
        timezone="Europe/Prague"
        selectedClass={selectedClass}
        onSelectClass={vi.fn()}
      />
    );

  it('colours nothing while no class is selected', () => {
    show(null);
    expect(screen.queryByRole('list', { name: 'Rule colours' })).toBeNull();
    const row = screen.getByText('L2 F2').closest('tr')!;
    expect(row.className).not.toMatch(/border-l-/);
  });

  it('colours rows of the selected class by rule and explains them', async () => {
    show(1);
    const legend = screen.getByRole('list', { name: 'Rule colours' });
    expect(within(legend).getAllByRole('listitem')).toHaveLength(3);
    expect(screen.getByText('L2 F2').closest('tr')!.className).toContain(
      toneOf('START_SAME_TIME_IN_CLASS', true).row
    );
    expect(screen.getByText('L1 F1').closest('tr')!.className).toContain(
      toneOf('START_CLUB_ADJACENT', false).row
    );
    expect(screen.getByText('L3 F3').closest('tr')!.className).toContain(
      toneOf('START_CLASS_GAP', false).row
    );
    const mark = within(legend)
      .getByText('Competitors of one club start in succession')
      .closest('span[tabindex]')!;
    fireEvent.focus(mark);
    expect(
      (await screen.findAllByText(/Organizers usually separate clubmates/))
        .length
    ).toBeGreaterThan(0);
  });
});
