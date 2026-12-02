// dreneric.com/api/report-sync: moves error reports kept by the backup into the database (0.6.144). Run once a day by
// Vercel (vercel.json "crons") and by the admin page's "Move them in now". GET ?count=1 only counts what waits.
// Anyone may call it: it can only move kept reports into the error table, never read them out.
import { list, get, del } from '@vercel/blob';
import { syncBackups, PREFIX } from './_report-logic.mjs';

const readBlob = async pathname => {
  const r = await get(pathname, { access: 'private', useCache: false });
  if (!r) return '';
  return await new Response(r.stream).text();
};

export default async function handler(req, res) {
  const headers = { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' };
  try {
    if (new URL(req.url, 'https://dreneric.com').searchParams.get('count')) {
      const { blobs } = await list({ prefix: PREFIX, limit: 1000 });
      res.writeHead(200, headers);
      return res.end(JSON.stringify({ waiting: blobs.length }));
    }
    const out = await syncBackups({
      fetch,
      listBlobs: async (prefix, limit) => (await list({ prefix, limit })).blobs,
      readBlob,
      delBlob: pathname => del(pathname),
    });
    res.writeHead(200, headers);
    res.end(JSON.stringify(out));
  } catch (e) {
    res.writeHead(500, headers);
    res.end(JSON.stringify({ error: String(e && e.message || e).slice(0, 200) }));
  }
}
