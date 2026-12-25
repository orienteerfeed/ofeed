import { createRouter } from '../../lib/create-app.js';
import { logger } from '../../lib/logging.js';
import { NotFoundError } from '../../exceptions/index.js';
import { isAuthzError } from '../../utils/authz.js';
import { error } from '../../utils/responseApi.js';
import { exportIofDocument, isIofExportDocument } from './iof-export.service.js';

/** Streams UTF-8 chunks; an error after the headers aborts the response. */
export function toByteStream(chunks: Iterable<string>, context: Record<string, unknown>) {
  const encoder = new TextEncoder();
  const iterator = chunks[Symbol.iterator]();
  return new ReadableStream<Uint8Array>({
    pull(controller) {
      try {
        const next = iterator.next();
        if (next.done) controller.close();
        else controller.enqueue(encoder.encode(next.value));
      } catch (cause) {
        logger.error('IOF XML export failed while streaming', { ...context, error: cause });
        controller.error(cause);
      }
    },
    cancel() {
      iterator.return?.();
    },
  });
}

const router = createRouter();

// GET /rest/v1/events/{eventId}/exports/iof/{document}.xml (ADR 0023).
router.get('/:eventId/exports/iof/:file', async (c) => {
  c.header('Cache-Control', 'private, no-store');
  const eventId = c.req.param('eventId');
  const document = c.req.param('file').replace(/\.xml$/i, '');
  if (!isIofExportDocument(document)) {
    return c.json(error('Unknown IOF XML export document', 404), 404);
  }
  try {
    const file = await exportIofDocument(c.get('prisma'), c.get('authContext'), eventId, document);
    c.header('Content-Type', 'application/xml; charset=utf-8');
    c.header('Content-Disposition', `attachment; filename="${file.filename}"`);
    c.header('X-Content-Type-Options', 'nosniff');
    return c.body(toByteStream(file.chunks, { action: 'iof-xml-export', eventId, document }));
  } catch (cause) {
    if (isAuthzError(cause)) {
      const status = cause.statusCode === 404 ? 404 : cause.statusCode === 403 ? 403 : 401;
      return c.json(error(cause.message, status), status);
    }
    if (cause instanceof NotFoundError) return c.json(error(cause.message, 404), 404);
    throw cause;
  }
});

export default router;
