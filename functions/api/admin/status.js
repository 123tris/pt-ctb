// GET /api/admin/status: the owner's status page's figures (/admin?tab=status), admins only (see status/api.js).
import { adminStatus } from '../../../status/api.js';

export const onRequestGet = ({ request, env }) => adminStatus(request, env);
