import { FEEDBACK_LIMITS } from '@repo/shared';
import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  ATTACHMENT_ACCEPT,
  addAttachments,
  classifyAttachment,
  formatFileSize,
  hasAttachmentErrors,
  isAllowedAttachmentType,
  totalAttachmentBytes,
} from '@/lib/feedback/attachments';
import {
  drawCover,
  drawHighlight,
  drawTool,
  fitWithin,
  isMeaningfulRect,
  normalizeRect,
  toCanvasPoint,
} from '@/lib/feedback/canvasTools';
import {
  formatMilestoneDate,
  formatRelativeTime,
  safeHttpUrl,
} from '@/lib/feedback/format';
import {
  appVersion,
  collectTechnicalData,
  feedbackScreenForRouteId,
} from '@/lib/feedback/technicalData';
import {
  fieldErrorParams,
  validateFeedbackField,
} from '@/lib/feedback/validation';

const file = (name: string, type: string, size = 10) =>
  new File([new Uint8Array(size)], name, { type });

describe('attachments', () => {
  it('allows the documented types and rejects SVG, HTML and archives', () => {
    expect(isAllowedAttachmentType(file('a.png', 'image/png'))).toBe(true);
    expect(isAllowedAttachmentType(file('a.JPG', 'image/jpeg'))).toBe(true);
    expect(isAllowedAttachmentType(file('a.log', ''))).toBe(true);
    expect(isAllowedAttachmentType(file('a.txt', 'text/plain'))).toBe(true);
    expect(isAllowedAttachmentType(file('a.svg', 'image/svg+xml'))).toBe(false);
    expect(isAllowedAttachmentType(file('a.html', 'text/html'))).toBe(false);
    expect(isAllowedAttachmentType(file('a.zip', 'application/zip'))).toBe(
      false
    );
    expect(isAllowedAttachmentType(file('noext', ''))).toBe(false);
    // renamed executable: extension fine, MIME contradicts
    expect(
      isAllowedAttachmentType(file('a.png', 'application/x-msdownload'))
    ).toBe(false);
    expect(ATTACHMENT_ACCEPT).toContain('.pdf');
  });

  it('classifies size, empty and count', () => {
    expect(classifyAttachment(file('a.png', 'image/png'), 0)).toBeNull();
    expect(classifyAttachment(file('a.exe', ''), 0)).toBe('type');
    expect(classifyAttachment(file('a.png', 'image/png', 0), 0)).toBe('empty');
    expect(
      classifyAttachment(
        file('a.png', 'image/png', FEEDBACK_LIMITS.maxFileBytes + 1),
        0
      )
    ).toBe('size');
    expect(
      classifyAttachment(file('a.png', 'image/png'), FEEDBACK_LIMITS.maxFiles)
    ).toBe('count');
  });

  it('keeps rejected files with their error and counts reserved slots', () => {
    const items = addAttachments(
      [],
      [file('a.png', 'image/png'), file('b.svg', 'image/svg+xml')],
      0
    );
    expect(items.map(item => item.error)).toEqual([null, 'type']);
    expect(hasAttachmentErrors(items)).toBe(true);
    expect(totalAttachmentBytes(items)).toBe(10);

    const many = addAttachments(
      [],
      Array.from({ length: 5 }, (_, index) =>
        file(`f${index}.png`, 'image/png')
      ),
      1
    );
    expect(many.map(item => item.error)).toEqual([
      null,
      null,
      null,
      null,
      'count',
    ]);
    expect(new Set(many.map(item => item.id)).size).toBe(5);
  });

  it('formats sizes', () => {
    expect(formatFileSize(500, 'en')).toBe('500 B');
    expect(formatFileSize(412_000, 'en')).toBe('412 kB');
    expect(formatFileSize(2_500_000, 'en')).toBe('2.5 MB');
  });
});

describe('technical data', () => {
  it('derives only fixed screen labels from route IDs', () => {
    expect(feedbackScreenForRouteId('/auth/reset-password/$token')).toBe(
      'auth'
    );
    expect(feedbackScreenForRouteId('/events/$eventId/settings')).toBe(
      'events'
    );
    expect(feedbackScreenForRouteId('/')).toBe('home');
    expect(feedbackScreenForRouteId('/unrecognized')).toBe('other');
    expect(feedbackScreenForRouteId(undefined)).toBe('other');
  });

  afterEach(() => vi.unstubAllGlobals());

  it('collects only the allowed fields', () => {
    vi.stubGlobal('__APP_VERSION__', '1.2.3');
    const data = collectTechnicalData({
      route: 'events',
      locale: 'cs',
      theme: 'dark',
    });
    expect(Object.keys(data).sort()).toEqual(
      ['appVersion', 'locale', 'route', 'theme', 'userAgent', 'viewport'].sort()
    );
    expect(data.route).toBe('events');
    expect(data.appVersion).toBe('1.2.3');
    expect(data.theme).toBe('dark');
    expect(data.viewport?.width).toBe(window.innerWidth);
  });

  it('omits an unknown theme and a missing app version', () => {
    const data = collectTechnicalData({
      route: 'home',
      locale: 'en',
      theme: 'sepia',
    });
    expect(data.theme).toBeUndefined();
    expect(data.appVersion).toBeUndefined();
    vi.stubGlobal('__APP_VERSION__', '2.0.0');
    expect(appVersion()).toBe('2.0.0');
  });
});

describe('validation', () => {
  it('maps schema failures to translation keys', () => {
    expect(validateFeedbackField('title', '')).toBe('Required');
    expect(validateFeedbackField('title', '  ab ')).toBe('TooShort');
    expect(validateFeedbackField('title', 'x'.repeat(121))).toBe('TooLong');
    expect(validateFeedbackField('title', 'Fine title')).toBeUndefined();
    expect(validateFeedbackField('message', 'short')).toBe('TooShort');
    expect(validateFeedbackField('email', 'nope')).toBe('InvalidEmail');
    expect(validateFeedbackField('email', 'a@b.cz')).toBeUndefined();
    expect(validateFeedbackField('consent', false)).toBe('ConsentRequired');
    expect(validateFeedbackField('consent', true)).toBeUndefined();
    expect(validateFeedbackField('title', 42)).toBe('Required');
  });

  it('exposes the limits for messages', () => {
    expect(fieldErrorParams('title')).toEqual({ min: 3, max: 120 });
    expect(fieldErrorParams('message')).toEqual({ min: 10, max: 4000 });
    expect(fieldErrorParams('email')).toEqual({ max: 254 });
    expect(fieldErrorParams('consent')).toEqual({});
  });
});

describe('format', () => {
  it('formats due dates in UTC', () => {
    expect(formatMilestoneDate('2026-12-15T23:30:00Z', 'en-GB')).toBe(
      '15/12/2026'
    );
  });

  it('formats relative time across units', () => {
    const now = new Date('2026-12-05T12:00:00Z');
    expect(formatRelativeTime('2026-12-05T11:59:50Z', now, 'en')).toMatch(
      /now|0 sec/
    );
    expect(formatRelativeTime('2026-12-05T11:48:00Z', now, 'en')).toMatch(
      /12 min/
    );
    expect(formatRelativeTime('2026-12-05T09:00:00Z', now, 'en')).toMatch(
      /3 hr/
    );
    expect(formatRelativeTime('2026-12-02T12:00:00Z', now, 'en')).toMatch(
      /3 days/
    );
  });

  it('only accepts http(s) links', () => {
    expect(safeHttpUrl('https://github.com/x')).toBe('https://github.com/x');
    expect(safeHttpUrl('javascript:alert(1)')).toBeNull();
    expect(safeHttpUrl('not a url')).toBeNull();
  });
});

describe('canvas tools', () => {
  const ctx = () => {
    const calls: string[] = [];
    const state: Record<string, unknown> = {};
    return {
      calls,
      state,
      fillRect: (...args: number[]) => calls.push(`fill:${args.join(',')}`),
      strokeRect: (...args: number[]) => calls.push(`stroke:${args.join(',')}`),
      save: () => calls.push('save'),
      restore: () => calls.push('restore'),
      set fillStyle(v: string) {
        state.fillStyle = v;
      },
      set strokeStyle(v: string) {
        state.strokeStyle = v;
      },
      set lineWidth(v: number) {
        state.lineWidth = v;
      },
      set globalAlpha(v: number) {
        state.globalAlpha = v;
      },
    };
  };

  it('maps client points into clamped canvas space', () => {
    const bounds = { left: 10, top: 20, width: 100, height: 50 };
    expect(toCanvasPoint(60, 45, bounds, { width: 200, height: 100 })).toEqual({
      x: 100,
      y: 50,
    });
    expect(
      toCanvasPoint(-500, 900, bounds, { width: 200, height: 100 })
    ).toEqual({ x: 0, y: 100 });
    expect(
      toCanvasPoint(
        5,
        5,
        { left: 0, top: 0, width: 0, height: 0 },
        {
          width: 10,
          height: 10,
        }
      )
    ).toEqual({ x: 5, y: 5 });
  });

  it('normalizes rectangles regardless of drag direction', () => {
    const rect = normalizeRect({ x: 50, y: 40 }, { x: 10, y: 10 });
    expect(rect).toEqual({ x: 10, y: 10, width: 40, height: 30 });
    expect(isMeaningfulRect(rect)).toBe(true);
    expect(isMeaningfulRect({ x: 0, y: 0, width: 2, height: 90 })).toBe(false);
  });

  it('cover paints an opaque black fill', () => {
    const c = ctx();
    drawCover(c as never, { x: 1, y: 2, width: 3, height: 4 });
    expect(c.calls).toContain('fill:1,2,3,4');
    expect(c.state.globalAlpha).toBe(1);
    expect(c.state.fillStyle).toBe('#000000');
  });

  it('highlight outlines and scales the line width', () => {
    const c = ctx();
    drawHighlight(c as never, { x: 1, y: 2, width: 3, height: 4 }, 3000);
    expect(c.calls).toContain('stroke:1,2,3,4');
    expect(c.state.lineWidth).toBe(10);
    const small = ctx();
    drawTool(
      small as never,
      'highlight',
      { x: 0, y: 0, width: 9, height: 9 },
      100
    );
    expect(small.state.lineWidth).toBe(3);
    const cover = ctx();
    drawTool(cover as never, 'cover', { x: 0, y: 0, width: 9, height: 9 }, 100);
    expect(cover.calls.some(call => call.startsWith('fill'))).toBe(true);
  });

  it('scales large captures down only', () => {
    expect(fitWithin(1000, 500)).toEqual({ width: 1000, height: 500 });
    expect(fitWithin(5120, 2560)).toEqual({ width: 2560, height: 1280 });
  });
});
