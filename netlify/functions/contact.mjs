import { handleContact } from '../../lib/contact.mjs';
export default (request) => handleContact(request, process.env);
export const config = { path: '/api/contact', rateLimit: { windowLimit: 5, windowSize: 60, aggregateBy: ['ip', 'domain'] } };
