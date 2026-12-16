import { createRouter } from '../../lib/create-app.js';
import { requireAuth } from '../../middlewares/require-jwt.js';

import punchRoutes from '../punch/punch.routes.js';
import courseDefinitionRoutes from '../course/course-definition.routes.js';
import entrySettlementRoutes from '../entry/entry-settlement.routes.js';
import entryPaymentRoutes from '../entry/entry-payment.routes.js';
import iofExportRoutes from '../iof-export/iof-export.routes.js';
import { eventBankTransactionRoutes } from '../bank/bank.routes.js';

import publicEventRoutes from './event.public.routes.js';
import secureEventRoutes from './event.secure.routes.js';

import liveStatusRoutes from '../live-status/live-status.routes.js';

const router = createRouter();
router.route('/', liveStatusRoutes);

// Event routes
// Unsecure public routes
router.route('/', publicEventRoutes);
router.route('/', entrySettlementRoutes);

// Verify user authentication
router.use('*', requireAuth);
// Secure routes (behind authentication)
router.route('/', secureEventRoutes);
router.route('/', punchRoutes);
router.route('/', courseDefinitionRoutes);
router.route('/', entryPaymentRoutes);
router.route('/', iofExportRoutes);
router.route('/', eventBankTransactionRoutes);

export default router;
