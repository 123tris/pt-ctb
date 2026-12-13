// GET /api/tournaments: the tournaments, and what waits for the visitor. POST: make a draft (see tournaments/api.js).
import { create, list } from '../../../tournaments/api.js';

export const onRequestGet = ({ request, env }) => list(request, env);
export const onRequestPost = ({ request, env }) => create(request, env);
