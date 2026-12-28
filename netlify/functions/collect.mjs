import { getStore } from '@netlify/blobs';
import { handleCollect } from '../../lib/collect.mjs';
export default (request) => handleCollect(request, getStore('vitals'));
export const config = { path: '/api/collect', rateLimit: { windowLimit: 60, windowSize: 60, aggregateBy: ['ip', 'domain'] } };
