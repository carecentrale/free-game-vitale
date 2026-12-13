// ---- Google's own sign-in button (Nick's report of 13 Dec 2026) ----
// Google's sign-in page named our database's address ("to continue to rsrmuruskjtnxqmzvmnl.supabase.co"), because the
// old way sent the grown-up to Google and back through the database's own address. Google's own button (Google Identity
// Services) opens Google's window over this page instead, so Google names the page the grown-up is on: dreneric.com.
// Google hands back a signed token and the database checks it (signInWithIdToken), the same check the Android app uses.
// Nothing new is asked or kept: the same Google account, the same sign-in. Google's script is loaded only after a
// grown-up taps "Continue with Google", never when a page opens. If it cannot load, the old way still works.
export const GOOGLE_WEB_CLIENT_ID = '623215450354-cholpl0n7un4aqsbko0djcsfikv3igov.apps.googleusercontent.com';
export const GSI_SRC = 'https://accounts.google.com/gsi/client';

let gsiLoad = null;   // one load per page, reused by every later tap
function loadGsi() {
  if (window.google && window.google.accounts && window.google.accounts.id) return Promise.resolve(true);
  if (!gsiLoad) gsiLoad = new Promise(done => {
    const s = document.createElement('script');
    s.src = GSI_SRC; s.async = true;
    const t = setTimeout(() => done(false), 10000);
    s.onload = () => { clearTimeout(t); done(!!(window.google && window.google.accounts && window.google.accounts.id)); };
    s.onerror = () => { clearTimeout(t); gsiLoad = null; done(false); };
    document.head.appendChild(s);
  });
  return gsiLoad;
}

// A new nonce for every sign-in: Google gets its SHA-256 (hex), the database gets the raw one and compares.
export async function nonces() {
  const raw = Array.from(crypto.getRandomValues(new Uint8Array(24)), b => b.toString(16).padStart(2, '0')).join('');
  const sum = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(raw));
  return { raw, hashed: Array.from(new Uint8Array(sum), b => b.toString(16).padStart(2, '0')).join('') };
}

// Where to go once signed in: the same address the old way came back to, so every page's own "back from Google" step
// (pay, money step, sign-up) runs as before. Same page and hash: a reload.
function goBack(back) {
  const u = new URL(back, location.href);
  if (u.href === location.href) location.reload(); else location.assign(u.href);
}

// googleSignIn(sb, back, rec): shows a small box with Google's button. Answers { error } when Google sign-in cannot be
// used, { closed: true } when the grown-up closes the box; on success the page moves on to `back` and never answers.
// rec(outcome) records the outcome (parent_signin, words only).
export async function googleSignIn(sb, back, rec = () => {}) {
  const ok = await loadGsi();
  if (!ok) {   // blocked or offline: the old way (Google's page, then back here)
    rec('google fallback');
    return sb.auth.signInWithOAuth({ provider: 'google', options: { redirectTo: back } });
  }
  const n = await nonces();
  return new Promise(done => {
    const bg = document.createElement('div');
    bg.id = 'googleBox';
    bg.style.cssText = 'position:fixed;inset:0;background:rgba(0,0,0,.45);display:flex;align-items:center;justify-content:center;z-index:1000;padding:16px;box-sizing:border-box';
    bg.innerHTML = '<div class="card" role="dialog" aria-modal="true" aria-label="Sign in with Google" style="position:relative;max-width:400px;width:100%;margin:0;text-align:center">' +
      '<button type="button" data-g="close" aria-label="Close" class="secondary" style="position:absolute;top:8px;right:8px;width:40px;height:40px;padding:0;border-radius:50%">&#10005;</button>' +
      '<p style="margin:8px 44px 14px">Sign in with your Google account.</p><div data-g="btn" style="display:flex;justify-content:center;min-height:44px"></div>' +
      '<p data-g="msg" class="muted" style="min-height:1.2em;margin:12px 0 0"></p></div>';
    let over = false;
    const key = e => { if (e.key === 'Escape') { e.preventDefault(); end({ closed: true }); } };
    const end = v => { if (over) return; over = true; bg.remove(); document.removeEventListener('keydown', key, true); if (v.closed) rec('google closed'); done(v); };
    bg.addEventListener('click', e => { if (e.target === bg || e.target.closest('[data-g="close"]')) end({ closed: true }); });
    document.addEventListener('keydown', key, true);
    document.body.appendChild(bg);
    const msg = bg.querySelector('[data-g="msg"]');
    try {
      google.accounts.id.initialize({
        client_id: GOOGLE_WEB_CLIENT_ID, nonce: n.hashed, ux_mode: 'popup', context: 'signin', auto_select: false, itp_support: true,
        callback: async resp => {
          if (over || !resp || !resp.credential) return;
          msg.textContent = 'Signing in...';
          const { error } = await sb.auth.signInWithIdToken({ provider: 'google', token: resp.credential, nonce: n.raw });
          if (error) { rec('google refused'); end({ error }); return; }
          rec('google button');
          over = true; document.removeEventListener('keydown', key, true);
          goBack(back);
        }
      });
      const w = Math.min(320, Math.max(200, bg.querySelector('.card').clientWidth - 40));
      google.accounts.id.renderButton(bg.querySelector('[data-g="btn"]'), { type: 'standard', theme: 'outline', size: 'large', text: 'continue_with', shape: 'pill', width: w });
    } catch (e) { rec('google fallback'); end({ error: e }); }
  });
}
// ---- end of Google's own sign-in button ----
