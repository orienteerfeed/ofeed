/**
 * @repo/event-core — runtime-independent domain logic for organizer workflows.
 *
 * Must not import React, Prisma, HTTP, browser or Node-only APIs so the same
 * code runs in OFeed Web (browser, offline), the server and OFeed Edge/Desk.
 */
export const EVENT_CORE_VERSION = '0.1.0';

export * from './rules/index.js';
export * from './permissions/index.js';
export * from './sync/index.js';
export * from './external-sync/index.js';
export * from './data-source/index.js';
export * from './startlist/index.js';
export * from './timing/index.js';
export * from './sportident/index.js';
export * from './iof-xml/index.js';
