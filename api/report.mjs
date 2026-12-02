// dreneric.com/api/report: the backup for the game's error reports (0.6.144). The rules are in _report-logic.mjs.
import { put } from '@vercel/blob';
import { handleReport } from './_report-logic.mjs';

export default async function handler(req, res) {
  const body = await new Promise(resolve => {
    let s = '';
    req.setEncoding('utf8');
    req.on('data', c => { s += c; if (s.length > 8000) req.destroy(); });
    req.on('end', () => resolve(s));
    req.on('error', () => resolve(''));
  });
  const out = await handleReport({ method: req.method, origin: req.headers.origin || '', body }, {
    fetch,
    putBlob: (pathname, text) => put(pathname, text, { access: 'private', contentType: 'application/json', addRandomSuffix: false, allowOverwrite: true }),
  });
  res.writeHead(out.status, { 'Content-Type': 'text/plain', ...out.headers });
  res.end(out.body);
}
