// SPEC-084: the parents page is three files: the page (www/admin.html, build/admin.html), its code (www/parents.mjs) and the
// owner's cards (www/owner-admin.html, loaded only for the owner's account). The tests read them put back together as one
// page: the code in the module script's place and the owner's cards inside Owner admin.
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
const read = p => fs.readFileSync(path.join(root, p), 'utf8');
export function portalPage(dir = 'www') {
  const page = read(dir + '/admin.html'), code = read('www/parents.mjs'), owner = read('www/owner-admin.html');
  return page
    .replace('<script type="module" src="/parents.mjs"></script>', () => '<script type="module">\n' + code + '\n</script>')
    .replace(/(<section id="partOwner"[^>]*>)/, m => m + owner);
}
