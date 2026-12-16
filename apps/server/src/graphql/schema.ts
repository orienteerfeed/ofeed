import '../modules/live-status/live-status.graphql.js';
import '../modules/system-radio/system-radio.graphql.js';
import '../modules/notifications/notifications.graphql.js';
import '../modules/favorites/favorites.graphql.js';
import '../modules/organizer/organizer.graphql.js';
import './scalars/date.scalar.js';
import './scalars/date-time.scalar.js';
import './scalars/constraint-scalars.js';

import '../modules/meos/meos.graphql.js';
import '../modules/country/country.graphql.js';
import '../modules/currency/currency.graphql.js';
import '../modules/class/class.graphql.js';
import '../modules/sport/sport.graphql.js';
import '../modules/team/team.graphql.js';
import '../modules/event/event.graphql.js';
import '../modules/event/event-settlement.graphql.js';
import '../modules/event/event-services.graphql.js';
import '../modules/event/event-payment-methods.graphql.js';
import '../modules/event/event-rental-cards.graphql.js';
import '../modules/user/user.graphql.js';
import '../modules/split/split.graphql.js';
import '../modules/competitor/competitor.graphql.js';
import '../modules/changelog/changelog.graphql.js';
import '../modules/system-message/system-message.graphql.js';
import '../modules/start-list/start-list.graphql.js';
import '../modules/event-report/event-report.graphql.js';
import '../modules/event-integration/event-integration.graphql.js';
import '../modules/event-overview/event-overview.graphql.js';
import '../modules/operations/office.graphql.js';
import '../modules/start-slot-vacancy/start-slot-vacancy.graphql.js';
import '../modules/course/course.graphql.js';
import '../modules/course/course-editor.graphql.js';
import '../modules/entry/entry.graphql.js';
import '../modules/entry/promo-code.graphql.js';

import { builder } from './builder.js';

export const schema = builder.toSchema({ sortSchema: false });
