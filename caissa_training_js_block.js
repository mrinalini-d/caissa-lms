/**
 * Caissa Coach Training — NocoBase Custom JS Block
 *
 * Reuses the existing Caissa LMS backend (Next.js + Supabase on Vercel).
 * Identity comes from NocoBase's logged-in user; admin visibility from its role.
 *
 * SETUP
 *   1. BLOCK_SECRET must match CAISSA_BLOCK_SECRET on Vercel.
 *   2. getCurrentUser() uses NocoBase's auth:check action.
 *   3. API_BASE points at the caissa-lms Vercel deployment.
 */

ctx.element.innerHTML = '';

// ============================================================================
// CONFIG
// ============================================================================

const API_BASE = 'https://caissa-lms-lyart.vercel.app/api/block';
const BLOCK_SECRET = 'ed58d73682a25f37b009242885217289da97bb810f0f3097';
const ADMIN_ROLE_NAMES = ['admin', 'root'];
const REQUEST_TIMEOUT_MS = 25000;   // Vercel cold starts can take a few seconds
const GET_RETRIES = 2;              // extra attempts for idempotent reads only

// Full access: coaches with MORE than this many held sessions in
// cc_webinar_details (coach_name = NocoBase username, was_held = true,
// webinar_date <= today IST) get every module unlocked.
// New coaches keep the sequential quiz-gated unlock.
const FULL_ACCESS_MIN_SESSIONS = 10;
const SESSIONS_DATA_SOURCE = 'circlechess';

const state = {
  view: 'training',          // 'training' | 'module' | 'admin'
  activeModuleId: null,
  currentUser: null,
  curriculum: null,
  curriculumError: null,
  moduleData: null,
  moduleError: null,
  adminTab: 'content',       // 'content' | 'activity'
  adminChapters: null,
  adminModules: null,
  adminQuestions: null,
  adminActivity: null,
  adminError: null,
  adminSelChapter: null,
  adminSelModule: null,
  activitySearch: '',
  quizAnswers: {},
};

// ============================================================================
// ICONS — Lucide-style inline SVGs (stroke = currentColor)
// ============================================================================

const svg = (d, size = 16, sw = 2) =>
  `<svg viewBox="0 0 24 24" width="${size}" height="${size}" fill="none" stroke="currentColor" stroke-width="${sw}" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${d}</svg>`;

const ICONS = {
  lock:       (s = 14) => svg('<rect x="4" y="11" width="16" height="10" rx="2"/><path d="M8 11V7a4 4 0 0 1 8 0v4"/>', s),
  check:      (s = 14) => svg('<path d="M20 6 9 17l-5-5"/>', s, 2.6),
  checkCircle:(s = 16) => svg('<circle cx="12" cy="12" r="9"/><path d="m8.5 12.5 2.3 2.3L16 9.8"/>', s),
  x:          (s = 14) => svg('<path d="M18 6 6 18M6 6l12 12"/>', s, 2.4),
  play:       (s = 14) => `<svg viewBox="0 0 24 24" width="${s}" height="${s}" fill="currentColor" aria-hidden="true"><path d="M8 5.5v13a1 1 0 0 0 1.5.86l10.5-6.5a1 1 0 0 0 0-1.72L9.5 4.64A1 1 0 0 0 8 5.5Z"/></svg>`,
  pause:      (s = 14) => `<svg viewBox="0 0 24 24" width="${s}" height="${s}" fill="currentColor" aria-hidden="true"><rect x="6" y="5" width="4" height="14" rx="1"/><rect x="14" y="5" width="4" height="14" rx="1"/></svg>`,
  maximize:   (s = 14) => svg('<path d="M8 3H5a2 2 0 0 0-2 2v3M21 8V5a2 2 0 0 0-2-2h-3M3 16v3a2 2 0 0 0 2 2h3M16 21h3a2 2 0 0 0 2-2v-3"/>', s),
  minimize:   (s = 14) => svg('<path d="M8 3v3a2 2 0 0 1-2 2H3M21 8h-3a2 2 0 0 1-2-2V3M3 16h3a2 2 0 0 1 2 2v3M16 21v-3a2 2 0 0 1 2-2h3"/>', s),
  clock:      (s = 14) => svg('<circle cx="12" cy="12" r="9"/><path d="M12 7v5l3 2"/>', s),
  info:       (s = 14) => svg('<circle cx="12" cy="12" r="9"/><path d="M12 16v-4M12 8h.01"/>', s),
  alert:      (s = 16) => svg('<path d="m10.3 3.9-8.2 14A2 2 0 0 0 3.8 21h16.4a2 2 0 0 0 1.7-3.1l-8.2-14a2 2 0 0 0-3.4 0Z"/><path d="M12 9v4M12 17h.01"/>', s),
  wifiOff:    (s = 22) => svg('<path d="M2 2l20 20M8.5 16.5a5 5 0 0 1 7 0M2 8.8a15 15 0 0 1 4.2-2.6M10.7 5.1A15 15 0 0 1 22 8.8M5 12.9a10 10 0 0 1 5.2-2.8M16.9 11.1a10 10 0 0 1 2.1 1.8M12 20h.01"/>', s),
  refresh:    (s = 14) => svg('<path d="M3 12a9 9 0 0 1 15.5-6.3L21 8M21 3v5h-5M21 12a9 9 0 0 1-15.5 6.3L3 16M3 21v-5h5"/>', s),
  arrowLeft:  (s = 16) => svg('<path d="M19 12H5M12 19l-7-7 7-7"/>', s),
  arrowRight: (s = 14) => svg('<path d="M5 12h14M12 5l7 7-7 7"/>', s),
  shield:     (s = 16) => svg('<path d="M12 3 5 6v6c0 4.5 3 7.5 7 9 4-1.5 7-4.5 7-9V6l-7-3Z"/>', s),
  book:       (s = 16) => svg('<path d="M2 4h6a4 4 0 0 1 4 4v13a3 3 0 0 0-3-3H2zM22 4h-6a4 4 0 0 0-4 4v13a3 3 0 0 1 3-3h7z"/>', s),
  users:      (s = 18) => svg('<path d="M16 21v-2a4 4 0 0 0-4-4H6a4 4 0 0 0-4 4v2"/><circle cx="9" cy="7" r="4"/><path d="M22 21v-2a4 4 0 0 0-3-3.9M16 3.1a4 4 0 0 1 0 7.8"/>', s),
  trophy:     (s = 18) => svg('<path d="M6 9H4.5a2.5 2.5 0 0 1 0-5H6M18 9h1.5a2.5 2.5 0 0 0 0-5H18M4 22h16M10 14.7V17c0 .6-.5 1-1 1.2C7.8 18.8 7 20.2 7 22M14 14.7V17c0 .6.5 1 1 1.2 1.2.6 2 2 2 3.8M18 2H6v7a6 6 0 0 0 12 0V2Z"/>', s),
  video:      (s = 18) => svg('<path d="m16 13 5.2 3.5a.5.5 0 0 0 .8-.4V7.9a.5.5 0 0 0-.8-.4L16 11"/><rect x="2" y="6" width="14" height="12" rx="2"/>', s),
  target:     (s = 18) => svg('<circle cx="12" cy="12" r="10"/><circle cx="12" cy="12" r="6"/><circle cx="12" cy="12" r="2"/>', s),
  layers:     (s = 18) => svg('<path d="m12 2 10 5-10 5L2 7l10-5Z"/><path d="m2 17 10 5 10-5M2 12l10 5 10-5"/>', s),
  plus:       (s = 14) => svg('<path d="M12 5v14M5 12h14"/>', s, 2.4),
  trash:      (s = 14) => svg('<path d="M3 6h18M19 6l-1 14a2 2 0 0 1-2 2H8a2 2 0 0 1-2-2L5 6M8 6V4a2 2 0 0 1 2-2h4a2 2 0 0 1 2 2v2"/>', s),
  search:     (s = 14) => svg('<circle cx="11" cy="11" r="7"/><path d="m21 21-4.3-4.3"/>', s),
  listCheck:  (s = 16) => svg('<path d="M11 18H3M11 12H3M11 6H3M15 18l2 2 4-4"/>', s),
  chevronRight:(s = 14) => svg('<path d="m9 18 6-6-6-6"/>', s),
};

// ============================================================================
// STYLES
// ============================================================================

const style = document.createElement('style');
style.textContent = `
  @import url('https://fonts.googleapis.com/css2?family=Inter:wght@400;500;600;700&display=swap');

  .ct-app {
    --bg: #F6F8FB;
    --surface: #FFFFFF;
    --surface-2: #F8FAFC;
    --border: #E5E9F0;
    --border-strong: #D5DCE6;
    --ink: #0F172A;
    --ink-2: #334155;
    --muted: #64748B;
    --faint: #94A3B8;
    --primary: #2563EB;
    --primary-hover: #1D4ED8;
    --primary-soft: #EEF4FF;
    --primary-ring: rgba(37,99,235,.18);
    --success: #15803D;
    --success-soft: #ECFDF3;
    --success-border: #ABEFC6;
    --danger: #B42318;
    --danger-soft: #FEF3F2;
    --danger-border: #FECDCA;
    --warning: #B54708;
    --warning-soft: #FFFAEB;
    --warning-border: #FEDF89;
    --r-sm: 8px;
    --r-md: 10px;
    --r-lg: 14px;
    --shadow-sm: 0 1px 2px rgba(16,24,40,.05);
    --shadow-md: 0 1px 3px rgba(16,24,40,.06), 0 6px 16px -6px rgba(16,24,40,.10);
    --shadow-lg: 0 20px 48px -12px rgba(16,24,40,.25);

    font-family: 'Inter', -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, sans-serif;
    font-size: 14px;
    line-height: 1.5;
    color: var(--ink);
    background: var(--bg);
    padding: 28px 32px 40px;
    border-radius: var(--r-lg);
    -webkit-font-smoothing: antialiased;
    font-feature-settings: 'cv11', 'ss01';
  }
  .ct-app *, .ct-app *::before, .ct-app *::after { box-sizing: border-box; }
  .ct-app h1, .ct-app h2, .ct-app h3, .ct-app h4, .ct-app p { margin: 0; }
  .ct-app button { font-family: inherit; }
  .ct-app svg { flex-shrink: 0; }

  /* ---------- Header ---------- */
  .ct-header { display:flex; align-items:flex-start; justify-content:space-between; gap:24px; margin-bottom:28px; flex-wrap:wrap; }
  .ct-eyebrow { font-size:12px; font-weight:600; letter-spacing:.06em; text-transform:uppercase; color:var(--primary); margin-bottom:6px; }
  .ct-h1 { font-size:24px; font-weight:700; letter-spacing:-.02em; line-height:1.25; }
  .ct-sub { font-size:14px; color:var(--muted); margin-top:6px; }
  .ct-header-right { display:flex; align-items:center; gap:12px; }

  /* ---------- Segmented tabs ---------- */
  .ct-seg { display:inline-flex; gap:4px; padding:4px; background:var(--surface); border:1px solid var(--border); border-radius:var(--r-md); box-shadow:var(--shadow-sm); }
  .ct-seg button { border:0; background:transparent; color:var(--muted); font-size:13px; font-weight:600; padding:8px 14px; border-radius:7px; cursor:pointer; display:inline-flex; align-items:center; gap:8px; transition:background .15s, color .15s; }
  .ct-seg button:hover { color:var(--ink); background:var(--surface-2); }
  .ct-seg button.active { background:var(--ink); color:#fff; }

  /* ---------- Buttons ---------- */
  .ct-btn { border:1px solid transparent; border-radius:var(--r-sm); font-weight:600; font-size:13.5px; line-height:20px; padding:9px 16px; cursor:pointer; display:inline-flex; align-items:center; justify-content:center; gap:8px; transition:background .15s, border-color .15s, box-shadow .15s; white-space:nowrap; }
  .ct-btn:focus-visible { outline:none; box-shadow:0 0 0 4px var(--primary-ring); }
  .ct-btn:disabled { opacity:.5; cursor:not-allowed; }
  .ct-btn-primary { background:var(--primary); color:#fff; box-shadow:var(--shadow-sm); }
  .ct-btn-primary:hover:not(:disabled) { background:var(--primary-hover); }
  .ct-btn-secondary { background:var(--surface); color:var(--ink-2); border-color:var(--border-strong); box-shadow:var(--shadow-sm); }
  .ct-btn-secondary:hover:not(:disabled) { background:var(--surface-2); }
  .ct-btn-danger { background:var(--danger); color:#fff; }
  .ct-btn-sm { padding:6px 12px; font-size:12.5px; }
  .ct-btn-block { width:100%; }
  .ct-link { border:0; background:none; padding:0; color:var(--muted); font-weight:600; font-size:13px; cursor:pointer; display:inline-flex; align-items:center; gap:6px; }
  .ct-link:hover { color:var(--ink); }
  .ct-icon-action { width:30px; height:30px; display:grid; place-items:center; border:0; border-radius:7px; background:transparent; color:var(--faint); cursor:pointer; transition:background .15s, color .15s; }
  .ct-icon-action:hover { background:var(--danger-soft); color:var(--danger); }

  /* ---------- Cards & chips ---------- */
  .ct-card { background:var(--surface); border:1px solid var(--border); border-radius:var(--r-lg); box-shadow:var(--shadow-sm); }
  .ct-chip { display:inline-flex; align-items:center; gap:6px; font-size:12px; font-weight:600; line-height:18px; padding:3px 10px; border-radius:999px; border:1px solid transparent; white-space:nowrap; }
  .ct-chip-success { background:var(--success-soft); color:var(--success); border-color:var(--success-border); }
  .ct-chip-primary { background:var(--primary-soft); color:var(--primary); border-color:#D1E0FF; }
  .ct-chip-neutral { background:var(--surface-2); color:var(--muted); border-color:var(--border); }
  .ct-chip-warning { background:var(--warning-soft); color:var(--warning); border-color:var(--warning-border); }

  /* ---------- Progress ---------- */
  .ct-bar { height:6px; border-radius:99px; background:#EEF1F5; overflow:hidden; }
  .ct-bar > span { display:block; height:100%; border-radius:99px; background:var(--primary); transition:width .4s ease; }
  .ct-bar.is-done > span { background:var(--success); }

  /* ---------- Stats ---------- */
  .ct-stats { display:grid; grid-template-columns:repeat(4, minmax(0,1fr)); gap:16px; margin-bottom:32px; }
  .ct-stat { padding:20px; display:flex; align-items:center; gap:16px; }
  .ct-stat-icon { width:44px; height:44px; border-radius:12px; display:grid; place-items:center; flex-shrink:0; }
  .ct-stat-value { font-size:22px; font-weight:700; letter-spacing:-.02em; line-height:1.2; }
  .ct-stat-label { font-size:13px; color:var(--muted); margin-top:2px; }
  .ct-stat-progress { flex-direction:column; align-items:stretch; justify-content:center; gap:12px; }
  .ct-stat-progress .ct-row { display:flex; justify-content:space-between; align-items:baseline; }

  /* ---------- Chapters & module cards ---------- */
  .ct-chapter { margin-bottom:36px; }
  .ct-chapter-head { display:flex; align-items:center; justify-content:space-between; gap:16px; margin-bottom:16px; padding-bottom:12px; border-bottom:1px solid var(--border); }
  .ct-chapter-head h3 { font-size:17px; font-weight:700; letter-spacing:-.01em; display:flex; align-items:center; gap:10px; }
  .ct-chapter-head h3 .ct-ico { color:var(--primary); display:grid; place-items:center; width:32px; height:32px; border-radius:9px; background:var(--primary-soft); }
  .ct-grid { display:grid; grid-template-columns:repeat(auto-fill, minmax(280px, 1fr)); gap:20px; }

  .ct-course { padding:20px; display:flex; flex-direction:column; gap:12px; cursor:pointer; transition:transform .18s ease, box-shadow .18s ease, border-color .18s ease; outline:none; }
  .ct-course:hover:not(.locked), .ct-course:focus-visible:not(.locked) { transform:translateY(-2px); box-shadow:var(--shadow-md); border-color:var(--border-strong); }
  .ct-course.locked { cursor:not-allowed; background:var(--surface-2); }
  .ct-course.locked .ct-course-title, .ct-course.locked .ct-course-desc { color:var(--faint); }
  .ct-course-top { display:flex; align-items:center; justify-content:space-between; }
  .ct-num { width:36px; height:36px; border-radius:10px; display:grid; place-items:center; font-size:13px; font-weight:700; font-variant-numeric:tabular-nums; }
  .ct-num.completed { background:var(--success-soft); color:var(--success); }
  .ct-num.inprogress { background:var(--primary-soft); color:var(--primary); }
  .ct-num.locked { background:#EEF1F5; color:var(--faint); }
  .ct-course-title { font-size:15px; font-weight:600; line-height:1.4; letter-spacing:-.01em; display:-webkit-box; -webkit-line-clamp:2; -webkit-box-orient:vertical; overflow:hidden; }
  .ct-course-desc { font-size:13px; color:var(--muted); line-height:1.6; flex:1; display:-webkit-box; -webkit-line-clamp:3; -webkit-box-orient:vertical; overflow:hidden; }
  .ct-course-desc strong { color:var(--ink-2); font-weight:600; }
  .ct-course-foot { padding-top:14px; margin-top:4px; border-top:1px solid var(--border); display:flex; flex-direction:column; gap:10px; }
  .ct-course-meta { display:flex; align-items:center; justify-content:space-between; font-size:12.5px; color:var(--muted); }
  .ct-course-meta strong { color:var(--ink-2); font-weight:600; font-variant-numeric:tabular-nums; }
  .ct-course-cta { display:inline-flex; align-items:center; gap:6px; color:var(--primary); font-weight:600; font-size:13px; }
  .ct-note { display:flex; align-items:center; gap:8px; font-size:12.5px; color:var(--muted); }
  .ct-note.warn { color:var(--warning); }

  /* ---------- Module view ---------- */
  .ct-breadcrumb { display:flex; align-items:center; gap:8px; font-size:13px; color:var(--muted); margin-bottom:20px; }
  .ct-breadcrumb .ct-sep { color:var(--faint); }
  .ct-breadcrumb .ct-current { color:var(--ink); font-weight:600; }
  .ct-module-grid { display:grid; grid-template-columns:minmax(0,1fr) 340px; gap:24px; align-items:start; }
  .ct-main { padding:24px; display:flex; flex-direction:column; gap:24px; }
  .ct-module-title { font-size:20px; font-weight:700; letter-spacing:-.02em; line-height:1.3; }
  .ct-module-meta { display:flex; align-items:center; gap:8px; flex-wrap:wrap; margin-top:10px; }
  .ct-section-label { font-size:12px; font-weight:600; text-transform:uppercase; letter-spacing:.06em; color:var(--muted); margin-bottom:10px; }
  .ct-prose { font-size:14px; color:var(--ink-2); line-height:1.7; }
  .ct-prose strong { color:var(--ink); font-weight:600; }

  .ct-video-wrap { position:relative; border-radius:var(--r-md); overflow:hidden; background:#0B1220; box-shadow:var(--shadow-md); }
  .ct-video-wrap video { width:100%; display:block; aspect-ratio:16/9; object-fit:contain; background:#0B1220; }
  .ct-video-wrap.ct-fake-fullscreen { position:fixed; inset:0; z-index:99999; border-radius:0; display:flex; align-items:center; justify-content:center; }
  .ct-video-wrap.ct-fake-fullscreen video { width:100%; height:100%; max-height:100vh; aspect-ratio:auto; }
  .ct-video-controls { position:absolute; left:0; right:0; bottom:0; padding:28px 16px 12px; background:linear-gradient(to top, rgba(2,6,23,.85), rgba(2,6,23,0)); opacity:1; transition:opacity .2s; }
  .ct-video-wrap.playing:not(:hover) .ct-video-controls { opacity:0; }
  .ct-video-controls input[type=range] { width:100%; margin:0 0 10px; accent-color:#fff; height:4px; cursor:pointer; }
  .ct-video-row { display:flex; align-items:center; justify-content:space-between; gap:12px; }
  .ct-video-left { display:flex; align-items:center; gap:12px; }
  .ct-vbtn { background:rgba(255,255,255,.14); border:0; border-radius:8px; width:34px; height:34px; color:#fff; cursor:pointer; display:grid; place-items:center; transition:background .15s; backdrop-filter:blur(4px); }
  .ct-vbtn:hover { background:rgba(255,255,255,.26); }
  .ct-vtime { color:#E2E8F0; font-size:12.5px; font-weight:500; font-variant-numeric:tabular-nums; }
  .ct-lock-overlay { position:absolute; inset:0; background:rgba(2,6,23,.78); display:flex; align-items:center; justify-content:center; gap:10px; color:#fff; font-weight:600; font-size:14px; text-align:center; padding:24px; backdrop-filter:blur(2px); }

  .ct-quiz-cta { display:flex; align-items:center; justify-content:space-between; gap:16px; padding:18px 20px; border-radius:var(--r-md); background:var(--primary-soft); border:1px solid #D1E0FF; }
  .ct-quiz-cta h4 { font-size:15px; font-weight:600; }
  .ct-quiz-cta p { font-size:13px; color:var(--muted); margin-top:2px; }
  .ct-quiz-cta.success { background:var(--success-soft); border-color:var(--success-border); color:var(--success); }
  .ct-quiz-cta.success h4 { color:var(--success); }
  .ct-quiz-cta-left { display:flex; align-items:center; gap:14px; }
  .ct-quiz-cta-icon { width:40px; height:40px; border-radius:10px; background:var(--surface); display:grid; place-items:center; color:var(--primary); flex-shrink:0; box-shadow:var(--shadow-sm); }
  .ct-quiz-cta.success .ct-quiz-cta-icon { color:var(--success); }

  /* Sidebar */
  .ct-side { position:sticky; top:16px; overflow:hidden; }
  .ct-side-head { padding:20px; border-bottom:1px solid var(--border); }
  .ct-side-head h4 { font-size:15px; font-weight:600; margin-bottom:12px; }
  .ct-side-head .ct-row { display:flex; justify-content:space-between; font-size:12.5px; color:var(--muted); margin-bottom:8px; }
  .ct-side-body { max-height:calc(100vh - 220px); overflow-y:auto; padding:8px 0; }
  .ct-side-chapter { padding:14px 20px 8px; font-size:11.5px; font-weight:600; text-transform:uppercase; letter-spacing:.06em; color:var(--faint); }
  .ct-side-mod { display:flex; align-items:center; gap:12px; padding:10px 20px; font-size:13.5px; color:var(--ink-2); border-left:3px solid transparent; transition:background .15s; }
  .ct-side-mod.clickable { cursor:pointer; }
  .ct-side-mod.clickable:hover { background:var(--surface-2); }
  .ct-side-mod.active { background:var(--primary-soft); border-left-color:var(--primary); color:var(--ink); font-weight:600; }
  .ct-side-mod.locked { color:var(--faint); }
  .ct-side-dot { width:24px; height:24px; border-radius:50%; display:grid; place-items:center; font-size:11px; font-weight:700; flex-shrink:0; }
  .ct-side-dot.completed { background:var(--success); color:#fff; }
  .ct-side-dot.inprogress { background:#fff; color:var(--muted); border:1.5px solid var(--border-strong); }
  .ct-side-mod.active .ct-side-dot.inprogress { background:var(--primary); color:#fff; border-color:var(--primary); }
  .ct-side-dot.locked { background:#EEF1F5; color:var(--faint); }
  .ct-side-title { flex:1; min-width:0; overflow:hidden; text-overflow:ellipsis; white-space:nowrap; }

  /* ---------- Modal ---------- */
  .ct-modal-backdrop { position:fixed; inset:0; background:rgba(15,23,42,.5); backdrop-filter:blur(3px); display:flex; align-items:center; justify-content:center; z-index:9999; padding:24px; animation:ctFade .15s ease; font-family:'Inter', -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, sans-serif; }
  .ct-modal { background:var(--surface); border-radius:16px; width:100%; max-width:760px; max-height:88vh; display:flex; flex-direction:column; overflow:hidden; box-shadow:var(--shadow-lg); animation:ctPop .18s ease; }
  .ct-modal.sm { max-width:420px; }
  .ct-modal-head { padding:20px 24px; border-bottom:1px solid var(--border); display:flex; align-items:flex-start; justify-content:space-between; gap:16px; }
  .ct-modal-head h3 { font-size:17px; font-weight:700; letter-spacing:-.01em; }
  .ct-modal-head p { font-size:13px; color:var(--muted); margin-top:4px; }
  .ct-modal-progress { padding:0 24px 16px; border-bottom:1px solid var(--border); }
  .ct-modal-body { padding:24px; overflow-y:auto; flex:1; background:var(--surface-2); }
  .ct-modal-foot { padding:16px 24px; border-top:1px solid var(--border); display:flex; align-items:center; justify-content:space-between; gap:12px; background:var(--surface); }
  .ct-modal-close { width:32px; height:32px; border-radius:8px; border:0; background:transparent; color:var(--muted); display:grid; place-items:center; cursor:pointer; flex-shrink:0; }
  .ct-modal-close:hover { background:var(--surface-2); color:var(--ink); }

  .ct-q { background:var(--surface); border:1px solid var(--border); border-radius:var(--r-md); padding:20px; margin-bottom:16px; }
  .ct-q-head { display:flex; gap:12px; margin-bottom:14px; }
  .ct-q-num { width:26px; height:26px; border-radius:7px; background:var(--surface-2); border:1px solid var(--border); font-size:12px; font-weight:700; display:grid; place-items:center; color:var(--muted); flex-shrink:0; }
  .ct-q-text { font-size:14.5px; font-weight:600; line-height:1.5; padding-top:2px; }
  .ct-options { display:flex; flex-direction:column; gap:8px; }
  .ct-option { position:relative; display:flex; align-items:center; gap:12px; padding:12px 14px; border-radius:var(--r-sm); border:1px solid var(--border); background:var(--surface); cursor:pointer; font-size:13.5px; color:var(--ink-2); transition:border-color .15s, background .15s; }
  .ct-option:hover { border-color:var(--border-strong); background:var(--surface-2); }
  .ct-option input { position:absolute; opacity:0; pointer-events:none; }
  .ct-radio { width:18px; height:18px; border-radius:50%; border:1.5px solid var(--border-strong); flex-shrink:0; display:grid; place-items:center; transition:border-color .15s; background:#fff; }
  .ct-option.selected { border-color:var(--primary); background:var(--primary-soft); color:var(--ink); }
  .ct-option.selected .ct-radio { border-color:var(--primary); border-width:5px; }
  .ct-option.correct { border-color:var(--success-border); background:var(--success-soft); color:var(--success); }
  .ct-option.wrong { border-color:var(--danger-border); background:var(--danger-soft); color:var(--danger); }
  .ct-option-text { flex:1; }
  .ct-explain { margin-top:12px; padding:12px 14px; border-radius:var(--r-sm); font-size:13px; display:flex; gap:10px; line-height:1.55; }
  .ct-explain.ok { background:var(--success-soft); color:var(--success); }
  .ct-explain.bad { background:var(--warning-soft); color:var(--warning); }
  .ct-explain svg { margin-top:2px; }
  .ct-result { padding:16px 20px; border-radius:var(--r-md); margin-bottom:20px; display:flex; align-items:center; gap:14px; border:1px solid; }
  .ct-result.pass { background:var(--success-soft); border-color:var(--success-border); color:var(--success); }
  .ct-result.fail { background:var(--danger-soft); border-color:var(--danger-border); color:var(--danger); }
  .ct-result-score { font-size:24px; font-weight:700; letter-spacing:-.02em; }
  .ct-result-text { font-size:13.5px; font-weight:500; }

  /* ---------- Forms ---------- */
  .ct-field { margin-bottom:12px; }
  .ct-label { display:block; font-size:12.5px; font-weight:600; color:var(--ink-2); margin-bottom:6px; }
  .ct-input { width:100%; padding:9px 12px; border-radius:var(--r-sm); border:1px solid var(--border-strong); font-size:13.5px; font-family:inherit; color:var(--ink); background:#fff; transition:border-color .15s, box-shadow .15s; }
  .ct-input::placeholder { color:var(--faint); }
  .ct-input:focus { outline:none; border-color:var(--primary); box-shadow:0 0 0 4px var(--primary-ring); }
  textarea.ct-input { resize:vertical; min-height:72px; }
  .ct-input-icon { position:relative; }
  .ct-input-icon svg { position:absolute; left:12px; top:50%; transform:translateY(-50%); color:var(--faint); }
  .ct-input-icon .ct-input { padding-left:36px; }

  /* ---------- Admin ---------- */
  .ct-admin-cols { display:grid; grid-template-columns:minmax(0,1fr) minmax(0,1fr) minmax(0,1.3fr); gap:20px; align-items:start; }
  .ct-panel-head { padding:16px 20px; border-bottom:1px solid var(--border); display:flex; align-items:center; justify-content:space-between; gap:12px; }
  .ct-panel-head h3 { font-size:14.5px; font-weight:600; display:flex; align-items:center; gap:8px; }
  .ct-panel-body { padding:12px; }
  .ct-panel-form { padding:16px 20px 20px; border-top:1px solid var(--border); background:var(--surface-2); border-radius:0 0 var(--r-lg) var(--r-lg); }
  .ct-panel-form-title { font-size:12px; font-weight:600; text-transform:uppercase; letter-spacing:.06em; color:var(--muted); margin-bottom:12px; }
  .ct-list-row { display:flex; align-items:center; justify-content:space-between; gap:8px; padding:10px 12px; border-radius:var(--r-sm); cursor:pointer; border:1px solid transparent; transition:background .15s; }
  .ct-list-row + .ct-list-row { margin-top:4px; }
  .ct-list-row:hover { background:var(--surface-2); }
  .ct-list-row.active { background:var(--primary-soft); border-color:#D1E0FF; }
  .ct-list-title { font-size:13.5px; font-weight:600; }
  .ct-list-sub { font-size:12px; color:var(--muted); margin-top:2px; }
  .ct-qa { padding:14px; border:1px solid var(--border); border-radius:var(--r-sm); background:#fff; }
  .ct-qa + .ct-qa { margin-top:8px; }
  .ct-qa-opt { font-size:12.5px; display:flex; align-items:center; gap:8px; color:var(--muted); padding:3px 0; }
  .ct-qa-opt.ok { color:var(--success); font-weight:600; }
  .ct-opt-row { display:flex; align-items:center; gap:10px; margin-bottom:8px; }
  .ct-opt-row input[type=radio] { accent-color:var(--success); width:16px; height:16px; margin:0; cursor:pointer; }

  .ct-table-wrap { overflow-x:auto; }
  .ct-table { width:100%; border-collapse:collapse; font-size:13.5px; }
  .ct-table th { text-align:left; font-size:12px; font-weight:600; color:var(--muted); text-transform:uppercase; letter-spacing:.05em; padding:12px 20px; background:var(--surface-2); border-bottom:1px solid var(--border); white-space:nowrap; }
  .ct-table td { padding:14px 20px; border-bottom:1px solid var(--border); vertical-align:middle; }
  .ct-table tr:last-child td { border-bottom:0; }
  .ct-table tr:hover td { background:var(--surface-2); }
  .ct-table .num { text-align:right; font-variant-numeric:tabular-nums; }
  .ct-avatar { width:34px; height:34px; border-radius:50%; background:var(--primary-soft); color:var(--primary); display:grid; place-items:center; font-weight:700; font-size:12.5px; flex-shrink:0; }
  .ct-person { display:flex; align-items:center; gap:12px; }

  /* ---------- States ---------- */
  .ct-state { padding:56px 24px; text-align:center; display:flex; flex-direction:column; align-items:center; gap:12px; }
  .ct-state-icon { width:52px; height:52px; border-radius:14px; display:grid; place-items:center; }
  .ct-state-icon.err { background:var(--danger-soft); color:var(--danger); }
  .ct-state-icon.empty { background:var(--surface-2); color:var(--faint); }
  .ct-state h4 { font-size:15px; font-weight:600; }
  .ct-state p { font-size:13.5px; color:var(--muted); max-width:420px; }
  .ct-empty-sm { padding:28px 16px; text-align:center; font-size:13px; color:var(--muted); }
  .ct-spinner { width:22px; height:22px; border-radius:50%; border:2.5px solid var(--border); border-top-color:var(--primary); animation:ctSpin .7s linear infinite; }
  .ct-loading { padding:48px 24px; display:flex; flex-direction:column; align-items:center; gap:14px; color:var(--muted); font-size:13.5px; }
  .ct-skel { background:linear-gradient(90deg, #EEF1F5 0%, #F6F8FB 50%, #EEF1F5 100%); background-size:200% 100%; animation:ctShimmer 1.2s ease-in-out infinite; border-radius:8px; }
  .ct-banner { display:flex; align-items:center; gap:12px; padding:12px 16px; border-radius:var(--r-md); font-size:13.5px; border:1px solid; margin-bottom:16px; }
  .ct-banner.warn { background:var(--warning-soft); border-color:var(--warning-border); color:var(--warning); }

  /* ---------- Toasts ---------- */
  .ct-toasts { position:fixed; right:24px; bottom:24px; z-index:100000; display:flex; flex-direction:column; gap:10px; font-family:'Inter', -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, sans-serif; }
  .ct-toast { min-width:280px; max-width:400px; display:flex; align-items:flex-start; gap:12px; padding:14px 16px; background:#0F172A; color:#fff; border-radius:12px; box-shadow:var(--shadow-lg, 0 20px 48px -12px rgba(16,24,40,.25)); font-size:13.5px; line-height:1.45; animation:ctPop .18s ease; }
  .ct-toast.error svg { color:#FDA29B; margin-top:1px; }
  .ct-toast.success svg { color:#75E0A7; margin-top:1px; }

  @keyframes ctSpin { to { transform:rotate(360deg); } }
  @keyframes ctShimmer { 0% { background-position:200% 0; } 100% { background-position:-200% 0; } }
  @keyframes ctFade { from { opacity:0; } to { opacity:1; } }
  @keyframes ctPop { from { opacity:0; transform:translateY(6px) scale(.98); } to { opacity:1; transform:none; } }

  @media (max-width: 1100px) {
    .ct-stats { grid-template-columns:repeat(2, minmax(0,1fr)); }
    .ct-admin-cols { grid-template-columns:1fr 1fr; }
    .ct-admin-cols > :last-child { grid-column:1 / -1; }
  }
  @media (max-width: 900px) {
    .ct-app { padding:20px 16px 32px; }
    .ct-module-grid { grid-template-columns:1fr; }
    .ct-side { position:static; }
    .ct-admin-cols { grid-template-columns:1fr; }
    .ct-quiz-cta { flex-direction:column; align-items:stretch; }
  }
  @media (max-width: 560px) {
    .ct-stats { grid-template-columns:1fr; }
    .ct-main { padding:16px; }
    .ct-modal-backdrop { padding:12px; }
  }
`;
ctx.element.appendChild(style);

const shell = document.createElement('div');
shell.className = 'ct-app';
ctx.element.appendChild(shell);

const root = document.createElement('div');
shell.appendChild(root);

// Modals & toasts live outside `root` so a re-render never wipes them.
const overlayHost = document.createElement('div');
shell.appendChild(overlayHost);
const toastHost = document.createElement('div');
toastHost.className = 'ct-toasts';
shell.appendChild(toastHost);

// ============================================================================
// UTILITIES
// ============================================================================

const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const rich = (s) => esc(s).replace(/\*\*(.+?)\*\*/g, '<strong>$1</strong>').replace(/\n/g, '<br>');
const plain = (s) => String(s ?? '').replace(/\*\*(.+?)\*\*/g, '$1');
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

function fmtDate(iso) {
  if (!iso) return '—';
  const d = new Date(iso);
  return d.toLocaleDateString(undefined, { day: 'numeric', month: 'short', year: 'numeric' }) +
    ' · ' + d.toLocaleTimeString(undefined, { hour: 'numeric', minute: '2-digit' });
}
function initials(name = '') {
  return name.split(/\s+/).filter(Boolean).slice(0, 2).map((p) => p[0].toUpperCase()).join('') || '?';
}

function toast(message, type = 'error') {
  const el = document.createElement('div');
  el.className = `ct-toast ${type}`;
  el.innerHTML = `${type === 'success' ? ICONS.checkCircle(16) : ICONS.alert(16)}<div>${esc(message)}</div>`;
  toastHost.appendChild(el);
  setTimeout(() => el.remove(), 5000);
}

function loadingHTML(label = 'Loading…') {
  return `<div class="ct-loading"><div class="ct-spinner"></div><div>${esc(label)}</div></div>`;
}

function errorHTML(title, message) {
  return `
    <div class="ct-card ct-state">
      <div class="ct-state-icon err">${ICONS.wifiOff(24)}</div>
      <h4>${esc(title)}</h4>
      <p>${esc(message)}</p>
      <button class="ct-btn ct-btn-secondary" data-retry>${ICONS.refresh()} Try again</button>
    </div>`;
}

function confirmDialog({ title, message, confirmLabel = 'Delete', danger = true }) {
  return new Promise((resolve) => {
    const bd = document.createElement('div');
    bd.className = 'ct-modal-backdrop';
    bd.innerHTML = `
      <div class="ct-modal sm" role="dialog" aria-modal="true">
        <div class="ct-modal-head"><div><h3>${esc(title)}</h3><p>${esc(message)}</p></div></div>
        <div class="ct-modal-foot" style="justify-content:flex-end;">
          <button class="ct-btn ct-btn-secondary" data-no>Cancel</button>
          <button class="ct-btn ${danger ? 'ct-btn-danger' : 'ct-btn-primary'}" data-yes>${esc(confirmLabel)}</button>
        </div>
      </div>`;
    overlayHost.appendChild(bd);
    const done = (v) => { bd.remove(); resolve(v); };
    bd.querySelector('[data-no]').onclick = () => done(false);
    bd.querySelector('[data-yes]').onclick = () => done(true);
    bd.addEventListener('click', (e) => { if (e.target === bd) done(false); });
  });
}

// ============================================================================
// AUTH
// ============================================================================

async function getCurrentUser() {
  try {
    const res = await ctx.api.request({ url: 'auth:check', method: 'get' });
    const u = res?.data?.data || res?.data || {};
    const email = u.email;
    const roleName = String(u.role?.name || u.roleName || u.role || '').toLowerCase();
    if (!email) throw new Error('auth:check response had no email');
    return { email, username: u.username || '', name: u.nickname || u.username || '', isAdmin: ADMIN_ROLE_NAMES.includes(roleName) };
  } catch (err) {
    console.error('[Caissa Block] auth:check failed, falling back to ctx.currentUser', err);
    const u = ctx.currentUser || ctx.user || (ctx.api && ctx.api.auth && ctx.api.auth.user);
    const email = u?.email || u?.data?.email;
    const roleName = String(u?.role?.name || u?.roleName || u?.data?.role?.name || '').toLowerCase();
    return { email, username: u?.username || u?.data?.username || '', name: u?.nickname || '', isAdmin: ADMIN_ROLE_NAMES.includes(roleName) };
  }
}

// ============================================================================
// API — single request path, timeout, retries for reads, no double-submits
// ============================================================================

function apiError(message, status, data) {
  return Object.assign(new Error(message), { status, data });
}

async function requestOnce(url, method, headers, data) {
  // Prefer NocoBase's request helper (works in the sandbox). skipNotify stops
  // NocoBase from popping its own global "Network Error" toast — we handle
  // errors ourselves below.
  if (ctx.api && typeof ctx.api.request === 'function') {
    try {
      const res = await ctx.api.request({ url, method, headers, data, timeout: REQUEST_TIMEOUT_MS, skipNotify: true });
      return res.data;
    } catch (err) {
      const status = err?.response?.status || 0;
      const payload = err?.response?.data;
      const msg = (payload && typeof payload === 'object' && payload.error) ||
        (status ? `Request failed (${status})` : 'Could not reach the training server.');
      throw apiError(msg, status, payload && typeof payload === 'object' ? payload : undefined);
    }
  }
  // Fallback only when NocoBase's helper isn't available at all.
  const ctrl = typeof AbortController !== 'undefined' ? new AbortController() : null;
  const timer = ctrl ? setTimeout(() => ctrl.abort(), REQUEST_TIMEOUT_MS) : null;
  try {
    const r = await fetch(url, { method, headers, body: data ? JSON.stringify(data) : undefined, signal: ctrl?.signal });
    const payload = await r.json().catch(() => ({}));
    if (!r.ok) throw apiError(payload.error || `Request failed (${r.status})`, r.status, payload);
    return payload;
  } catch (err) {
    if (err.status) throw err;
    throw apiError('Could not reach the training server.', 0);
  } finally {
    if (timer) clearTimeout(timer);
  }
}

async function api(path, { method = 'GET', body } = {}) {
  const email = state.currentUser?.email;
  const headers = { 'x-caissa-block-secret': BLOCK_SECRET, 'Content-Type': 'application/json' };
  const isRead = method === 'GET' || method === 'DELETE';
  let url = `${API_BASE}/${path}`;
  const username = state.currentUser?.username || '';
  const name = state.currentUser?.name || '';
  if (isRead) {
    url += `${url.includes('?') ? '&' : '?'}email=${encodeURIComponent(email)}`;
    // Curriculum is loaded once per visit — the server stores the NocoBase
    // username against the email so admins can see both.
    if (path === 'curriculum' && username) url += `&username=${encodeURIComponent(username)}&name=${encodeURIComponent(name)}`;
  }
  const data = isRead ? undefined : { ...body, email, username, name };

  // Only GETs are retried. Retrying a POST (e.g. quiz-submit) could record a
  // second attempt and trigger the cooldown.
  const attempts = method === 'GET' ? 1 + GET_RETRIES : 1;
  let lastErr;
  for (let i = 0; i < attempts; i++) {
    try {
      return await requestOnce(url, method, headers, data);
    } catch (err) {
      lastErr = err;
      const transient = err.status === 0 || err.status >= 500;
      if (!transient || i === attempts - 1) break;
      await sleep(700 * (i + 1));
    }
  }
  if (lastErr.status === 0) lastErr.message = 'Could not reach the training server. Check your connection and try again.';
  throw lastErr;
}

// ============================================================================
// DATA LOADERS
// ============================================================================

// Counts held sessions for the logged-in coach. Any failure => false (stay locked).
async function checkFullAccess() {
  const username = String(state.currentUser?.username || '').trim();
  if (!username) return false;
  // Today's date in IST (YYYY-MM-DD) — only sessions up to and including today count.
  const today = new Date().toLocaleDateString('en-CA', { timeZone: 'Asia/Kolkata' });
  try {
    const res = await ctx.api.request({
      url: 'cc_webinar_details:list',
      method: 'get',
      headers: { 'X-Data-Source': SESSIONS_DATA_SOURCE },
      params: {
        pageSize: 1,
        fields: 'id',
        filter: JSON.stringify({ coach_name: { $eq: username }, was_held: { $eq: true }, webinar_date: { $lte: today } }),
      },
      skipNotify: true,
    });
    const count = Number(res?.data?.meta?.count ?? 0);
    return count > FULL_ACCESS_MIN_SESSIONS;
  } catch (err) {
    console.error('[Caissa Block] session count check failed; keeping modules locked', err);
    return false;
  }
}

// Every video is open to everyone; only each module's quiz is gated (it
// unlocks after that module's video has been watched in full).
function applyFullAccess(cur) {
  if (!cur?.chapters) return;
  for (const ch of cur.chapters) for (const m of ch.modules || []) m.unlocked = true;
}

async function loadCurriculum({ silent = false } = {}) {
  state.curriculumError = null;
  try {
    state.curriculum = await api('curriculum');
    applyFullAccess(state.curriculum);
  } catch (err) {
    if (!state.curriculum) state.curriculumError = err.message;
    else if (!silent) toast(err.message);
  }
  if (!silent) render();
}

async function loadModule() {
  state.moduleError = null;
  state.moduleData = null;
  const requested = state.activeModuleId;
  try {
    const data = await api(`module/${requested}`);
    if (state.activeModuleId !== requested) return; // user navigated away
    state.moduleData = data;
  } catch (err) {
    if (state.activeModuleId !== requested) return;
    state.moduleError = err.message;
  }
  render();
}

function flushVideo() {
  if (state.flushVideoProgress) { try { state.flushVideoProgress(); } catch (_) {} }
  state.flushVideoProgress = null;
}

function openModule(id) {
  flushVideo();
  state.activeModuleId = id;
  state.view = 'module';
  state.moduleData = null;
  state.moduleError = null;
  render();
  loadModule();
}

function goTraining({ refresh = false } = {}) {
  flushVideo();
  state.view = 'training';
  state.activeModuleId = null;
  state.moduleData = null;
  state.moduleError = null;
  render();
  if (refresh) loadCurriculum();
}

// ============================================================================
// STATUS HELPERS
// ============================================================================

function moduleStatus(m) {
  if (isComplete(m)) return 'completed';
  if (!m.unlocked) return 'locked';
  return 'inprogress';
}
// A module is complete only when its quiz is passed AND its video was
// watched to the end (no-quiz modules: video watched).
function isComplete(m) { return !!(m.quizPassed && m.videoWatched); }
// Real video progress — a passed quiz doesn't count as a watched video.
function modulePct(m) { return m.videoWatched ? 100 : Math.max(0, Math.min(99, m.watchPct || 0)); }
function blockedTitles(list) { return (list || []).map((b) => `“${esc(b.title)}”`).join(', '); }
function statusChip(status) {
  if (status === 'completed') return `<span class="ct-chip ct-chip-success">${ICONS.check(12)} Completed</span>`;
  if (status === 'inprogress') return `<span class="ct-chip ct-chip-primary">In progress</span>`;
  return `<span class="ct-chip ct-chip-neutral">${ICONS.lock(12)} Locked</span>`;
}
function findModuleInCurriculum(id) {
  for (const ch of state.curriculum?.chapters || []) {
    const m = ch.modules.find((x) => x.id === id);
    if (m) return { chapter: ch, module: m };
  }
  return null;
}

// ============================================================================
// ROOT RENDER
// ============================================================================

function render() {
  root.innerHTML = '';

  const header = document.createElement('div');
  header.className = 'ct-header';
  const firstName = (state.currentUser?.name || '').split(' ')[0];
  const subtitle = state.view === 'admin'
    ? 'Manage chapters, modules and quizzes, and review coach activity.'
    : `${firstName ? `Welcome back, ${esc(firstName)}. ` : ''}Watch the videos in any order. Each quiz unlocks once you've watched its full video.`;
  header.innerHTML = `
    <div>
      <div class="ct-eyebrow">CircleChess Academy</div>
      <h2 class="ct-h1">Caissa Coach Training</h2>
      <p class="ct-sub">${subtitle}</p>
    </div>
    ${state.currentUser?.isAdmin ? `
      <div class="ct-header-right">
        <div class="ct-seg" role="tablist">
          <button class="${state.view !== 'admin' ? 'active' : ''}" data-view="training">${ICONS.book(15)} Training</button>
          <button class="${state.view === 'admin' ? 'active' : ''}" data-view="admin">${ICONS.shield(15)} Admin</button>
        </div>
      </div>` : ''}
  `;
  header.querySelectorAll('[data-view]').forEach((btn) => {
    btn.addEventListener('click', () => {
      if (btn.dataset.view === 'training') goTraining({ refresh: true });
      else { state.view = 'admin'; state.activeModuleId = null; render(); }
    });
  });
  root.appendChild(header);

  const body = document.createElement('div');
  root.appendChild(body);

  if (state.view === 'training') renderTraining(body);
  else if (state.view === 'module') renderModule(body);
  else if (state.view === 'admin') renderAdmin(body);
}

// ============================================================================
// TRAINING VIEW
// ============================================================================

function renderTraining(container) {
  if (state.curriculumError) {
    container.innerHTML = errorHTML("Couldn't load your training", state.curriculumError);
    container.querySelector('[data-retry]').onclick = () => { state.curriculumError = null; render(); loadCurriculum(); };
    return;
  }
  if (!state.curriculum) {
    container.innerHTML = `
      <div class="ct-stats">${'<div class="ct-card ct-stat"><div class="ct-skel" style="width:44px;height:44px;border-radius:12px;"></div><div style="flex:1;"><div class="ct-skel" style="height:20px;width:50%;margin-bottom:8px;"></div><div class="ct-skel" style="height:12px;width:70%;"></div></div></div>'.repeat(4)}</div>
      <div class="ct-grid">${'<div class="ct-card" style="padding:20px;height:220px;"><div class="ct-skel" style="width:36px;height:36px;border-radius:10px;margin-bottom:16px;"></div><div class="ct-skel" style="height:16px;width:80%;margin-bottom:12px;"></div><div class="ct-skel" style="height:12px;margin-bottom:8px;"></div><div class="ct-skel" style="height:12px;width:90%;"></div></div>'.repeat(3)}</div>`;
    return;
  }

  const data = state.curriculum;
  const all = data.chapters.flatMap((c) => c.modules);
  const total = all.length;
  const done = all.filter(isComplete).length;
  const vidDone = all.filter((m) => m.videoWatched).length;
  const vidPct = total ? Math.round((vidDone / total) * 100) : 0;
  const quizMods = all.filter((m) => m.hasQuiz);
  const quizDone = quizMods.filter((m) => m.quizPassed).length;
  const quizPct = quizMods.length ? Math.round((quizDone / quizMods.length) * 100) : 0;
  const pct = total ? Math.round((done / total) * 100) : 0;
  const next = all.find((m) => moduleStatus(m) === 'inprogress');

  const stats = document.createElement('div');
  stats.className = 'ct-stats';
  stats.innerHTML = `
    <div class="ct-card ct-stat ct-stat-progress">
      <div class="ct-row"><span class="ct-stat-label" style="margin:0;">Overall progress</span><span class="ct-stat-value">${pct}%</span></div>
      <div class="ct-bar ${pct === 100 ? 'is-done' : ''}"><span style="width:${pct}%"></span></div>
    </div>
    <div class="ct-card ct-stat">
      <div class="ct-stat-icon" style="background:var(--success-soft);color:var(--success);">${ICONS.trophy()}</div>
      <div><div class="ct-stat-value">${done}<span style="font-size:15px;color:var(--faint);font-weight:600;"> / ${total}</span></div><div class="ct-stat-label">Modules completed</div></div>
    </div>
    <div class="ct-card ct-stat ct-stat-progress">
      <div class="ct-row"><span class="ct-stat-label" style="margin:0;">${ICONS.video(14)} Videos watched</span><span class="ct-stat-value">${vidPct}%</span></div>
      <div class="ct-bar ${vidPct === 100 ? 'is-done' : ''}"><span style="width:${vidPct}%"></span></div>
      <div class="ct-stat-label" style="margin-top:6px;">${vidDone} of ${total} videos</div>
    </div>
    <div class="ct-card ct-stat ct-stat-progress">
      <div class="ct-row"><span class="ct-stat-label" style="margin:0;">${ICONS.listCheck(14)} Quizzes passed</span><span class="ct-stat-value">${quizPct}%</span></div>
      <div class="ct-bar ${quizPct === 100 ? 'is-done' : ''}"><span style="width:${quizPct}%"></span></div>
      <div class="ct-stat-label" style="margin-top:6px;">${quizDone} of ${quizMods.length} quizzes</div>
    </div>`;
  container.appendChild(stats);

  if (next) {
    const banner = document.createElement('div');
    banner.className = 'ct-card';
    banner.style.cssText = 'padding:20px 24px;margin-bottom:32px;display:flex;align-items:center;justify-content:space-between;gap:16px;flex-wrap:wrap;border-color:#D1E0FF;background:linear-gradient(90deg,#F5F8FF,#FFFFFF);';
    banner.innerHTML = `
      <div style="display:flex;align-items:center;gap:16px;min-width:0;">
        <div class="ct-stat-icon" style="background:var(--primary);color:#fff;">${ICONS.play(16)}</div>
        <div style="min-width:0;">
          <div class="ct-stat-label" style="margin:0 0 2px;">Up next</div>
          <div style="font-size:15px;font-weight:600;">${esc(next.title)}</div>
        </div>
      </div>
      <button class="ct-btn ct-btn-primary" data-open="${esc(next.id)}">${next.videoWatched ? 'Continue' : 'Start module'} ${ICONS.arrowRight()}</button>`;
    banner.querySelector('[data-open]').onclick = () => openModule(next.id);
    container.appendChild(banner);
  }

  data.chapters.forEach((chapter) => {
    const completedCount = chapter.modules.filter(isComplete).length;
    const section = document.createElement('section');
    section.className = 'ct-chapter';
    section.innerHTML = `
      <div class="ct-chapter-head">
        <h3><span class="ct-ico">${ICONS.layers(16)}</span>${esc(chapter.title)}</h3>
        <span class="ct-chip ct-chip-neutral">${completedCount} of ${chapter.modules.length} completed</span>
      </div>
      <div class="ct-grid">
        ${chapter.modules.map((m, i) => {
          const status = moduleStatus(m);
          const isLocked = status === 'locked';
          const p = modulePct(m);
          let foot;
          if (isLocked) {
            foot = `<div class="ct-note">${ICONS.lock(13)} Complete the previous module to unlock</div>`;
          } else if (m.cooldown) {
            foot = `<div class="ct-note warn">${ICONS.clock(13)} Quiz retry available in ${esc(m.cooldown.label)}</div>`;
          } else {
            const cta = status === 'completed' ? 'Review' : p > 0 ? 'Continue' : 'Start';
            let quizNote = '';
            if (m.hasQuiz && !m.quizPassed && m.videoWatched) {
              quizNote = m.quizBlockedBy?.length
                ? `<div class="ct-note">${ICONS.lock(13)} Quiz unlocks after watching ${blockedTitles(m.quizBlockedBy)}</div>`
                : `<div class="ct-note">${ICONS.listCheck(13)} Quiz unlocked — take it to complete</div>`;
            } else if (!m.hasQuiz && !m.videoWatched) {
              quizNote = `<div class="ct-note">${ICONS.video(13)} No quiz — watch the full video to complete</div>`;
            } else if (m.quizPassed && !m.videoWatched) {
              quizNote = `<div class="ct-note warn">${ICONS.video(13)} Quiz passed, but the video wasn't watched to the end</div>`;
            }
            foot = `
              ${quizNote}
              <div class="ct-course-meta"><span>Video watched</span><strong>${p}%</strong></div>
              <div class="ct-bar ${p === 100 ? 'is-done' : ''}"><span style="width:${p}%"></span></div>
              <div class="ct-course-cta" style="margin-top:2px;">${cta} ${ICONS.arrowRight(13)}</div>`;
          }
          return `
            <article class="ct-card ct-course ${isLocked ? 'locked' : ''}" data-module-id="${esc(m.id)}" data-locked="${isLocked}" tabindex="${isLocked ? -1 : 0}" role="button" aria-disabled="${isLocked}">
              <div class="ct-course-top">
                <div class="ct-num ${status}">${status === 'completed' ? ICONS.check(15) : isLocked ? ICONS.lock(15) : String(i + 1).padStart(2, '0')}</div>
                ${statusChip(status)}
              </div>
              <div class="ct-course-title">${esc(m.title)}</div>
              <div class="ct-course-desc">${rich(m.description || '')}</div>
              <div class="ct-course-foot">${foot}</div>
            </article>`;
        }).join('')}
      </div>`;
    container.appendChild(section);
  });

  container.querySelectorAll('.ct-course').forEach((el) => {
    const go = () => { if (el.dataset.locked !== 'true') openModule(el.dataset.moduleId); };
    el.addEventListener('click', go);
    el.addEventListener('keydown', (e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); go(); } });
  });
}

// ============================================================================
// MODULE VIEW
// ============================================================================

function renderModule(container) {
  const crumbInfo = findModuleInCurriculum(state.activeModuleId);
  const crumb = document.createElement('div');
  crumb.className = 'ct-breadcrumb';
  crumb.innerHTML = `
    <button class="ct-link" data-back>${ICONS.arrowLeft(15)} All modules</button>
    ${crumbInfo ? `<span class="ct-sep">${ICONS.chevronRight(13)}</span><span>${esc(crumbInfo.chapter.title)}</span>
    <span class="ct-sep">${ICONS.chevronRight(13)}</span><span class="ct-current">${esc(crumbInfo.module.title)}</span>` : ''}`;
  crumb.querySelector('[data-back]').onclick = () => goTraining({ refresh: true });
  container.appendChild(crumb);

  if (state.moduleError) {
    const wrap = document.createElement('div');
    wrap.innerHTML = errorHTML("Couldn't load this module", state.moduleError);
    wrap.querySelector('[data-retry]').onclick = () => { render(); loadModule(); };
    container.appendChild(wrap);
    return;
  }
  if (!state.moduleData) {
    const wrap = document.createElement('div');
    wrap.className = 'ct-module-grid';
    wrap.innerHTML = `
      <div class="ct-card ct-main">
        <div class="ct-skel" style="height:24px;width:60%;"></div>
        <div class="ct-skel" style="aspect-ratio:16/9;border-radius:10px;"></div>
        <div class="ct-skel" style="height:12px;"></div><div class="ct-skel" style="height:12px;width:80%;"></div>
      </div>
      <div class="ct-card" style="padding:20px;"><div class="ct-skel" style="height:16px;width:50%;margin-bottom:16px;"></div>${'<div class="ct-skel" style="height:14px;margin-bottom:14px;"></div>'.repeat(6)}</div>`;
    container.appendChild(wrap);
    return;
  }

  const m = state.moduleData;
  const status = isComplete(m) ? 'completed' : 'inprogress';
  const grid = document.createElement('div');
  grid.className = 'ct-module-grid';
  grid.innerHTML = `
    <div class="ct-card ct-main">
      <div>
        <h3 class="ct-module-title">${esc(m.title || crumbInfo?.module.title || 'Module')}</h3>
        <div class="ct-module-meta">
          ${statusChip(status)}
          <span class="ct-chip ct-chip-neutral" id="ctWatchChip">${ICONS.video(12)} ${m.videoWatched ? 'Video watched' : `Watched ${modulePct(m)}%`}</span>
          ${m.hasQuiz ? `<span class="ct-chip ct-chip-neutral">${ICONS.listCheck(12)} Pass mark ${esc(m.passScorePct)}%</span>` : ''}
        </div>
      </div>

      <div class="ct-video-wrap" id="ctVideoWrap">
        <video id="ctVideo" src="${esc(m.videoUrl)}" preload="metadata" playsinline></video>
        <div class="ct-video-controls">
          <input type="range" id="ctSeek" min="0" max="0" step="0.1" value="0" aria-label="Seek" />
          <div class="ct-video-row">
            <div class="ct-video-left">
              <button class="ct-vbtn" id="ctPlay" aria-label="Play">${ICONS.play(15)}</button>
              <span class="ct-vtime" id="ctTime">0:00 / 0:00</span>
            </div>
            <button class="ct-vbtn" id="ctFullscreen" aria-label="Fullscreen">${ICONS.maximize(15)}</button>
          </div>
        </div>
        <div class="ct-lock-overlay" id="ctLockOverlay" style="display:none;">${ICONS.lock(16)} Video paused while the quiz is open</div>
      </div>

      <div id="ctQuizArea"></div>

      ${m.description ? `<div><div class="ct-section-label">About this module</div><p class="ct-prose">${rich(m.description)}</p></div>` : ''}
    </div>
    <aside class="ct-card ct-side" id="ctSidebar"></aside>
  `;
  container.appendChild(grid);

  renderSidebar(grid.querySelector('#ctSidebar'));
  setupVideo(grid, m);

  const quizArea = grid.querySelector('#ctQuizArea');
  const blockers = m.quizBlockedBy || [];
  if (m.hasQuiz && !m.quizPassed && (!m.videoWatched || blockers.length)) {
    const steps = [];
    if (!m.videoWatched) steps.push(`<li>Watch this video to the end${m.watchPct ? ` (you're at ${esc(modulePct(m))}%)` : ''}.</li>`);
    blockers.forEach((b) => steps.push(`<li>Watch <button class="ct-link" data-goto="${esc(b.id)}" style="padding:0;font-weight:600;">${esc(b.title)}</button> to the end (no quiz for that one).</li>`));
    quizArea.innerHTML = `
      <div class="ct-quiz-cta">
        <div class="ct-quiz-cta-left">
          <div class="ct-quiz-cta-icon">${ICONS.lock(16)}</div>
          <div><h4>Quiz locked</h4><p>To unlock this quiz:</p><ul style="margin:6px 0 0 18px;font-size:13px;color:var(--muted);">${steps.join('')}</ul></div>
        </div>
        <button class="ct-btn ct-btn-primary" disabled style="opacity:.5;cursor:not-allowed;">Start quiz ${ICONS.lock(13)}</button>
      </div>`;
    quizArea.querySelectorAll('[data-goto]').forEach((b) => { b.onclick = () => openModule(b.dataset.goto); });
  } else if (!m.hasQuiz && !m.videoWatched) {
    quizArea.innerHTML = `
      <div class="ct-quiz-cta">
        <div class="ct-quiz-cta-left">
          <div class="ct-quiz-cta-icon">${ICONS.video(16)}</div>
          <div><h4>No quiz for this module</h4><p>Watch the full video to complete it. You'll need it done before the next quiz unlocks.</p></div>
        </div>
      </div>`;
  } else if (m.hasQuiz && !m.quizPassed) {
    quizArea.innerHTML = `
      <div class="ct-quiz-cta">
        <div class="ct-quiz-cta-left">
          <div class="ct-quiz-cta-icon">${ICONS.listCheck(18)}</div>
          <div><h4>Ready to test what you learned?</h4><p>Score ${esc(m.passScorePct)}% or higher to unlock the next module.</p></div>
        </div>
        <button class="ct-btn ct-btn-primary" id="ctStartQuiz">Start quiz ${ICONS.arrowRight()}</button>
      </div>`;
    quizArea.querySelector('#ctStartQuiz').onclick = () => openQuizModal(m, grid);
  } else if (!m.hasQuiz && m.videoWatched) {
    quizArea.innerHTML = `
      <div class="ct-quiz-cta success">
        <div class="ct-quiz-cta-left">
          <div class="ct-quiz-cta-icon">${ICONS.checkCircle(20)}</div>
          <div><h4>Module complete</h4><p style="color:inherit;opacity:.85;">No quiz required for this module.</p></div>
        </div>
        <button class="ct-btn ct-btn-primary" id="ctBackBtn">Back to modules</button>
      </div>`;
    quizArea.querySelector('#ctBackBtn').onclick = () => goTraining({ refresh: true });
  } else if (m.quizPassed) {
    quizArea.innerHTML = `
      <div class="ct-quiz-cta success">
        <div class="ct-quiz-cta-left">
          <div class="ct-quiz-cta-icon">${ICONS.trophy(18)}</div>
          <div><h4>Quiz passed</h4><p style="color:inherit;opacity:.85;">${m.videoWatched ? "You've completed this module." : 'Watch the full video to complete this module.'}</p></div>
        </div>
      </div>`;
  } else {
    quizArea.remove();
  }
}

function renderSidebar(container) {
  const data = state.curriculum;
  if (!data) { container.innerHTML = loadingHTML(); return; }
  const sideAll = data.chapters.flatMap((c) => c.modules);
  const total = sideAll.length;
  const done = sideAll.filter(isComplete).length;
  const pct = total ? Math.round((done / total) * 100) : 0;
  const sVid = sideAll.filter((m) => m.videoWatched).length;
  const sQuizAll = sideAll.filter((m) => m.hasQuiz);
  const sQuiz = sQuizAll.filter((m) => m.quizPassed).length;
  container.innerHTML = `
    <div class="ct-side-head">
      <h4>Course content</h4>
      <div class="ct-row"><span>${done} of ${total} completed</span><span>${pct}%</span></div>
      <div class="ct-row" style="font-size:12px;color:var(--muted);"><span>Videos ${sVid}/${total}</span><span>Quizzes ${sQuiz}/${sQuizAll.length}</span></div>
      <div class="ct-bar ${pct === 100 ? 'is-done' : ''}"><span style="width:${pct}%"></span></div>
    </div>
    <div class="ct-side-body"></div>`;
  const bodyEl = container.querySelector('.ct-side-body');
  data.chapters.forEach((ch) => {
    const head = document.createElement('div');
    head.className = 'ct-side-chapter';
    head.textContent = ch.title;
    bodyEl.appendChild(head);
    ch.modules.forEach((m, i) => {
      const status = moduleStatus(m);
      const isActive = m.id === state.activeModuleId;
      const row = document.createElement('div');
      const clickable = m.unlocked && !isActive;
      row.className = `ct-side-mod ${isActive ? 'active' : ''} ${status === 'locked' ? 'locked' : ''} ${clickable ? 'clickable' : ''}`;
      row.innerHTML = `
        <span class="ct-side-dot ${status}">${status === 'completed' ? ICONS.check(12) : status === 'locked' ? ICONS.lock(11) : i + 1}</span>
        <span class="ct-side-title" title="${esc(m.title)}">${esc(m.title)}</span>`;
      if (clickable) row.addEventListener('click', () => openModule(m.id));
      bodyEl.appendChild(row);
    });
  });
}

function setupVideo(grid, mod) {
  const video = grid.querySelector('#ctVideo');
  const seek = grid.querySelector('#ctSeek');
  const playBtn = grid.querySelector('#ctPlay');
  const fsBtn = grid.querySelector('#ctFullscreen');
  const timeLabel = grid.querySelector('#ctTime');
  const wrap = grid.querySelector('#ctVideoWrap');

  const fmt = (sec) => {
    if (!isFinite(sec) || sec < 0) return '0:00';
    const mm = Math.floor(sec / 60), ss = Math.floor(sec % 60);
    return `${mm}:${String(ss).padStart(2, '0')}`;
  };

  let scrubbing = false;
  // Until the video has been watched once in full, trainees can rewind but
  // not jump ahead of the furthest point they've actually played.
  // Restored from the server so a trainee who stopped at 3:00 can come back,
  // resume there, and jump anywhere up to 3:00.
  let maxWatched = Number(mod.maxWatchedSeconds) || 0;
  const canSkip = () => !!mod.videoWatched;
  const clampAhead = (t) => (canSkip() ? t : Math.min(t, maxWatched));
  const syncDuration = () => { if (isFinite(video.duration)) seek.max = video.duration; };
  video.addEventListener('loadedmetadata', syncDuration);
  // Resume where they stopped (unless that was the very end).
  let resumed = false;
  video.addEventListener('loadedmetadata', () => {
    if (resumed) return;
    resumed = true;
    const at = Number(mod.lastPositionSeconds) || 0;
    if (at > 2 && isFinite(video.duration) && at < video.duration - 3) {
      video.currentTime = canSkip() ? at : Math.min(at, maxWatched);
      seek.value = video.currentTime;
      timeLabel.textContent = `${fmt(video.currentTime)} / ${fmt(video.duration)}`;
      toast(`Resuming from ${fmt(video.currentTime)}`, 'success');
    }
  });

  // ---- Save progress (position, furthest point, %) ----
  let lastSavedAt = 0;
  let lastSavedPos = -1;
  const watchPct = () => {
    if (mod.videoWatched) return 100;
    if (!isFinite(video.duration) || video.duration <= 0) return mod.watchPct || 0;
    return Math.max(mod.watchPct || 0, Math.min(99, Math.floor((maxWatched / video.duration) * 100)));
  };
  const watchChip = grid.querySelector('#ctWatchChip');
  const saveProgress = () => {
    const pos = video.currentTime || 0;
    if (Math.abs(pos - lastSavedPos) < 1 && lastSavedPos >= 0) return;
    lastSavedPos = pos;
    lastSavedAt = Date.now();
    mod.lastPositionSeconds = pos;
    mod.maxWatchedSeconds = maxWatched;
    mod.watchPct = watchPct();
    api('video-progress', {
      method: 'POST',
      body: { moduleId: mod.id, positionSeconds: pos, maxWatchedSeconds: maxWatched, durationSeconds: isFinite(video.duration) ? video.duration : 0 },
    }).catch((err) => console.warn('[Caissa Block] video-progress save failed', err));
  };
  video.addEventListener('pause', () => { if (!video.ended) saveProgress(); });
  // Flushed when the trainee leaves this module (see openModule/goTraining).
  state.flushVideoProgress = () => { if (video.currentTime > 0 && !video.ended) saveProgress(); };
  video.addEventListener('durationchange', syncDuration);
  syncDuration();
  video.addEventListener('timeupdate', () => {
    if (scrubbing || video.seeking) { timeLabel.textContent = `${fmt(Number(seek.value))} / ${fmt(video.duration)}`; return; }
    if (!video.seeking && video.currentTime - maxWatched < 2) maxWatched = Math.max(maxWatched, video.currentTime);
    seek.value = video.currentTime;
    timeLabel.textContent = `${fmt(video.currentTime)} / ${fmt(video.duration)}`;
    if (watchChip && !mod.videoWatched) watchChip.innerHTML = `${ICONS.video(12)} Watched ${watchPct()}%`;
    if (!video.paused && Date.now() - lastSavedAt > 10000) saveProgress();
  });
  video.addEventListener('play', () => { playBtn.innerHTML = ICONS.pause(15); wrap.classList.add('playing'); });
  video.addEventListener('pause', () => { playBtn.innerHTML = ICONS.play(15); wrap.classList.remove('playing'); });
  video.addEventListener('error', () => toast("The video couldn't be loaded. Refresh the page or try again later."));
  video.addEventListener('ended', async () => {
    wrap.classList.remove('playing');
    if (mod.videoWatched) return;
    try {
      const res = await api('video-complete', { method: 'POST', body: { moduleId: mod.id, durationSeconds: isFinite(video.duration) ? video.duration : 0 } });
      mod.videoWatched = true;
      mod.watchPct = 100;
      mod.lastPositionSeconds = 0;
      mod.hasQuiz = res.hasQuiz;
      state.quizAnswers = {};
      await loadCurriculum({ silent: true });
      render();
    } catch (err) {
      toast(`Couldn't save your video progress: ${err.message}`);
    }
  });

  const toggle = () => { if (video.paused) video.play().catch(() => {}); else video.pause(); };
  playBtn.addEventListener('click', toggle);
  video.addEventListener('click', toggle);

  const exitFs = () => { wrap.classList.remove('ct-fake-fullscreen'); fsBtn.innerHTML = ICONS.maximize(15); };
  fsBtn.addEventListener('click', () => {
    if (wrap.classList.contains('ct-fake-fullscreen')) { exitFs(); return; }
    // Native Fullscreen API is blocked in NocoBase's sandbox — use a CSS overlay.
    wrap.classList.add('ct-fake-fullscreen');
    fsBtn.innerHTML = ICONS.minimize(15);
    wrap.tabIndex = -1;
    wrap.focus();
  });
  wrap.addEventListener('keydown', (e) => { if (e.key === 'Escape') exitFs(); });

  const seekTo = () => {
    syncDuration();
    let t = Number(seek.value);
    if (!isFinite(t)) return;
    t = clampAhead(t);
    seek.value = t;
    video.currentTime = t;
  };
  // Catch any other way of jumping ahead (keyboard, browser controls).
  video.addEventListener('seeking', () => {
    if (!canSkip() && video.currentTime > maxWatched + 1) video.currentTime = maxWatched;
  });
  video.addEventListener('ratechange', () => { if (!canSkip() && video.playbackRate > 2) video.playbackRate = 1; });
  seek.addEventListener('pointerdown', () => { scrubbing = true; });
  seek.addEventListener('input', () => { scrubbing = true; seekTo(); });
  seek.addEventListener('change', () => { seekTo(); scrubbing = false; });
  video.addEventListener('seeked', () => { scrubbing = false; });
}

// ============================================================================
// QUIZ MODAL
// ============================================================================

function openQuizModal(mod, grid) {
  const video = grid.querySelector('#ctVideo');
  const overlay = grid.querySelector('#ctLockOverlay');
  if (video) video.pause();
  if (overlay) overlay.style.display = 'flex';

  const backdrop = document.createElement('div');
  backdrop.className = 'ct-modal-backdrop';
  backdrop.innerHTML = `
    <div class="ct-modal" role="dialog" aria-modal="true" aria-labelledby="ctQuizTitle">
      <div class="ct-modal-head">
        <div>
          <h3 id="ctQuizTitle">Module quiz</h3>
          <p>Answer every question. You need ${esc(mod.passScorePct)}% to pass.</p>
        </div>
        <button class="ct-modal-close" id="ctCloseQuiz" aria-label="Close">${ICONS.x(16)}</button>
      </div>
      <div class="ct-modal-body" id="ctQuizBody"></div>
      <div class="ct-modal-foot" id="ctQuizFoot"></div>
    </div>`;
  overlayHost.appendChild(backdrop);

  const close = () => {
    backdrop.remove();
    if (overlay && overlay.isConnected) overlay.style.display = 'none';
  };
  backdrop.querySelector('#ctCloseQuiz').onclick = close;

  renderQuiz(backdrop.querySelector('#ctQuizBody'), backdrop.querySelector('#ctQuizFoot'), mod, close);
}

function shuffleArray(arr) {
  for (let i = arr.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [arr[i], arr[j]] = [arr[j], arr[i]];
  }
  return arr;
}

function cooldownHTML(label) {
  return `<div class="ct-banner warn" style="margin:0;">${ICONS.clock(16)}<div>You can attempt this quiz again in <strong>${esc(label)}</strong>.</div></div>`;
}

async function renderQuiz(body, foot, mod, close) {
  body.innerHTML = loadingHTML('Loading quiz…');
  foot.style.display = 'none';

  let quiz;
  const load = async () => {
    try {
      quiz = await api(`quiz/${mod.id}`);
      return true;
    } catch (err) {
      if (err.data?.cooldown) {
        body.innerHTML = cooldownHTML(err.data.cooldown.label);
      } else {
        body.innerHTML = errorHTML("Couldn't load the quiz", err.message);
        body.querySelector('[data-retry]').onclick = async () => { body.innerHTML = loadingHTML('Loading quiz…'); if (await load()) start(); };
      }
      return false;
    }
  };

  const start = () => {
    quiz.questions.forEach((q) => shuffleArray(q.options));
    state.quizAnswers = {};
    draw(null);
  };

  function draw(result) {
    const resultByQ = result ? Object.fromEntries(result.results.map((r) => [r.questionId, r])) : {};
    const total = quiz.questions.length;

    body.innerHTML = `
      ${result ? `
        <div class="ct-result ${result.passed ? 'pass' : 'fail'}">
          <div class="ct-result-score">${esc(result.scorePct)}%</div>
          <div class="ct-result-text">${result.passed
            ? 'Passed — great work.'
            : `You need ${esc(mod.passScorePct)}% to pass. Review the explanations below and try again.`}</div>
        </div>` : ''}
      ${quiz.questions.map((q, i) => {
        const qr = resultByQ[q.id];
        return `
          <div class="ct-q" data-q="${esc(q.id)}">
            <div class="ct-q-head"><div class="ct-q-num">${i + 1}</div><div class="ct-q-text">${esc(q.questionText)}</div></div>
            <div class="ct-options">
              ${q.options.map((o) => {
                let cls = 'ct-option';
                let marker = '';
                if (qr) {
                  if (o.id === qr.correctOptionId) { cls += ' correct'; marker = ICONS.check(15); }
                  else if (o.id === qr.chosenOptionId) { cls += ' wrong'; marker = ICONS.x(15); }
                } else if (state.quizAnswers[q.id] === o.id) cls += ' selected';
                return `
                  <label class="${cls}" data-qid="${esc(q.id)}" data-oid="${esc(o.id)}">
                    <input type="radio" name="q_${esc(q.id)}" ${state.quizAnswers[q.id] === o.id ? 'checked' : ''} ${qr ? 'disabled' : ''} />
                    ${qr ? '' : '<span class="ct-radio"></span>'}
                    <span class="ct-option-text">${esc(o.optionText)}</span>
                    ${marker}
                  </label>`;
              }).join('')}
            </div>
            ${qr && qr.explanation ? `<div class="ct-explain ${qr.isCorrect ? 'ok' : 'bad'}">${ICONS.info(15)}<div>${esc(qr.explanation)}</div></div>` : ''}
          </div>`;
      }).join('')}`;

    foot.style.display = 'flex';
    const drawFoot = () => {
      const answered = quiz.questions.filter((q) => state.quizAnswers[q.id]).length;
      const pct = total ? Math.round((answered / total) * 100) : 0;
      foot.innerHTML = `
        <div style="flex:1;max-width:280px;">
          <div style="display:flex;justify-content:space-between;font-size:12.5px;color:var(--muted);margin-bottom:6px;">
            <span>${result ? 'Attempt complete' : `${answered} of ${total} answered`}</span><span>${result ? '' : pct + '%'}</span>
          </div>
          <div class="ct-bar ${result?.passed ? 'is-done' : ''}"><span style="width:${result ? 100 : pct}%"></span></div>
        </div>
        ${result?.passed
          ? `<button class="ct-btn ct-btn-primary" id="ctContinue">Continue ${ICONS.arrowRight()}</button>`
          : result
            ? `<button class="ct-btn ct-btn-primary" id="ctRetryQuiz">${ICONS.refresh()} Retry quiz</button>`
            : `<button class="ct-btn ct-btn-primary" id="ctSubmitQuiz" ${answered < total ? 'disabled' : ''}>Submit answers</button>`}`;
      bindFoot();
    };

    // In-place selection (no full redraw, keeps scroll position)
    if (!result) {
      body.querySelectorAll('.ct-option').forEach((opt) => {
        opt.addEventListener('click', (e) => {
          e.preventDefault();
          const qid = opt.dataset.qid;
          state.quizAnswers[qid] = opt.dataset.oid;
          opt.closest('.ct-options').querySelectorAll('.ct-option').forEach((o) => {
            const on = o.dataset.oid === opt.dataset.oid;
            o.classList.toggle('selected', on);
            o.querySelector('input').checked = on;
          });
          drawFoot();
        });
      });
    }

    function bindFoot() {
      const continueBtn = foot.querySelector('#ctContinue');
      if (continueBtn) continueBtn.onclick = () => { close(); goTraining({ refresh: true }); };

      const retryBtn = foot.querySelector('#ctRetryQuiz');
      if (retryBtn) retryBtn.onclick = () => { body.scrollTop = 0; start(); };

      const submitBtn = foot.querySelector('#ctSubmitQuiz');
      if (submitBtn && !submitBtn.disabled) {
        submitBtn.onclick = async () => {
          submitBtn.disabled = true;
          submitBtn.innerHTML = `<span class="ct-spinner" style="width:14px;height:14px;border-width:2px;border-color:rgba(255,255,255,.4);border-top-color:#fff;"></span> Submitting…`;
          try {
            const res = await api('quiz-submit', { method: 'POST', body: { moduleId: mod.id, answers: state.quizAnswers } });
            body.scrollTop = 0;
            draw(res);
            if (res.passed) { mod.quizPassed = true; loadCurriculum({ silent: true }); }
          } catch (err) {
            if (err.data?.cooldown) {
              body.innerHTML = cooldownHTML(err.data.cooldown.label);
              foot.style.display = 'none';
            } else {
              toast(err.status === 0
                ? 'Your answers were not submitted — could not reach the server. Your selections are kept; try again.'
                : err.message);
              drawFoot();
            }
          }
        };
      }
    }

    drawFoot();
  }

  if (await load()) start();
}

// ============================================================================
// ADMIN VIEW
// ============================================================================

function renderAdmin(container) {
  const tabs = document.createElement('div');
  tabs.className = 'ct-seg';
  tabs.style.marginBottom = '24px';
  tabs.innerHTML = `
    <button class="${state.adminTab === 'content' ? 'active' : ''}" data-atab="content">${ICONS.layers(15)} Content</button>
    <button class="${state.adminTab === 'activity' ? 'active' : ''}" data-atab="activity">${ICONS.users(15)} Coach activity</button>`;
  tabs.querySelectorAll('[data-atab]').forEach((b) => b.addEventListener('click', () => { state.adminTab = b.dataset.atab; state.adminError = null; render(); }));
  container.appendChild(tabs);

  const body = document.createElement('div');
  container.appendChild(body);

  if (state.adminError) {
    body.innerHTML = errorHTML('Something went wrong', state.adminError);
    body.querySelector('[data-retry]').onclick = () => {
      state.adminError = null;
      if (state.adminTab === 'content') { state.adminChapters = null; state.adminModules = null; state.adminQuestions = null; }
      else state.adminActivity = null;
      render();
    };
    return;
  }

  if (state.adminTab === 'content') renderAdminContent(body);
  else renderAdminActivity(body);
}

// Wraps admin calls so failures surface instead of becoming silent unhandled rejections.
async function adminCall(fn, { onErrorToast = true } = {}) {
  try { return await fn(); }
  catch (err) {
    if (onErrorToast) toast(err.message);
    else { state.adminError = err.message; render(); }
    return undefined;
  }
}

async function adminLoadChapters() {
  await adminCall(async () => { state.adminChapters = await api('admin/chapters'); render(); }, { onErrorToast: false });
}
async function adminLoadModules(chapterId) {
  await adminCall(async () => {
    const res = await api(`admin/modules?chapterId=${encodeURIComponent(chapterId)}`);
    state.adminModules = res.modules; render();
  }, { onErrorToast: false });
}
async function adminLoadQuestions(moduleId) {
  await adminCall(async () => {
    const res = await api(`admin/questions?moduleId=${encodeURIComponent(moduleId)}`);
    state.adminQuestions = res.questions; render();
  }, { onErrorToast: false });
}

function withBusy(btn, label, fn) {
  return async () => {
    const original = btn.innerHTML;
    btn.disabled = true;
    btn.innerHTML = label;
    try { await fn(); } finally { if (btn.isConnected) { btn.disabled = false; btn.innerHTML = original; } }
  };
}

function renderAdminContent(container) {
  container.className = 'ct-admin-cols';
  if (!state.adminChapters) { container.className = ''; container.innerHTML = loadingHTML(); adminLoadChapters(); return; }

  const chapters = state.adminChapters.chapters || [];
  const selChapter = state.adminSelChapter;
  const selModule = state.adminSelModule;

  // ---- Chapters
  const chapterCol = document.createElement('div');
  chapterCol.className = 'ct-card';
  chapterCol.innerHTML = `
    <div class="ct-panel-head"><h3>${ICONS.layers(16)} Chapters</h3><span class="ct-chip ct-chip-neutral">${chapters.length}</span></div>
    <div class="ct-panel-body">
      ${chapters.length ? chapters.map((c) => `
        <div class="ct-list-row ${selChapter?.id === c.id ? 'active' : ''}" data-cid="${esc(c.id)}">
          <div style="min-width:0;"><div class="ct-list-title">${esc(c.title)}</div><div class="ct-list-sub">${esc(c.moduleCount)} modules</div></div>
          <button class="ct-icon-action" data-del-chapter="${esc(c.id)}" aria-label="Delete chapter">${ICONS.trash()}</button>
        </div>`).join('') : '<div class="ct-empty-sm">No chapters yet.</div>'}
    </div>
    <div class="ct-panel-form">
      <div class="ct-panel-form-title">New chapter</div>
      <div class="ct-field"><label class="ct-label">Title</label><input class="ct-input" id="newChapterTitle" placeholder="e.g. Classroom Management" /></div>
      <div class="ct-field"><label class="ct-label">Description</label><input class="ct-input" id="newChapterDesc" placeholder="Optional" /></div>
      <button class="ct-btn ct-btn-primary ct-btn-block" id="addChapterBtn">${ICONS.plus()} Add chapter</button>
    </div>`;
  container.innerHTML = '';
  container.appendChild(chapterCol);

  chapterCol.querySelectorAll('[data-cid]').forEach((row) => {
    row.addEventListener('click', (e) => {
      if (e.target.closest('[data-del-chapter]')) return;
      state.adminSelChapter = chapters.find((c) => c.id === row.dataset.cid);
      state.adminSelModule = null;
      state.adminModules = null;
      render();
      adminLoadModules(state.adminSelChapter.id);
    });
  });
  chapterCol.querySelectorAll('[data-del-chapter]').forEach((btn) => {
    btn.addEventListener('click', async (e) => {
      e.stopPropagation();
      const ok = await confirmDialog({ title: 'Delete chapter?', message: 'This removes the chapter and all of its modules and quiz questions. This cannot be undone.' });
      if (!ok) return;
      await adminCall(async () => {
        await api(`admin/chapters/${btn.dataset.delChapter}`, { method: 'DELETE' });
        if (state.adminSelChapter?.id === btn.dataset.delChapter) { state.adminSelChapter = null; state.adminSelModule = null; }
        toast('Chapter deleted', 'success');
        await adminLoadChapters();
      });
    });
  });
  const addChapterBtn = chapterCol.querySelector('#addChapterBtn');
  addChapterBtn.addEventListener('click', withBusy(addChapterBtn, 'Adding…', async () => {
    const title = chapterCol.querySelector('#newChapterTitle').value.trim();
    const description = chapterCol.querySelector('#newChapterDesc').value.trim();
    if (!title) { toast('Enter a chapter title'); return; }
    await adminCall(async () => {
      await api('admin/chapters', { method: 'POST', body: { title, description, orderIndex: chapters.length + 1 } });
      toast('Chapter added', 'success');
      await adminLoadChapters();
    });
  }));

  // ---- Modules
  const moduleCol = document.createElement('div');
  moduleCol.className = 'ct-card';
  if (!selChapter) {
    moduleCol.innerHTML = `<div class="ct-panel-head"><h3>${ICONS.video(16)} Modules</h3></div><div class="ct-empty-sm">Select a chapter to see its modules.</div>`;
  } else if (!state.adminModules) {
    moduleCol.innerHTML = `<div class="ct-panel-head"><h3>${ICONS.video(16)} Modules</h3></div>${loadingHTML()}`;
  } else {
    moduleCol.innerHTML = `
      <div class="ct-panel-head"><h3 style="min-width:0;">${ICONS.video(16)} <span style="overflow:hidden;text-overflow:ellipsis;white-space:nowrap;">${esc(selChapter.title)}</span></h3><span class="ct-chip ct-chip-neutral">${state.adminModules.length}</span></div>
      <div class="ct-panel-body">
        ${state.adminModules.length ? state.adminModules.map((m) => `
          <div class="ct-list-row ${selModule?.id === m.id ? 'active' : ''}" data-mid="${esc(m.id)}">
            <div style="min-width:0;"><div class="ct-list-title">${esc(m.title)}</div><div class="ct-list-sub">${esc(m.questionCount)} questions · pass ${esc(m.passScorePct)}%</div></div>
            <button class="ct-icon-action" data-del-module="${esc(m.id)}" aria-label="Delete module">${ICONS.trash()}</button>
          </div>`).join('') : '<div class="ct-empty-sm">No modules in this chapter yet.</div>'}
      </div>
      <div class="ct-panel-form">
        <div class="ct-panel-form-title">New module</div>
        <div class="ct-field"><label class="ct-label">Title</label><input class="ct-input" id="newModTitle" placeholder="e.g. 012 Homework Review" /></div>
        <div class="ct-field"><label class="ct-label">Description</label><textarea class="ct-input" id="newModDesc" placeholder="What coaches will learn"></textarea></div>
        <div class="ct-field"><label class="ct-label">Video URL</label><input class="ct-input" id="newModVideo" placeholder="https://…" /></div>
        <div class="ct-field"><label class="ct-label">Pass score (%)</label><input class="ct-input" id="newModPass" type="number" min="0" max="100" value="90" /></div>
        <button class="ct-btn ct-btn-primary ct-btn-block" id="addModuleBtn">${ICONS.plus()} Add module</button>
      </div>`;
    moduleCol.querySelectorAll('[data-mid]').forEach((row) => {
      row.addEventListener('click', (e) => {
        if (e.target.closest('[data-del-module]')) return;
        state.adminSelModule = state.adminModules.find((m) => m.id === row.dataset.mid);
        state.adminQuestions = null;
        render();
        adminLoadQuestions(state.adminSelModule.id);
      });
    });
    moduleCol.querySelectorAll('[data-del-module]').forEach((btn) => {
      btn.addEventListener('click', async (e) => {
        e.stopPropagation();
        const ok = await confirmDialog({ title: 'Delete module?', message: 'This removes the module and its quiz questions. This cannot be undone.' });
        if (!ok) return;
        await adminCall(async () => {
          await api(`admin/modules/${btn.dataset.delModule}`, { method: 'DELETE' });
          if (state.adminSelModule?.id === btn.dataset.delModule) state.adminSelModule = null;
          toast('Module deleted', 'success');
          await adminLoadModules(selChapter.id);
        });
      });
    });
    const addModuleBtn = moduleCol.querySelector('#addModuleBtn');
    addModuleBtn.addEventListener('click', withBusy(addModuleBtn, 'Adding…', async () => {
      const title = moduleCol.querySelector('#newModTitle').value.trim();
      const description = moduleCol.querySelector('#newModDesc').value.trim();
      const passScorePct = Number(moduleCol.querySelector('#newModPass').value) || 90;
      const videoUrl = moduleCol.querySelector('#newModVideo').value.trim();
      if (!title || !videoUrl) { toast('Title and video URL are required'); return; }
      await adminCall(async () => {
        await api('admin/modules', { method: 'POST', body: { chapterId: selChapter.id, title, description, videoUrl, passScorePct, orderIndex: state.adminModules.length + 1 } });
        toast('Module added', 'success');
        await adminLoadModules(selChapter.id);
      });
    }));
  }
  container.appendChild(moduleCol);

  // ---- Quiz
  const quizCol = document.createElement('div');
  quizCol.className = 'ct-card';
  if (!selModule) {
    quizCol.innerHTML = `<div class="ct-panel-head"><h3>${ICONS.listCheck(16)} Quiz</h3></div><div class="ct-empty-sm">Select a module to manage its quiz.</div>`;
  } else if (!state.adminQuestions) {
    quizCol.innerHTML = `<div class="ct-panel-head"><h3>${ICONS.listCheck(16)} Quiz</h3></div>${loadingHTML()}`;
  } else {
    quizCol.innerHTML = `
      <div class="ct-panel-head"><h3 style="min-width:0;">${ICONS.listCheck(16)} <span style="overflow:hidden;text-overflow:ellipsis;white-space:nowrap;">${esc(selModule.title)}</span></h3><span class="ct-chip ct-chip-neutral">${state.adminQuestions.length} Qs</span></div>
      <div class="ct-panel-body">
        ${state.adminQuestions.length ? state.adminQuestions.map((q, qi) => `
          <div class="ct-qa">
            <div style="display:flex;justify-content:space-between;gap:8px;margin-bottom:8px;">
              <div class="ct-list-title">${qi + 1}. ${esc(q.questionText)}</div>
              <button class="ct-icon-action" data-del-question="${esc(q.id)}" aria-label="Delete question">${ICONS.trash()}</button>
            </div>
            ${q.options.map((o) => `<div class="ct-qa-opt ${o.isCorrect ? 'ok' : ''}">${o.isCorrect ? ICONS.checkCircle(14) : '<span style="width:14px;display:inline-grid;place-items:center;">•</span>'} ${esc(o.optionText)}</div>`).join('')}
          </div>`).join('') : '<div class="ct-empty-sm">No questions yet.</div>'}
      </div>
      <div class="ct-panel-form">
        <div class="ct-panel-form-title">New question</div>
        <div class="ct-field"><label class="ct-label">Question</label><input class="ct-input" id="newQText" placeholder="Type the question" /></div>
        <label class="ct-label">Options <span style="font-weight:400;color:var(--muted);">— select the correct answer</span></label>
        <div id="newQOptions">
          <div class="ct-opt-row"><input type="radio" name="newQCorrect" checked value="0" /><input class="ct-input" placeholder="Option 1" /></div>
          <div class="ct-opt-row"><input type="radio" name="newQCorrect" value="1" /><input class="ct-input" placeholder="Option 2" /></div>
        </div>
        <button class="ct-btn ct-btn-secondary ct-btn-sm" id="addOptionBtn" style="margin:4px 0 14px;">${ICONS.plus(12)} Add option</button>
        <div class="ct-field"><label class="ct-label">Explanation</label><textarea class="ct-input" id="newQExplain" placeholder="Optional — shown after submission"></textarea></div>
        <button class="ct-btn ct-btn-primary ct-btn-block" id="addQuestionBtn">${ICONS.plus()} Add question</button>
      </div>`;
    quizCol.querySelectorAll('[data-del-question]').forEach((btn) => {
      btn.addEventListener('click', async () => {
        const ok = await confirmDialog({ title: 'Delete question?', message: 'This cannot be undone.' });
        if (!ok) return;
        await adminCall(async () => {
          await api(`admin/questions/${btn.dataset.delQuestion}`, { method: 'DELETE' });
          toast('Question deleted', 'success');
          await adminLoadQuestions(selModule.id);
        });
      });
    });
    quizCol.querySelector('#addOptionBtn').addEventListener('click', () => {
      const optsDiv = quizCol.querySelector('#newQOptions');
      const idx = optsDiv.children.length;
      const row = document.createElement('div');
      row.className = 'ct-opt-row';
      row.innerHTML = `<input type="radio" name="newQCorrect" value="${idx}" /><input class="ct-input" placeholder="Option ${idx + 1}" />`;
      optsDiv.appendChild(row);
    });
    const addQuestionBtn = quizCol.querySelector('#addQuestionBtn');
    addQuestionBtn.addEventListener('click', withBusy(addQuestionBtn, 'Adding…', async () => {
      const questionText = quizCol.querySelector('#newQText').value.trim();
      const explanation = quizCol.querySelector('#newQExplain').value.trim();
      const options = [...quizCol.querySelectorAll('#newQOptions > .ct-opt-row')].map((row) => ({
        optionText: row.querySelector('input.ct-input').value.trim(),
        isCorrect: row.querySelector('input[type=radio]').checked,
      }));
      if (!questionText || options.some((o) => !o.optionText)) { toast('Fill in the question and all options'); return; }
      await adminCall(async () => {
        await api('admin/questions', { method: 'POST', body: { moduleId: selModule.id, questionText, explanation, options, orderIndex: state.adminQuestions.length + 1 } });
        toast('Question added', 'success');
        await adminLoadQuestions(selModule.id);
      });
    }));
  }
  container.appendChild(quizCol);
}

// ---- Admin: Activity ----

async function adminLoadActivity() {
  await adminCall(async () => {
    const res = await api('admin/activity');
    state.adminActivity = res.users || [];
    state.adminActivityTotals = res.totals || null;
    render();
  }, { onErrorToast: false });
}

function renderAdminActivity(container) {
  if (!state.adminActivity) { container.innerHTML = loadingHTML('Loading coach activity…'); adminLoadActivity(); return; }
  const users = state.adminActivity;

  const summary = {
    coaches: users.length,
    modulesPassed: users.reduce((s, u) => s + (u.modulesCompleted || 0), 0),
    videosWatched: users.reduce((s, u) => s + (u.videosWatched || 0), 0),
    avg: users.length ? Math.round(users.reduce((s, u) => s + (u.avgScorePct || 0), 0) / users.length) : 0,
  };

  container.innerHTML = `
    <div class="ct-stats">
      <div class="ct-card ct-stat"><div class="ct-stat-icon" style="background:var(--primary-soft);color:var(--primary);">${ICONS.users()}</div><div><div class="ct-stat-value">${summary.coaches}</div><div class="ct-stat-label">Coaches tracked</div></div></div>
      <div class="ct-card ct-stat"><div class="ct-stat-icon" style="background:var(--success-soft);color:var(--success);">${ICONS.trophy()}</div><div><div class="ct-stat-value">${summary.modulesPassed}</div><div class="ct-stat-label">Modules passed</div></div></div>
      <div class="ct-card ct-stat"><div class="ct-stat-icon" style="background:#F4F3FF;color:#5925DC;">${ICONS.video()}</div><div><div class="ct-stat-value">${summary.videosWatched}</div><div class="ct-stat-label">Videos watched</div></div></div>
      <div class="ct-card ct-stat"><div class="ct-stat-icon" style="background:var(--warning-soft);color:var(--warning);">${ICONS.target()}</div><div><div class="ct-stat-value">${summary.avg}%</div><div class="ct-stat-label">Average quiz score</div></div></div>
    </div>
    <div class="ct-card">
      <div class="ct-panel-head">
        <h3>Coach activity</h3>
        <div class="ct-input-icon" style="width:260px;max-width:100%;">${ICONS.search()}<input class="ct-input" id="ctActSearch" placeholder="Search name, username or email" value="${esc(state.activitySearch)}" /></div>
      </div>
      <div class="ct-table-wrap" id="ctActTable"></div>
    </div>`;

  const tableWrap = container.querySelector('#ctActTable');
  const T = state.adminActivityTotals || {};
  const frac = (n, total) => total
    ? `${esc(n || 0)}/${esc(total)} <span style="color:var(--muted);font-size:12px;">(${Math.round(((n || 0) / total) * 100)}%)</span>`
    : esc(n || 0);
  const drawTable = () => {
    const q = state.activitySearch.trim().toLowerCase();
    const rows = users
      .filter((u) => !q || `${u.name} ${u.username || ''} ${u.email}`.toLowerCase().includes(q))
      .sort((a, b) => new Date(b.lastActivityAt || 0) - new Date(a.lastActivityAt || 0));
    if (!rows.length) { tableWrap.innerHTML = `<div class="ct-empty-sm">${users.length ? 'No coaches match your search.' : 'No activity recorded yet.'}</div>`; return; }
    tableWrap.innerHTML = `
      <table class="ct-table">
        <thead><tr><th>Coach</th><th class="num">Videos</th><th class="num">Quizzes</th><th class="num">Modules done</th><th class="num">Avg score</th><th class="num">Attempts</th><th>Last active</th></tr></thead>
        <tbody>
          ${rows.map((u) => `
            <tr>
              <td><div class="ct-person"><div class="ct-avatar">${esc(initials(u.username || u.name))}</div><div style="min-width:0;"><div style="font-weight:600;">${esc(u.username || u.name)}</div><div style="font-size:12.5px;color:var(--muted);">${esc(u.email)}</div></div></div></td>
              <td class="num">${frac(u.videosWatched, T.modules)}</td>
              <td class="num">${frac(u.quizzesPassed, T.quizzes)}</td>
              <td class="num">${frac(u.modulesCompleted, T.modules)}</td>
              <td class="num"><span class="ct-chip ${u.avgScorePct >= 90 ? 'ct-chip-success' : u.avgScorePct >= 60 ? 'ct-chip-warning' : 'ct-chip-neutral'}">${esc(u.avgScorePct)}%</span></td>
              <td class="num">${esc(u.totalAttempts)}</td>
              <td style="color:var(--muted);white-space:nowrap;">${fmtDate(u.lastActivityAt)}</td>
            </tr>`).join('')}
        </tbody>
      </table>`;
  };
  drawTable();
  container.querySelector('#ctActSearch').addEventListener('input', (e) => { state.activitySearch = e.target.value; drawTable(); });
}

// ============================================================================
// BOOT
// ============================================================================

async function boot() {
  root.innerHTML = loadingHTML('Loading your training…');
  state.currentUser = await getCurrentUser();
  if (!state.currentUser.email) {
    root.innerHTML = errorHTML('Could not identify your account', "Please add Email Id in CRM profile and refresh this page");
    root.querySelector('[data-retry]').onclick = boot;
    return;
  }
  state.fullAccess = await checkFullAccess();
  render();
  loadCurriculum();
}
boot();