import { plural } from '../plural';

/** Words used by the functions in utils/: dates, units, statuses and types. */
export const labelTexts = {
  timeMark: ':',
  months: ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'],
  monthsLong: [
    'January',
    'February',
    'March',
    'April',
    'May',
    'June',
    'July',
    'August',
    'September',
    'October',
    'November',
    'December',
  ],
  decimalMark: '.',
  thousandsMark: ',',

  lots: (n) => plural(n, 'lot'),
  shares: (n) => plural(n, 'share'),
  duration: (hours, minutes) =>
    [hours > 0 ? plural(hours, 'hour') : null, minutes > 0 || hours === 0 ? plural(minutes, 'minute') : null]
      .filter(Boolean)
      .join(' '),

  orderStatus: {
    QUEUED: 'Queued',
    PENDING_ACK: 'Awaiting confirmation',
    WORKING: 'Working',
    PARTIALLY_FILLED: 'Partly filled',
    FILLED: 'Filled',
    CANCELED: 'Cancelled',
    REJECTED: 'Rejected',
    EXPIRED: 'Expired',
    UNKNOWN: 'Result not certain yet',
  },
  orderStatusUnrecognized: 'Status not known yet',
  chartPeriods: { '1M': '1 mo', '3M': '3 mo', '6M': '6 mo', '1Y': '1 yr', H1: '1 hr', H3: '3 hr', S1: '1 session' },
  tradingStatus: { TRADING: 'Trading', HALTED: 'Halted', SUSPENDED: 'Suspended', CLOSED: 'Market closed' },
  researchTypes: {
    TRADING_IDEA: 'Trading idea',
    MARKET_BRIEF: 'Market brief',
    COMPANY: 'Company',
    SECTOR: 'Sector',
    DISCLOSURE: 'Disclosure',
    EDUCATION: 'Education',
  },
  reportReasons: {
    spam: 'Spam or advertising',
    profit: 'Promises a sure profit',
    abuse: 'Personal attack',
    privacy: 'Shares personal data',
    misleading: 'Misleading information',
    manipulation: 'Urges others to pump a stock',
    insider: 'Suspected insider information',
    impersonation: 'Impersonation',
  },
};
