// GET /api/challenges: the community challenges, running ones first. POST: make one (see challenges/api.js).
import { create, list } from '../../../challenges/api.js';

export const onRequestGet = ({ request, env }) => list(request, env);
export const onRequestPost = ({ request, env }) => create(request, env);
