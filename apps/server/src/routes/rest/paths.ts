import {
  BANK_CONNECTION_OPENAPI,
  BANK_TRANSACTION_OPENAPI,
} from '../../modules/bank/bank.openapi.js';
import { DEVICES_OPENAPI } from '../../modules/devices/devices.openapi.js';
import { ADMIN_OPENAPI } from '../../modules/admin/admin.openapi.js';
import { AUTH_OPENAPI } from '../../modules/auth/auth.openapi.js';
import { EVENT_OPENAPI } from '../../modules/event/event.openapi.js';
import { FEEDBACK_OPENAPI, ROADMAP_OPENAPI } from '../../modules/feedback/feedback.openapi.js';
import { MAP_OPENAPI } from '../../modules/map/map.openapi.js';
import { MEOS_OPENAPI } from '../../modules/meos/meos.openapi.js';
import { EXTERNAL_SYNC_OPENAPI } from '../../modules/external-sync/external-sync.openapi.js';
import { OPERATIONS_OPENAPI } from '../../modules/operations/operations.openapi.js';
import { REGISTRATION_OPENAPI } from '../../modules/registration/registration.openapi.js';
import { UPLOAD_OPENAPI } from '../../modules/upload/upload.openapi.js';
import { USER_OPENAPI } from '../../modules/user/user.openapi.js';

export const REST_ROUTE_PATHS = {
  admin: ADMIN_OPENAPI.basePath,
  auth: AUTH_OPENAPI.basePath,
  bankConnections: BANK_CONNECTION_OPENAPI.basePath,
  bankTransactions: BANK_TRANSACTION_OPENAPI.basePath,
  devices: DEVICES_OPENAPI.basePath,
  events: EVENT_OPENAPI.basePath,
  feedback: FEEDBACK_OPENAPI.basePath,
  roadmap: ROADMAP_OPENAPI.basePath,
  map: MAP_OPENAPI.basePath,
  meos: MEOS_OPENAPI.basePath,
  operations: OPERATIONS_OPENAPI.basePath,
  externalSync: EXTERNAL_SYNC_OPENAPI.basePath,
  registration: REGISTRATION_OPENAPI.basePath,
  upload: UPLOAD_OPENAPI.basePath,
  myEvents: USER_OPENAPI.basePath,
} as const;
