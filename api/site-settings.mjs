// dreneric.com/api/site-settings (SPEC-102): the website's "Website and search" switches, read from the database's
// site_public() and kept 5 minutes by Vercel's CDN. Public by design; nothing about any visitor is read or kept.
import { readSettings, CACHE_HEADER } from './_site-logic.mjs';

export default async function handler(req, res) {
  const s = await readSettings(fetch);
  res.writeHead(200, { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': CACHE_HEADER, 'X-Robots-Tag': 'noindex' });
  res.end(JSON.stringify(s));
}
