// POST /api/top10/admin/pay: queue the submitted ballots' payouts that might pay more, for admins (see top10/api.js).
import { adminPay } from '../../../../top10/api.js';

export const onRequestPost = ({ request, env }) => adminPay(request, env);
