import { getStore } from '@netlify/blobs';
import { checkP95, yesterday } from '../../lib/collect.mjs';
export default async () => { await checkP95(getStore('vitals'), yesterday(), process.env); return new Response('ok'); };
export const config = { schedule: '@daily' };
