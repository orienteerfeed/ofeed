import { describe, expect, it } from 'vitest';
import { FEEDBACK_LIMITS } from '@repo/shared';

import { sanitizeAttachmentFilename, sniffAttachmentType } from '../feedback.sniff.js';

const bytes = (...values: number[]) => new Uint8Array(values);
const text = (value: string) => new TextEncoder().encode(value);

describe('sniffAttachmentType', () => {
  it('detects allowed types by magic bytes', () => {
    expect(sniffAttachmentType(bytes(0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0))).toBe(
      'image/png',
    );
    expect(sniffAttachmentType(bytes(0xff, 0xd8, 0xff, 0xe0))).toBe('image/jpeg');
    expect(sniffAttachmentType(text('GIF89a....'))).toBe('image/gif');
    expect(sniffAttachmentType(text('GIF87a....'))).toBe('image/gif');
    expect(sniffAttachmentType(text('RIFF\u0001\u0002\u0003\u0004WEBPVP8 '))).toBe('image/webp');
    expect(sniffAttachmentType(text('%PDF-1.7\n'))).toBe('application/pdf');
    expect(sniffAttachmentType(text('2026-01-01 error: boom\nline 2'))).toBe('text/plain');
    expect(sniffAttachmentType(text('Příliš žluťoučký kůň'))).toBe('text/plain');
  });

  it('rejects renamed executables, archives, SVG and HTML', () => {
    expect(sniffAttachmentType(bytes(0x4d, 0x5a, 0x90, 0x00, 0x03))).toBeNull(); // PE
    expect(sniffAttachmentType(bytes(0x7f, 0x45, 0x4c, 0x46, 0x02, 0x01, 0x01, 0x00))).toBeNull(); // ELF
    expect(sniffAttachmentType(bytes(0x50, 0x4b, 0x03, 0x04, 0x14))).toBeNull(); // zip/docx
    expect(sniffAttachmentType(text('<svg xmlns="http://www.w3.org/2000/svg"></svg>'))).toBeNull();
    expect(sniffAttachmentType(text('  <?xml version="1.0"?><svg/>'))).toBeNull();
    expect(sniffAttachmentType(text('<!DOCTYPE html><script>alert(1)</script>'))).toBeNull();
  });

  it('rejects empty, NUL-containing and invalid UTF-8 content', () => {
    expect(sniffAttachmentType(new Uint8Array(0))).toBeNull();
    expect(sniffAttachmentType(bytes(0x68, 0x69, 0x00, 0x21))).toBeNull();
    expect(sniffAttachmentType(bytes(0xc3, 0x28, 0x41))).toBeNull();
  });

  it('does not accept a RIFF container that is not WEBP', () => {
    expect(sniffAttachmentType(text('RIFF\u0000\u0000\u0000\u0000WAVEfmt '))).toBeNull();
  });
});

describe('sanitizeAttachmentFilename', () => {
  it('keeps the basename only and derives the extension from the detected type', () => {
    expect(sanitizeAttachmentFilename('../../etc/passwd.exe', 'image/png', 0)).toBe('passwd.png');
    expect(sanitizeAttachmentFilename('C:\\Users\\me\\shot.svg', 'image/jpeg', 0)).toBe('shot.jpg');
    expect(sanitizeAttachmentFilename('log.html', 'text/plain', 0)).toBe('log.txt');
  });

  it('strips control and bidi characters and reserved characters', () => {
    const name = sanitizeAttachmentFilename('a\u0000b\u202ec<d>:"|?*.png', 'image/png', 0);
    expect(name).toBe('abcd.png');
    expect(name).not.toMatch(/[\u0000-\u001f\u202e]/);
  });

  it('falls back to a generated name and bounds the length', () => {
    expect(sanitizeAttachmentFilename('..', 'application/pdf', 2)).toBe('attachment-3.pdf');
    expect(sanitizeAttachmentFilename('', 'image/gif', 0)).toBe('attachment-1.gif');
    const long = sanitizeAttachmentFilename(`${'x'.repeat(500)}.png`, 'image/png', 0);
    expect(long.length).toBe(FEEDBACK_LIMITS.filenameMax);
    expect(long.endsWith('.png')).toBe(true);
  });
});
