// The game's txt() (SPEC-117 step 2b, 0.6.265) for tests that run a block of the game on its own: English, values put in.
// Importing this file also makes it a global, for blocks run with new Function; vm contexts list it (vm.createContext({ txt, ... })).
export const txt = (s, vals) => vals ? s.replace(/\{(\d+)\}/g, (m, i) => i < vals.length ? String(vals[i]) : m) : s;
export const txtG = txt;
export const txtK = txt;
globalThis.txt = txt;
globalThis.txtG = txtG;
globalThis.txtK = txtK;
