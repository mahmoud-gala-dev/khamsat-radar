/* رادار خمسات — لوحة طلبات مجتمع خمسات + مولّد عروض */
(() => {
'use strict';

/* ============================================================
   1. storage
   ============================================================ */
const LS = {
  get(key, fallback) {
    try { const v = localStorage.getItem(key); return v ? JSON.parse(v) : fallback; }
    catch (e) { return fallback; }
  },
  set(key, val) { try { localStorage.setItem(key, JSON.stringify(val)); } catch (e) {} },
  del(key) { try { localStorage.removeItem(key); } catch (e) {} }
};

const DEFAULTS = {
  keywords: ['تصميم', 'هوية', 'شعار', 'موقع', 'ووردبريس', 'متجر', 'سلة', 'برمجة', 'واجهة', 'react', 'python', 'لاندنج', 'مونتاج'],
  profile: {
    bio: 'مصمم ومطوّر ويب مصري. أنفّذ هويات بصرية وصفحات هبوط ومتاجر إلكترونية، وبشتغل على تطبيقات ويب بأدوات حديثة.',
    skills: 'تصميم هوية بصرية\nتصميم واجهات (UI/UX)\nتطوير مواقع ومتاجر\nووردبريس وسلة\nHTML/CSS/JavaScript\nReact وPython',
    links: [
      { id: 'pixel', name: 'Pixel Perfect Studio', url: 'https://pixel-perfect-studio-843.lovable.app/' },
      { id: 'nootbad', name: 'Nootbad', url: 'https://mahmoud-gala-dev.github.io/nootbad/' },
      { id: 'github', name: 'GitHub', url: 'https://github.com/mahmoud-gala-dev' }
    ]
  },
  ai: { provider: 'gemini', model: '', key: '', base: '' },
  ui: { theme: 'dark', font: 16 }
};

const S = {
  keywords: LS.get('kr_keywords', DEFAULTS.keywords),
  profile: LS.get('kr_profile', DEFAULTS.profile),
  ai: Object.assign({}, DEFAULTS.ai, LS.get('kr_ai', {})),
  ui: LS.get('kr_ui', DEFAULTS.ui),
  bookmarks: LS.get('kr_bookmarks', []),
  done: LS.get('kr_done', {}),
  manual: LS.get('kr_manual', []),
  texts: LS.get('kr_texts', {}),
  images: LS.get('kr_images', {})
};
const AI_KEY_LS = 'kr_ai_key';
const AI_KEY_SS = 'kr_ai_key_session';

function loadAiKey() {
  try { return localStorage.getItem(AI_KEY_LS) || sessionStorage.getItem(AI_KEY_SS) || ''; }
  catch (e) { return ''; }
}

function storeAiKey(key, persist) {
  try {
    if (persist) { localStorage.setItem(AI_KEY_LS, key); sessionStorage.removeItem(AI_KEY_SS); }
    else { sessionStorage.setItem(AI_KEY_SS, key); localStorage.removeItem(AI_KEY_LS); }
  } catch (e) {}
}

function clearAiKey() {
  try { localStorage.removeItem(AI_KEY_LS); sessionStorage.removeItem(AI_KEY_SS); } catch (e) {}
  S.ai.key = '';
}

S.ai.key = loadAiKey();
/* مايتحفظش المفتاح جوه إعدادات المزوّد أبدًا */
try { LS.set('kr_ai', { provider: S.ai.provider, model: S.ai.model, base: S.ai.base }); } catch (e) {}

const save = {
  keywords: () => LS.set('kr_keywords', S.keywords),
  profile: () => LS.set('kr_profile', S.profile),
  ai: () => LS.set('kr_ai', { provider: S.ai.provider, model: S.ai.model, base: S.ai.base }),
  ui: () => LS.set('kr_ui', S.ui),
  bookmarks: () => LS.set('kr_bookmarks', S.bookmarks),
  done: () => LS.set('kr_done', S.done),
  manual: () => LS.set('kr_manual', S.manual),
  texts: () => LS.set('kr_texts', S.texts),
  images: () => LS.set('kr_images', S.images)
};

const $ = (sel) => document.querySelector(sel);
const $$ = (sel) => Array.from(document.querySelectorAll(sel));

/* ============================================================
   2. data
   ============================================================ */
const DATA = { items: [], syncedAt: null, feedAt: null };

async function loadData() {
  const bust = '?v=' + Date.now();
  const [base, feed] = await Promise.all([
    fetch('data.json' + bust, { cache: 'no-store' }).then(r => r.ok ? r.json() : null).catch(() => null),
    fetch('feed.json' + bust, { cache: 'no-store' }).then(r => r.ok ? r.json() : null).catch(() => null)
  ]);
  const map = new Map();
  if (base && Array.isArray(base.items)) {
    base.items.forEach(it => map.set(it.id, { ...it, source: 'sync' }));
    DATA.syncedAt = base.synced_at || null;
  }
  if (feed && Array.isArray(feed.items)) {
    feed.items.forEach(it => {
      if (map.has(it.id)) {
        const cur = map.get(it.id);
        cur.last_activity_at = it.last_activity_at || cur.last_activity_at;
        cur.title = it.title || cur.title;
        if (it.listed != null) cur.listed = it.listed;
      } else {
        map.set(it.id, { ...it, description: '', keywords: [], comments: it.comments == null ? null : it.comments, source: 'feed' });
      }
    });
    DATA.feedAt = feed.generated_at || null;
  }
  S.manual.forEach(it => map.set(it.id, { ...it, source: 'manual' }));
  DATA.items = Array.from(map.values());
}

/* ============================================================
   3. text helpers
   ============================================================ */
const AR_DIACRITICS = /[\u0617-\u061A\u064B-\u0652\u0670\u06D6-\u06ED]/g;

function norm(s) {
  return String(s || '')
    .replace(AR_DIACRITICS, '')
    .replace(/[أإآٱ]/g, 'ا')
    .replace(/ى/g, 'ي')
    .replace(/ة/g, 'ه')
    .replace(/[ؤئ]/g, 'ء')
    .replace(/[^\w\u0600-\u06FF\s]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
    .toLowerCase();
}

function timeAgo(iso) {
  if (!iso) return '';
  const t = new Date(iso).getTime();
  if (isNaN(t)) return '';
  const mins = Math.floor((Date.now() - t) / 60000);
  if (mins < 1) return 'الآن';
  if (mins < 60) return `منذ ${mins} دقيقة`;
  const hrs = Math.floor(mins / 60);
  if (hrs < 24) return `منذ ${hrs} ساعة`;
  const days = Math.floor(hrs / 24);
  if (days === 1) return 'منذ يوم';
  if (days < 30) return `منذ ${days} يوم`;
  return `منذ ${Math.floor(days / 30)} شهر`;
}

function fmtDate(iso) {
  if (!iso) return '—';
  const d = new Date(iso);
  if (isNaN(d)) return '—';
  return d.toLocaleString('ar-EG', { dateStyle: 'medium', timeStyle: 'short' });
}

function esc(s) {
  return String(s || '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
}

function firstName(author) {
  const clean = String(author || '').replace(/^\./, '').trim();
  return clean.split(/\s+/)[0] || '';
}

/* ============================================================
   4. categories & matching
   ============================================================ */
const CATEGORIES = [
  { id: 'design', name: 'تصميم جرافيك', kw: ['تصميم', 'شعار', 'لوجو', 'هويه', 'بوست', 'منشور', 'سوشيال', 'لوحات', 'بروشور', 'بوربوينت', 'انفوجرافيك', 'غلاف', 'كارت', 'فوتوشوب', 'مطبوعات'] },
  { id: 'web', name: 'مواقع ومتاجر', kw: ['موقع', 'متجر', 'ووردبريس', 'ووكومرس', 'سله', 'شوبيفاي', 'لاندنج', 'صفحه هبوط', 'html', 'css', 'سيو', 'استضافه', 'دومين', 'ويب'] },
  { id: 'dev', name: 'برمجة وتطوير', kw: ['برمجه', 'مبرمج', 'تطبيق', 'ابليكيشن', 'react', 'python', 'php', 'laravel', 'node', 'api', 'بوت', 'سكربت', 'قاعده بيانات', 'اوتوميشن', 'كود', 'خطا'] },
  { id: 'video', name: 'فيديو ومونتاج', kw: ['فيديو', 'مونتاج', 'مونتير', 'ريلز', 'تيك توك', 'يوتيوب', 'انيميشن', 'موشن', 'ai', 'ذكاء اصطناعي', 'اعلان مرئي'] },
  { id: 'marketing', name: 'تسويق', kw: ['تسويق', 'اعلان', 'حملات', 'ميديا باير', 'انستقرام', 'فيسبوك', 'تيك توك', 'نسبه التحويل'] },
  { id: 'content', name: 'كتابة وترجمة', kw: ['كتابه', 'محتوي', 'مقال', 'ترجمه', 'مترجم', 'اكاديمي', 'مراجعه', 'ايميلات'] },
  { id: 'audio', name: 'صوتيات', kw: ['صوت', 'تعليق صوتي', 'تسجيل', 'بودكاست', 'موسيقي', 'فويس اوفر'] },
  { id: 'data', name: 'بيانات', kw: ['بيانات', 'داتا', 'اكسل', 'excel', 'جمع بيانات', 'سكرابينج', 'قوايم'] },
  { id: 'business', name: 'أعمال ومحاسبة', kw: ['محاسب', 'محاسبي', 'ميزانيه', 'قوايم ماليه', 'عروض سعر', 'دراسه جدوي', 'استشاره', 'دفتره'] }
];

function textOf(item) {
  return norm([item.title, item.description, (item.keywords || []).join(' ')].join(' '));
}

function proposalCount(item) {
  const n = item.proposals != null ? item.proposals : item.comments;
  return n == null ? null : Number(n);
}

function matchedKeywords(item) {
  const t = textOf(item);
  return S.keywords.filter(k => {
    const nk = norm(k);
    return nk && t.includes(nk);
  });
}

/* خمسات بتبعت تصنيف كل طلب جاهز في الصفحة، فبناخد تصنيفها هو الأول
   وتخمين الكلمات بيفضل للطلبات القديمة اللي اتسحبت قبل كده. */
const CAT_SLUG_TO_PLAN = {
  programming: 'dev', designing: 'design', 'video-design': 'video',
  marketing: 'marketing', writing: 'content', business: 'business',
  'ai-machine-learning': 'dev', 'data-entry': 'data', translation: 'content',
  audio: 'audio', 'video-audio': 'audio'
};

function categoryOf(item) {
  if (item.cat_slug) {
    return { id: CAT_SLUG_TO_PLAN[item.cat_slug] || '', name: item.cat_name || item.cat_slug, slug: item.cat_slug };
  }
  const tTitle = norm(item.title || '');
  const tBody = norm([item.description, (item.keywords || []).join(' ')].join(' '));
  let best = null, bestScore = 0;
  CATEGORIES.forEach(c => {
    let score = 0;
    c.kw.forEach(k => {
      const nk = norm(k);
      if (!nk) return;
      if (tTitle.includes(nk)) score += 3;
      else if (tBody.includes(nk)) score += 1;
    });
    if (score > bestScore) { bestScore = score; best = c; }
  });
  return best;
}

/* ============================================================
   5. filters & render
   ============================================================ */
const F = { q: '', sort: 'new', cat: '', onlyMatch: false, onlySaved: false, kw: null, page: 1 };
const PAGE_SIZE = 12;

function visibleItems() {
  let list = DATA.items.slice();
  if (F.q.trim()) {
    const q = norm(F.q);
    const words = q.split(' ').filter(Boolean);
    list = list.filter(it => {
      const t = textOf(it);
      return words.every(w => t.includes(w));
    });
  }
  if (F.cat) list = list.filter(it => {
    if (it.cat_slug) return it.cat_slug === F.cat;
    const c = categoryOf(it);
    return c && (c.id === F.cat || c.slug === F.cat);
  });
  if (F.onlyMatch) list = list.filter(it => matchedKeywords(it).length > 0);
  if (F.onlySaved) list = list.filter(it => S.bookmarks.includes(it.id));
  if (F.kw) list = list.filter(it => matchedKeywords(it).some(k => norm(k) === norm(F.kw)));

  const t = (it) => new Date(it.posted_at || 0).getTime();
  const cm = (it) => { const n = proposalCount(it); return n == null ? 9999 : n; };
  if (F.sort === 'new') list.sort((a, b) => t(b) - t(a));
  if (F.sort === 'old') list.sort((a, b) => t(a) - t(b));
  if (F.sort === 'lowcomp') list.sort((a, b) => cm(a) - cm(b) || t(b) - t(a));
  if (F.sort === 'hot') list.sort((a, b) => cm(b) - cm(a) || t(b) - t(a));
  return list;
}

function renderStats() {
  const all = DATA.items;
  const dayAgo = Date.now() - 86400000;
  const fresh = all.filter(i => new Date(i.posted_at || 0).getTime() > dayAgo).length;
  const matched = all.filter(i => matchedKeywords(i).length > 0).length;
  const lowComp = all.filter(i => { const n = proposalCount(i); return n != null && n <= 15; }).length;
  const doneCount = Object.keys(S.done).length;
  const listedCount = all.filter(i => i.listed !== false).length;
  $('#stats').innerHTML = `
    <div class="stat"><b>${all.length}</b><span>طلب في الأرشيف</span></div>
    <div class="stat"><b>${listedCount}</b><span>ظهر في آخر سحب</span></div>
    <div class="stat hot"><b>${fresh}</b><span>جديد آخر ٢٤ ساعة</span></div>
    <div class="stat good"><b>${matched}</b><span>مطابق لكلماتك</span></div>
    <div class="stat"><b>${lowComp}</b><span>عروض قليلة (١٥ عرض أو أقل)</span></div>
    <div class="stat"><b>${doneCount}</b><span>قدّمت فيها عرض</span></div>`;
}

function renderKwBar() {
  const bar = $('#kwBar');
  const counts = {};
  DATA.items.forEach(it => matchedKeywords(it).forEach(k => { counts[k] = (counts[k] || 0) + 1; }));
  const list = S.keywords.slice().sort((a, b) => (counts[b] || 0) - (counts[a] || 0));
  bar.innerHTML = list.map(k => {
    const on = F.kw && norm(F.kw) === norm(k);
    return `<button class="chip ${on ? 'on' : ''} ${counts[k] ? '' : 'zero'}" data-kw="${esc(k)}">
      ${esc(k)} <span class="n">${counts[k] || 0}</span>
    </button>`;
  }).join('') + `<button class="chip" id="chipAll">كل الطلبات</button>`;
  bar.querySelectorAll('[data-kw]').forEach(b => b.onclick = () => {
    F.kw = (F.kw && norm(F.kw) === norm(b.dataset.kw)) ? null : b.dataset.kw;
    F.page = 1;
    render();
  });
  const all = $('#chipAll');
  if (all) all.onclick = () => { F.kw = null; render(); };
}

function renderCatSelect() {
  const sel = $('#cat');
  if (!sel) return;
  const counts = {};
  const names = {};
  DATA.items.forEach(it => {
    if (!it.cat_slug) return;
    counts[it.cat_slug] = (counts[it.cat_slug] || 0) + 1;
    if (!names[it.cat_slug]) names[it.cat_slug] = it.cat_name || it.cat_slug;
  });
  const slugs = Object.keys(counts).sort((a, b) => counts[b] - counts[a]);
  const opts = slugs.length
    ? slugs.map(s => `<option value="${esc(s)}">${esc(names[s])} (${counts[s]})</option>`)
    : CATEGORIES.map(c => `<option value="${esc(c.id)}">${esc(c.name)}</option>`);
  sel.innerHTML = `<option value="">كل التصنيفات</option>` + opts.join('');
  sel.value = F.cat;
}

function cardHtml(it) {
  const hits = matchedKeywords(it);
  const cat = categoryOf(it);
  const saved = S.bookmarks.includes(it.id);
  const done = S.done[it.id];
  const offers = proposalCount(it);
  const compTag = offers == null
    ? `<span class="tag">عدد العروض غير معروف</span>`
    : (offers <= 15
      ? `<span class="tag low">${offers} عرض</span>`
      : `<span class="tag comp">${offers} عرض</span>`);
  const hasText = !!(S.texts[it.id] || '').trim();
  const img = S.images[it.id];
  const initial = (cat ? cat.name : it.title || '؟').trim().charAt(0);
  return `<article class="card ${hits.length ? 'matched' : ''} ${done ? 'done' : ''}" data-id="${esc(it.id)}">
    <div class="thumb">
      ${img ? `<img src="${img}" alt="صورة ${esc(it.title)}">` : `<span class="ph">${esc(initial)}</span>`}
      <button class="add" data-img="${esc(it.id)}">${img ? 'تغيير الصورة' : 'إضافة صورة'}</button>
    </div>
    <div class="card-top">
      <h3><a href="${esc(it.url)}" target="_blank" rel="noopener">${esc(it.title)}</a></h3>
      <button class="star ${saved ? 'on' : ''}" data-star="${esc(it.id)}" title="حفظ">
        <svg viewBox="0 0 24 24" class="i" ${saved ? 'fill="currentColor"' : 'fill="none"'}><path d="m12 3.5 2.7 5.6 6.1.8-4.5 4.3 1.1 6-5.4-2.9-5.4 2.9 1.1-6L3.2 9.9l6.1-.8z"/></svg>
      </button>
    </div>
    <div class="tags">
      ${cat ? `<span class="tag">${cat.name}</span>` : ''}
      ${hits.slice(0, 4).map(k => `<span class="tag hit">${esc(k)}</span>`).join('')}
      ${compTag}
      ${it.listed === false ? `<span class="tag">مش في آخر سحب</span>` : ''}
      ${hasText ? `<span class="tag low">فيه نص محفوظ</span>` : ''}
      ${done ? `<span class="tag low">قدّمت عرض</span>` : ''}
    </div>
    <div class="card-meta">
      <span>نُشر ${timeAgo(it.posted_at)}</span>
      ${it.last_activity_at && it.last_activity_at !== it.posted_at ? `<span class="sep">•</span><span>آخر تفاعل ${timeAgo(it.last_activity_at)}</span>` : ''}
    </div>
    <div class="card-foot">
      <button class="btn primary" data-write="${esc(it.id)}">
        <svg viewBox="0 0 24 24" class="i"><path d="M4 20h4l10-10-4-4L4 16z"/><path d="m14 6 4 4"/></svg>
        اكتب عرض
      </button>
      <a class="btn ghost" href="${esc(it.url)}" target="_blank" rel="noopener">افتح على خمسات</a>
    </div>
  </article>`;
}

function renderPager(pages, total) {
  const el = $('#pager');
  if (!el) return;
  if (total === 0) { el.innerHTML = ''; return; }
  const btn = (label, page, cls, disabled) =>
    `<button class="${cls || ''}" data-page="${page}" ${disabled ? 'disabled' : ''}>${label}</button>`;
  let html = btn('السابق', F.page - 1, '', F.page === 1);
  const windowPages = [];
  for (let p = 1; p <= pages; p++) {
    if (p === 1 || p === pages || Math.abs(p - F.page) <= 1) windowPages.push(p);
  }
  let last = 0;
  windowPages.forEach(p => {
    if (last && p - last > 1) html += '<button disabled>…</button>';
    html += btn(String(p), p, p === F.page ? 'on' : '', false);
    last = p;
  });
  html += btn('التالي', F.page + 1, '', F.page === pages);
  html += `<span class="info">صفحة ${F.page} من ${pages}</span>`;
  el.innerHTML = html;
  el.querySelectorAll('[data-page]').forEach(b => b.onclick = () => {
    const p = Number(b.dataset.page);
    if (!p || p < 1 || p > pages || p === F.page) return;
    F.page = p;
    render();
    window.scrollTo({ top: 0, behavior: 'smooth' });
  });
}

function pickImage(id) {
  const input = document.createElement('input');
  input.type = 'file';
  input.accept = 'image/*';
  input.onchange = () => {
    const file = input.files && input.files[0];
    if (!file) return;
    const reader = new FileReader();
    reader.onload = () => {
      const img = new Image();
      img.onload = () => {
        const maxW = 520;
        const scale = Math.min(1, maxW / img.width);
        const canvas = document.createElement('canvas');
        canvas.width = Math.round(img.width * scale);
        canvas.height = Math.round(img.height * scale);
        canvas.getContext('2d').drawImage(img, 0, 0, canvas.width, canvas.height);
        try {
          S.images[id] = canvas.toDataURL('image/jpeg', 0.72);
          save.images();
          render();
          toast('اتحفظت الصورة في متصفحك');
        } catch (e) {
          toast('المساحة في المتصفح امتلت. امسح صور قديمة الأول.');
        }
      };
      img.src = reader.result;
    };
    reader.readAsDataURL(file);
  };
  input.click();
}

function render() {
  renderCatSelect();
  renderStats();
  renderKwBar();
  const list = visibleItems();
  const pages = Math.max(1, Math.ceil(list.length / PAGE_SIZE));
  if (F.page > pages) F.page = pages;
  if (F.page < 1) F.page = 1;
  const start = (F.page - 1) * PAGE_SIZE;
  const pageItems = list.slice(start, start + PAGE_SIZE);
  const grid = $('#list');
  grid.innerHTML = pageItems.map(cardHtml).join('');
  $('#empty').hidden = list.length > 0;
  $('#listCount').textContent = `${list.length} من ${DATA.items.length}`;
  $('#listTitle').textContent = F.kw ? `طلبات فيها «${F.kw}»` : 'الطلبات';
  renderPager(pages, list.length);

  grid.querySelectorAll('[data-star]').forEach(b => b.onclick = () => {
    const id = b.dataset.star;
    const i = S.bookmarks.indexOf(id);
    if (i >= 0) S.bookmarks.splice(i, 1); else S.bookmarks.push(id);
    save.bookmarks(); render();
  });
  grid.querySelectorAll('[data-write]').forEach(b => b.onclick = () => openComposer(b.dataset.write));
  grid.querySelectorAll('[data-img]').forEach(b => b.onclick = () => pickImage(b.dataset.img));
}

/* ============================================================
   6. proposal generator (offline, keyword-driven)
   ============================================================ */
const PLANS = {
  design: ['أجهّز لك اتجاهين أو تلاتة للشكل قبل ما نختار، عشان نضرب صح من أول مرة', 'أنفّذ التصميم النهائي بمقاسات جاهزة للطباعة أو للنشر', 'أعدّل لحد ما الشكل يعجبك، وتستلم الملفات المفتوحة كمان'],
  web: ['أراجع المطلوب وأبعتلك خطة عمل ومدة واضحة قبل ما نبدأ', 'أنفّذ الشغل على نسخة تجريبية تشوفها وتجرّبها قبل النشر', 'أسلّم الموقع شغّال ومختبر على الموبايل والكمبيوتر'],
  dev: ['أفهم التفاصيل وأقسّم الشغل لمهام صغيرة لكل واحدة مدة محددة', 'أنفّذ وأختبر كل جزء قبل ما أنتقل للي بعده', 'أسلّم الكود موثّق ومعاه خطوات التشغيل'],
  video: ['أرتّب السكربت والمشاهد قبل التنفيذ عشان نقلّل دورات المراجعة', 'أنفّذ النسخة الأولى بالمونتاج والموشن المطلوب', 'أعدّل الإيقاع والألوان لحد النسخة النهائية الجاهزة للنشر'],
  marketing: ['أراجع الوضع الحالي وأحدد الجمهور والرسالة بدقة', 'أجهّز خطة الحملات والمحتوى بمقاييس واضحة', 'أتابع النتائج وأعدّل أسبوعيًا مع تقرير بسيط'],
  content: ['أقرأ المادة كاملة وأرتّب الملاحظات على مواضعها في الملف', 'أراجع المنهجية والمصادر والتوثيق وأحدد كل تعارض أو تكرار', 'أسلّم ملاحظات محددة مع صياغة بديلة لكل تعديل، مرتبة بالأولوية'],
  audio: ['أجهّز النص ونبرة القراءة المناسبة للاستخدام', 'أسجّل بجودة استوديو وأنقّي الصوت', 'أسلّم الملفات بالصيغ اللي تحتاجها'],
  data: ['أحدد الحقول والمصادر المطلوبة بدقة قبل الجمع', 'أجمع البيانات وأراجعها مراجعة مزدوجة', 'أسلّم ملف منظّم وجاهز للاستخدام'],
  business: ['أراجع المستندات والحسابات الحالية', 'أجهّز الملفات بالقوالب المطلوبة', 'أسلّم مع شرح مختصر لكل بند'],
  general: ['أفهم المطلوب بالتفصيل وأقترح خطة ومدة قبل البدء', 'أنفّذ على مراحل وتشوف كل مرحلة قبل اللي بعدها', 'أعدّل حسب ملاحظاتك لحد التسليم النهائي']
};

/* إشارات مبنية على الكلمات الدلالية: كل إشارة بتضيف خطوة، ومخرج، وسؤال.
   ده اللي بيخلّي العرض مبني على كلمات الطلب نفسه مش على قالب عام. */
const SIGNALS = [
  { k: ['ووردبريس', 'ووكومرس', 'wordpress', 'woocommerce'], name: 'موقع ووردبريس', step: 'أركّب القالب وأظبط الإضافات وأختبر السرعة والموبايل', out: 'موقع ووردبريس سريع وجاهز تديره من لوحة التحكم', ask: 'الاستضافة والدومين موجودين ولا محتاج أرشحلك الأنسب؟' },
  { k: ['متجر', 'سلة', 'شوبيفاي', 'shopify', 'salla'], name: 'متجر إلكتروني', step: 'أجهّز المتجر بالمنتجات وطرق الدفع والشحن وربط الدومين', out: 'متجر جاهز للبيع مع شرح لإدارة الطلبات', ask: 'المنتجات جاهزة بصورة ووصف، ولا محتاج نساعدك في تجهيزها؟' },
  { k: ['لاندنج', 'هبوط'], name: 'صفحة هبوط', step: 'أكتب هيكل الصفحة ورسالة العرض وأختبرها على الموبايل', out: 'صفحة هبوط سريعة بهدف واحد واضح', ask: 'عندك هوية وألوان متحددة ولا أبني الشكل من الأول؟' },
  { k: ['موقع الكتروني', 'موقع ويب', 'ويبسايت', 'انشاء موقع', 'تصميم موقع', 'موقع شركة'], name: 'موقع', step: 'أبني الصفحات وأربطها وأختبرها على المتصفحات والموبايل', out: 'موقع كامل ومختبر مع نسخة تجريبية قبل النشر', ask: 'الصفحات المطلوبة محددة ولا نتفق على الهيكل مع بعض؟' },
  { k: ['تسويق', 'اعلان', 'اعلانات', 'حملات', 'حملة اعلانية', 'ميديا باير', 'نسبه التحويل', 'متابعين'], name: 'تسويق وإعلانات', step: 'أحدد الجمهور والرسالة وأجهّز خطة الحملة بميزانية ومقاييس واضحة', out: 'خطة حملات جاهزة للتنفيذ مع تقرير نتائج دوري', ask: 'الميزانية الشهرية للإعلانات في حدود كام، والجمهور مستهدف جوه مصر ولا بره؟' },
  { k: ['react', 'next', 'laravel', 'php', 'node', 'python', 'بايثون', 'api', 'بوت', 'سكربت', 'برنامج', 'نظام', 'crm', 'تطبيق', 'ابليكيشن'], name: 'نظام/برمجة', step: 'أفصل الواجهة عن قاعدة البيانات وأختبر كل حالة قبل التسليم', out: 'كود منظم وموثّق مع خطوات التشغيل', ask: 'في نظام قديم محتاج نربط بيه ولا نبدأ من الصفر؟' },
  { k: ['شعار', 'لوجو', 'logo'], name: 'شعار', step: 'أشتغل على اتجاهين للشعار وأظبطه بأسود وأبيض وبالمقاسات الصغيرة', out: 'الشعار بصيغ SVG وPNG وبمقاسات السوشيال', ask: 'في ألوان أو رموز معينة حابب تكون في الشعار؟' },
  { k: ['هوية', 'براند', 'brand'], name: 'هوية بصرية', step: 'أجهّز الألوان والخطوط واستخدام الشعار في التطبيقات', out: 'دليل هوية مختصر: ألوان، خطوط، وطريقة استخدام الشعار', ask: 'الهوية لمشروع جديد ولا تطوير لهوية موجودة؟' },
  { k: ['واجهة', 'واجهات', 'ui', 'ux', 'figma'], name: 'تصميم واجهات', step: 'أصمّم الشاشات الأساسية وأظبط نسخة الموبايل', out: 'واجهات جاهزة للتسليم على Figma بكل حالات الشاشة', ask: 'في هوية موجودة ألتزم بها ولا أبني الشكل من الأول؟' },
  { k: ['بوست', 'منشور', 'سوشيال', 'انستقرام', 'فيسبوك', 'تيك توك'], name: 'تصاميم سوشيال', step: 'أجهّز التصاميم بمقاسات كل منصة مع نسخة قابلة للتعديل', out: 'التصاميم بكل مقاسات النشر وملفات مفتوحة', ask: 'المحتوى والنصوص جاهزة ولا محتاج صياغة كمان؟' },
  { k: ['طباعة', 'مطبوعات', 'بروشور', 'منيو', 'كارت', 'فلاير', 'pdf'], name: 'مطبوعات', step: 'أجهّز الملف بهوامش القص وعلامات الطباعة وأتأكد من الألوان', out: 'ملف جاهز للطباعة CMYK أو PDF حسب الاستخدام', ask: 'الطباعة عند مطبعة معينة ليها مقاسات محددة؟' },
  { k: ['فيديو', 'مونتاج', 'مونتير', 'ريلز', 'شورتس', 'يوتيوب'], name: 'مونتاج فيديو', step: 'أرتّب المشاهد وأظبط الإيقاع والموسيقى والترجمة لو محتاج', out: 'الفيديو النهائي بالصيغة والمقاس اللي تحتاجه', ask: 'المادة الخام جاهزة ومرفوعة ولا محتاج نجيبها من مصدر تاني؟' },
  { k: ['موشن', 'انيميشن', 'افتر', 'after'], name: 'موشن جرافيك', step: 'أعمل الستوري بورد وأظبط الحركة على الصوت أو الموسيقى', out: 'ملف موشن جرافيك نهائي مع نسخة سريعة للنشر', ask: 'المدة النهائية محددة؟ والفيديو أفقي ولا ريلز؟' },
  { k: ['صوت', 'تعليق صوتي', 'معلق', 'فويس', 'بودكاست'], name: 'تعليق صوتي', step: 'أسجّل باللهجة المطلوبة وأعيد أي جزء فيه خطأ من غير ما تدفع تاني', out: 'تسجيل نقي بالصيغة اللي تحتاجها مع تعديلات النسخة', ask: 'النص جاهز ولا محتاج أظبطه للقراءة الصوتية؟' },
  { k: ['مقال', 'محتوي', 'كتابة', 'سكربت', 'سيناريو'], name: 'كتابة محتوى', step: 'أبحث وأكتب مسودة أولى وأراجعها لغويًا قبل التسليم', out: 'نص أصلي مع مصادر وتعديلين مجانيين', ask: 'في نبرة أو جمهور معين تحب النص يكلّمهم؟' },
  { k: ['ترجمة', 'مترجم', 'caption', 'subtitle'], name: 'ترجمة', step: 'أترجم وأراجع المصطلحات وأظبط التوقيت لو ترجمة فيديو', out: 'ترجمة مراجعة بشرية بصيغة SRT أو نص حسب طلبك', ask: 'الترجمة للعرض ولا للطباعة؟ ومحتاج توقيت مع الفيديو؟' },
  { k: ['بيانات', 'داتا', 'اكسل', 'excel', 'استجابات', 'استبيان', 'سكرابينج'], name: 'بيانات', step: 'أحدد الحقول وأجمع البيانات وأراجع عيّنة عشوائية للتأكد', out: 'ملف منظم Excel/CSV جاهز للتحليل', ask: 'في شروط معينة للبيانات المقبولة عشان تتقبل منك؟' },
  { k: ['ذكاء', 'اصطناعي', 'ai', 'gpt', 'chatgpt'], name: 'ذكاء اصطناعي', step: 'أجرّب الحل على بياناتك الحقيقية وأظبط النتيجة قبل التسليم', out: 'حل شغال مع شرح استخدامه وتعديله', ask: 'في بيانات أو نماذج جاهزة أشتغل عليها؟' },
  { k: ['محاسب', 'محاسبي', 'فاتورة', 'فواتير', 'ميزانية', 'ميزانيه', 'قوائم ماليه', 'دفتره'], name: 'محاسبة', step: 'أراجع الأرصدة وأجهّز القوائم وأتأكد من تطابق الإجماليات', out: 'ملفات محاسبية مرتبة مع شرح مختصر لكل بند', ask: 'النظام محاسبي معين شغال عليه ولا نبدأ من ملف جديد؟' },
  { k: ['بحث', 'اكاديمي', 'مراجعة', 'ماجستير', 'دكتوراه', 'ورقة'], name: 'مراجعة أكاديمية', step: 'أقرأ المادة كاملة وأرتّب الملاحظات على مواضعها مع التوثيق', out: 'ملاحظات محددة بالأولوية مع صياغة بديلة لكل تعديل', ask: 'في دليل تنسيق أو جامعة معينة لازم ألتزم بيها؟' },
  { k: ['مساعد افتراضي', 'مساعد', 'اداري', 'إداري', 'virtual assistant'], name: 'متابعة إدارية', step: 'أرتّب المهام في نظام واضح وأبعت تقرير دوري', out: 'لوحة متابعة منظمة وتحديثات منتظمة', ask: 'الأدوات اللي شغال عليها إيه؟ (Sheets، Notion، Trello…)' }
];

function looseText(value) {
  return norm(value).split(' ').map(w => w.replace(/^و(?=.{3,})/, '')).join(' ');
}

function signalsOf(item) {
  const rawTitle = item.title || '';
  const rawExtra = [item.description, (item.keywords || []).join(' ')].join(' ');
  const title = norm(rawTitle) + ' ' + looseText(rawTitle);
  const extra = norm(rawExtra) + ' ' + looseText(rawExtra);
  const found = [];
  SIGNALS.forEach(sig => {
    let score = 0;
    sig.k.forEach(k => {
      const nk = norm(k);
      if (!nk) return;
      if (title.includes(nk)) score += 2;
      else if (extra.includes(nk)) score += 1;
    });
    if (score > 0) found.push({ sig, score });
  });
  found.sort((a, b) => b.score - a.score);
  return found.slice(0, 2).map(f => f.sig);
}

/* الكلمات الدلالية اللي العرض بيتبني عليها: كلمات الطلب نفسه */
function keyTerms(item, limit) {
  const own = (item.keywords || []).filter(Boolean);
  const fromTitle = norm(item.title || '').split(' ').filter(w => w.length > 2 && !STOP.has(w));
  const out = [];
  const seen = new Set();
  own.concat(fromTitle).forEach(w => {
    const n = norm(w);
    if (!n || seen.has(n) || STOP.has(n)) return;
    seen.add(n);
    out.push(w.replace(/^و(?=.{3,})/, ''));
  });
  return out.slice(0, limit || 6);
}

const STOP = new Set(('من في على عن الى إلى مع او أو ثم لكن ان أن إن لا ما هو هي هم كان كانت يكون هذا هذه ذلك تلك الذي التي اللي كل بعض عند بعد قبل بين حتى لنا لي له لها لهم عليه عليها فيه فيها منه منها نفس جدا ايضا أيضا كمان ممكن عايز عاوز محتاج مطلوب اريد أريد يرجى فضلك لو سمحت عشان علشان لان لأن حابب ياريت خلال حسب بدون غير سوى حول ضد نحو منذ الان الآن جديد جديدة محترف محترفة شخص خبرة ممتاز عالي جودة بشكل بأسلوب بأفضل افضل أفضل').split(' '));

const isLatin = (s) => /^[A-Za-z]/.test(String(s || ''));

const OPENERS = {
  pro: () => 'أهلاً،',
  friendly: () => 'أهلاً،',
  short: () => 'أهلاً،'
};

function cleanDesc(s) {
  return String(s || '')
    .replace(/\r/g, '')
    .replace(/https?:\/\/\S+/g, '')
    .replace(/[ \t]+/g, ' ')
    .trim();
}

function requirements(item, max, pasted) {
  const raw = cleanDesc(pasted || '');
  if (!raw) return [];
  const cleaned = raw
    .replace(/([.؟!؛])\s*/g, '$1\n')
    .replace(/،\s+/g, '،\n')
    .replace(/\n{2,}/g, '\n');
  const parts = cleaned
    .split('\n')
    .map(p => p.replace(/^[\s\-•*●–—]+/, '').replace(/[،.\s]+$/, '').trim())
    .filter(p => p.length >= 18 && p.length <= 200)
    .filter(p => !(/:$/.test(p) && p.length < 80))
    .filter(p => !/^(السلام|أهلا|اهلا|مرحبا|تحياتي|شكرا|لو سمحت)/.test(p));
  const seen = new Set();
  const out = [];
  for (const p of parts) {
    const k = norm(p).slice(0, 36);
    if (seen.has(k)) continue;
    seen.add(k);
    out.push(p);
    if (out.length >= max) break;
  }
  if (!out.length) {
    const first = raw.split(/[.؟!]/)[0].trim();
    if (first.length > 20) out.push(first.slice(0, 160));
  }
  return out;
}

function buildProposal(item, opts) {
  const cat = categoryOf(item);
  const catId = cat ? cat.id : '';
  const coreCats = ['design', 'web', 'dev', 'video', 'marketing', 'content', 'audio', 'data', 'business'];
  const plan = (PLANS[catId] || PLANS.general).slice();
  const tone = opts.tone || 'pro';
  const len = opts.len || 'm';
  const pasted = (opts.text || '').trim();
  const reqs = requirements(item, len === 'l' ? 4 : len === 's' ? 2 : 3, pasted);
  const links = (S.profile.links || []).filter(l => (opts.links || []).includes(l.id));
  const bio = (S.profile.bio || '').trim();
  const skills = (S.profile.skills || '').split('\n').map(s => s.trim()).filter(Boolean);
  const signals = signalsOf(item);
  const terms = keyTerms(item, 6);

  const steps = [];
  signals.forEach(s => { if (s.step && steps.length < 2) steps.push(s.step); });
  const overlaps = (a, b) => {
    const ta = new Set(norm(a).split(' ').filter(w => w.length > 3));
    return norm(b).split(" ").filter(w => w.length > 3 && ta.has(w)).length >= 2;
  };
  plan.forEach(p => {
    if (steps.length >= 3) return;
    if (steps.some(existing => overlaps(existing, p))) return;
    steps.push(p);
  });
  const outs = signals.map(s => s.out).filter(Boolean).slice(0, 4);
  const ask = (signals[0] && signals[0].ask) || 'لو بعتلي أي تفاصيل ناقصة، أجهّزلك عرض سعر ومدة مكتوبين قبل ما نبدأ.';
  const focus = signals.map(s => s.name).filter(Boolean);
  const title = String(item.title || '').replace(/[.،\s]+$/, '');

  const lines = [];
  lines.push(OPENERS[tone]());

  if (tone === 'short') {
    lines.push(`شفت طلبك بخصوص «${title}» وأقدر أنفّذه لك.`);
    lines.push(`خطة الشغل: ${steps.slice(0, 2).join('، وبعدها ')}.`);
    if (opts.price || opts.days) {
      lines.push([opts.price ? `السعر: ${opts.price}` : '', opts.days ? `المدة: ${opts.days}` : ''].filter(Boolean).join('، ') + '.');
    }
    lines.push(ask);
    return lines.join('\n');
  }

  lines.push(`قرأت طلبك بخصوص «${title}» وأقدر أنفّذه لك بالشكل اللي محتاجه.`);
  if (focus.length) {
    lines.push(`المطلوب واضح: ${focus.join(' + ')}.`);
  }

  if (reqs.length) {
    lines.push('اللي فهمته من طلبك:');
    reqs.forEach(r => lines.push(`• ${r}`));
  }

  lines.push('خطة التنفيذ اللي أقترحها:');
  steps.forEach((p, i) => lines.push(`${i + 1}. ${p}`));

  if (outs.length) {
    lines.push('هتستلم:');
    outs.forEach(o => lines.push(`• ${o}`));
  }

  if (len !== 's' && coreCats.includes(catId)) {
    const relSkills = skills.slice(0, 4).join('، ');
    if (bio || relSkills) {
      lines.push(`الخلفية: ${bio}${relSkills ? ` أهم أدواتي: ${relSkills}.` : ''}`);
    }
  }

  if (tone !== 'short') {
    lines.push('وقبل ما نلتزم بأي حاجة، أقدر أعملك عيّنة صغيرة أو نموذج أولي على جزء من الشغل تشوف منه المستوى بنفسك.');
  }

  if (opts.price || opts.days) {
    const bits = [];
    if (opts.price) bits.push(`السعر: ${opts.price}`);
    if (opts.days) bits.push(`المدة: ${opts.days}`);
    lines.push(bits.join('، ') + '.');
  } else if (tone !== 'short') {
    lines.push('السعر والمدة بنحددهم بدقة أول ما أعرف التفاصيل النهائية، وأقدر أبدأ فورًا بعد الاتفاق.');
  }

  if (links.length && coreCats.includes(catId)) {
    lines.push('أعمال سابقة تقدر تشوفها:');
    links.forEach(l => lines.push(`• ${l.name}: ${l.url}`));
  }

  if (len === 'l') {
    lines.push('أنا متابع الشغل خطوة بخطوة وببعت تحديثات، وممكن نتفق على مراجعتين مجانيتين بعد التسليم للتأكد إن كل حاجة زي ما طلبت.');
  }

  lines.push(ask);
  return lines.join('\n');
}

/* ============================================================
   7. AI
   ============================================================ */
function aiReady() { return !!(S.ai.key && S.ai.key.trim()); }

function aiPrompt(item, opts) {
  const cat = categoryOf(item);
  const links = (S.profile.links || []).filter(l => (opts.links || []).includes(l.id));
  const toneMap = { pro: 'احترافي ورسمي', friendly: 'ودّي ومباشر', short: 'مختصر جدًا' };
  const lenMap = { s: 'قصير (٦٠ إلى ٩٠ كلمة)', m: 'متوسط (١٢٠ إلى ١٨٠ كلمة)', l: 'مفصّل (٢٥٠ كلمة)' };
  return `اكتب عرضًا واحدًا جاهزًا للنشر كتعليق على طلب في مجتمع خمسات.

الطلب:
- العنوان: ${item.title}
- الوصف: ${cleanDesc(opts.text || '').slice(0, 1500) || '(غير متوفر، اعتمد على العنوان)'}
- الكلمات الدلالية المستخرجة من الطلب: ${keyTerms(item, 8).join('، ') || '(مفيش)'}
- التصنيف: ${cat ? cat.name : 'غير محدد'}
- عدد العروض الحالية: ${proposalCount(item) == null ? 'غير معروف' : proposalCount(item)}
- نشره: ${item.posted_at ? fmtDate(item.posted_at) : 'غير معروف'}

بياناتي:
- نبذة: ${S.profile.bio || ''}
- مهارات: ${(S.profile.skills || '').split('\n').filter(Boolean).join('، ')}
- أعمال أذكرها: ${links.map(l => l.name + ' (' + l.url + ')').join('، ') || 'بدون روابط'}
${opts.price ? `- السعر المقترح: ${opts.price}\n` : ''}${opts.days ? `- المدة المقترحة: ${opts.days}\n` : ''}
المطلوب:
- النبرة: ${toneMap[opts.tone] || toneMap.pro}
- الطول: ${lenMap[opts.len] || lenMap.m}
- عربي فصيح بسيط ومهني، بدون مبالغات وبدون وعود مبالغ فيها.
- اذكر خطوات تنفيذ محددة مربوطة بما طلبه العميل بالضبط.
- اقترح عينة أو نموذج أولي، واسأل سؤالًا واحدًا في النهاية.
- لا تكتب أي شرح أو مقدمات أو عناوين، النص النهائي فقط بدون علامات اقتباس.`;
}

async function aiGenerate(item, opts) {
  const prompt = aiPrompt(item, opts);
  const provider = S.ai.provider;

  if (provider === 'gemini') {
    const model = (S.ai.model || 'gemini-2.5-flash').replace(/^models\//, '');
    const url = `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(model)}:generateContent?key=${encodeURIComponent(S.ai.key.trim())}`;
    const res = await fetch(url, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        contents: [{ role: 'user', parts: [{ text: prompt }] }],
        generationConfig: { temperature: 0.8, maxOutputTokens: 1200 }
      })
    });
    const j = await res.json().catch(() => ({}));
    if (!res.ok) throw new Error((j.error && j.error.message) || `فشل الاتصال (${res.status})`);
    const parts = (j.candidates && j.candidates[0] && j.candidates[0].content && j.candidates[0].content.parts) || [];
    const text = parts.map(p => p.text || '').join('').trim();
    if (!text) throw new Error('المزوّد رجّع رد فاضي. جرّب موديل تاني.');
    return text;
  }

  const base = (S.ai.base || 'https://api.openai.com/v1').replace(/\/+$/, '');
  const model = S.ai.model || 'gpt-4o-mini';
  const res = await fetch(base + '/chat/completions', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Authorization: 'Bearer ' + S.ai.key.trim() },
    body: JSON.stringify({
      model,
      temperature: 0.8,
      messages: [
        { role: 'system', content: 'أنت مستقل عربي محترف على منصة خمسات. تكتب عروضًا مقنعة وقصيرة. ترد بالنص النهائي فقط.' },
        { role: 'user', content: prompt }
      ]
    })
  });
  const j = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error((j.error && j.error.message) || `فشل الاتصال (${res.status})`);
  const text = (j.choices && j.choices[0] && j.choices[0].message && j.choices[0].message.content || '').trim();
  if (!text) throw new Error('المزوّد رجّع رد فاضي.');
  return text;
}

async function aiListModels() {
  if (!aiReady()) throw new Error('حط مفتاح API الأول.');
  if (S.ai.provider !== 'gemini') throw new Error('جلب الموديلات متاح لمزوّد Gemini. للمزوّد التاني اكتب اسم الموديل يدويًا.');
  const res = await fetch(`https://generativelanguage.googleapis.com/v1beta/models?key=${encodeURIComponent(S.ai.key.trim())}`);
  const j = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error((j.error && j.error.message) || `فشل (${res.status})`);
  const names = (j.models || [])
    .filter(m => (m.supportedGenerationMethods || []).includes('generateContent'))
    .map(m => m.name.replace(/^models\//, ''));
  return names;
}

/* ============================================================
   8. composer
   ============================================================ */
let currentItem = null;

function openComposer(id) {
  const item = DATA.items.find(i => i.id === id);
  if (!item) return;
  currentItem = item;
  $('#cTitle').textContent = item.title;
  const cat = categoryOf(item);
  $('#cMeta').innerHTML = `
    ${cat ? `<span>${cat.name}</span>` : ''}
    <span>${timeAgo(item.posted_at)}</span>
    ${proposalCount(item) != null ? `<span>${proposalCount(item)} عرض</span>` : ''}
    ${S.done[item.id] ? `<span style="color:var(--ok)">قدّمت عرض ${fmtDate(S.done[item.id])}</span>` : ''}`;
  $('#cReq').value = S.texts[item.id] || '';
  $('#cOpen').href = item.url;
  const terms = keyTerms(item, 6);
  const kwEl = $('#cKw');
  if (kwEl) {
    kwEl.innerHTML = terms.length
      ? '<span class="kwlabel">الكلمات الدلالية اللي العرض بيتبني عليها:</span> ' +
        terms.map(t => `<span class="tag hit">${esc(t)}</span>`).join('')
      : '';
  }

  const wrap = $('#cLinks');
  wrap.innerHTML = (S.profile.links || []).map(l => `
    <label><input type="checkbox" value="${esc(l.id)}" checked> ${esc(l.name)}</label>`).join('') || '<span class="hint">ضيف روابط أعمالك من الإعدادات.</span>';

  $('#cAiHint').textContent = aiReady()
    ? 'الذكاء الاصطناعي جاهز بالمفتاح المحفوظ في المتصفح.'
    : 'مولّد الذكاء الاصطناعي بيتفعّل لما تحط مفتاحك في الإعدادات. التوليد العادي شغال من غير إنترنت.';

  $('#composer').classList.add('open');
  $('#composer').setAttribute('aria-hidden', 'false');
  $('#scrim').hidden = false;
  regenerate();
}

/* العرض بيتولّد تلقائيًا أول ما تفتح الطلب، ومن نص الطلب وكلماته */
function regenerate() {
  if (!currentItem) return;
  const opts = composerOpts();
  $('#cOut').value = buildProposal(currentItem, opts);
  $('#cStatus').textContent = 'العرض ده اتولّد محليًا من عنوان الطلب وكلماته الدلالية، بدون إنترنت. عدّله براحتك قبل النسخ، أو اضغط «بالذكاء الاصطناعي» لو عندك مفتاح.';
}

function closeComposer() {
  $('#composer').classList.remove('open');
  $('#composer').setAttribute('aria-hidden', 'true');
  $('#scrim').hidden = true;
}

function composerOpts() {
  return {
    text: $('#cReq').value.trim(),
    tone: $('#cTone').value,
    len: $('#cLen').value,
    price: $('#cPrice').value.trim(),
    days: $('#cDays').value.trim(),
    links: Array.from($('#cLinks').querySelectorAll('input:checked')).map(i => i.value)
  };
}

async function copyText(text) {
  try {
    await navigator.clipboard.writeText(text);
    return true;
  } catch (e) {
    const ta = document.createElement('textarea');
    ta.value = text;
    ta.style.position = 'fixed';
    ta.style.opacity = '0';
    document.body.appendChild(ta);
    ta.select();
    let ok = false;
    try { ok = document.execCommand('copy'); } catch (err) {}
    document.body.removeChild(ta);
    return ok;
  }
}

function toast(msg) {
  const t = $('#toast');
  t.textContent = msg;
  t.classList.add('show');
  clearTimeout(t._h);
  t._h = setTimeout(() => t.classList.remove('show'), 2200);
}

/* ============================================================
   9. settings
   ============================================================ */
function renderSettings() {
  const tags = $('#kwTags');
  tags.innerHTML = S.keywords.map(k => `<span class="tag rm" data-rm="${esc(k)}">${esc(k)} <span>×</span></span>`).join('');
  tags.querySelectorAll('[data-rm]').forEach(el => el.onclick = () => {
    S.keywords = S.keywords.filter(k => k !== el.dataset.rm);
    save.keywords(); renderSettings(); render();
  });
  $('#pBio').value = S.profile.bio || '';
  $('#pSkills').value = S.profile.skills || '';
  $('#pLinks').value = (S.profile.links || []).map(l => `${l.name} | ${l.url}`).join('\n');
  $('#aiProvider').value = S.ai.provider || 'gemini';
  $('#aiModel').value = S.ai.model || '';
  $('#aiKey').value = S.ai.key || '';
  $('#aiPersist').checked = !!LS.get('kr_ai_persist', false);
  $('#aiBase').value = S.ai.base || '';
  $('#aiBaseWrap').hidden = S.ai.provider !== 'openai';
  $('#fontRange').value = S.ui.font || 16;
  $('#fontVal').textContent = S.ui.font || 16;
  $('#aiStatus').textContent = aiReady() ? 'فيه مفتاح محفوظ.' : 'مفيش مفتاح محفوظ (اختياري).';
}

function applyUi() {
  document.documentElement.setAttribute('data-theme', S.ui.theme);
  document.documentElement.style.setProperty('--fs', (S.ui.font || 16) + 'px');
}

/* ============================================================
   10. wiring
   ============================================================ */
function wire() {
  $('#search').addEventListener('input', e => { F.q = e.target.value; F.page = 1; render(); });
  $('#sort').addEventListener('change', e => { F.sort = e.target.value; F.page = 1; render(); });
  $('#cat').addEventListener('change', e => { F.cat = e.target.value; F.page = 1; render(); });
  $('#onlyMatch').addEventListener('change', e => { F.onlyMatch = e.target.checked; F.page = 1; render(); });
  $('#onlySaved').addEventListener('change', e => { F.onlySaved = e.target.checked; F.page = 1; render(); });

  $('#btnTheme').onclick = () => {
    S.ui.theme = S.ui.theme === 'dark' ? 'light' : 'dark';
    save.ui(); applyUi();
  };
  $('#btnSettings').onclick = () => { renderSettings(); $('#settingsModal').hidden = false; };
  $('#btnAdd').onclick = () => { $('#addModal').hidden = false; };
  $('#btnRefresh').onclick = async () => {
    $('#syncInfo').textContent = 'بيحدّث…';
    await loadData();
    render(); renderSync();
    toast('تم تحديث البيانات من آخر سحب على خمسات');
  };

  $$('[data-close]').forEach(b => b.onclick = () => { $('#' + b.dataset.close).hidden = true; });
  $$('.modal').forEach(m => m.addEventListener('click', e => { if (e.target === m) m.hidden = true; }));
  $('#scrim').onclick = closeComposer;
  $('#cClose').onclick = closeComposer;

  $('#cGen').onclick = () => {
    if (!currentItem) return;
    S.texts[currentItem.id] = composerOpts().text;
    save.texts();
    regenerate();
  };

  ['#cTone', '#cLen', '#cPrice', '#cDays'].forEach(sel => {
    const el = $(sel);
    if (el) el.addEventListener('change', regenerate);
  });
  let reqTimer = null;
  $('#cReq').addEventListener('input', () => {
    clearTimeout(reqTimer);
    reqTimer = setTimeout(regenerate, 500);
  });

  $('#cAi').onclick = async () => {
    if (!currentItem) return;
    if (!aiReady()) { $('#cStatus').textContent = 'محتاج مفتاح API في الإعدادات الأول.'; return; }
    const btn = $('#cAi');
    btn.disabled = true;
    $('#cStatus').textContent = 'بيكتب العرض بالذكاء الاصطناعي…';
    try {
      const opts = composerOpts();
      S.texts[currentItem.id] = opts.text;
      save.texts();
      const text = await aiGenerate(currentItem, opts);
      $('#cOut').value = text;
      $('#cStatus').textContent = 'العرض جاهز من ' + (S.ai.provider === 'gemini' ? 'Gemini' : 'المزوّد') + '. راجعه قبل النسخ.';
    } catch (e) {
      $('#cStatus').textContent = 'خطأ: ' + e.message;
    } finally {
      btn.disabled = false;
    }
  };

  const promptBtn = $('#cPrompt');
  if (promptBtn) promptBtn.onclick = async () => {
    if (!currentItem) return;
    const ok = await copyText(aiPrompt(currentItem, composerOpts()));
    toast(ok ? 'اتنسخ البرومبت. الصقه في ChatGPT أو Gemini وارجع النص هنا.' : 'النسخ فشل');
  };

  $('#cCopy').onclick = async () => {
    const text = $('#cOut').value.trim();
    if (!text) { toast('مفيش عرض لتنسخه. اضغط توليد الأول.'); return; }
    const ok = await copyText(text);
    toast(ok ? 'تم نسخ العرض' : 'النسخ فشل، حدد النص وانسخه يدويًا');
  };

  $('#cCopyOpen').onclick = async () => {
    const text = $('#cOut').value.trim();
    if (text) await copyText(text);
    if (currentItem) window.open(currentItem.url, '_blank', 'noopener');
    toast('تم نسخ العرض وفتح الطلب');
  };

  $('#cDone').onclick = () => {
    if (!currentItem) return;
    S.done[currentItem.id] = new Date().toISOString();
    save.done();
    toast('تم تعليم الطلب كـ«قدّمت عرض»');
    openComposer(currentItem.id);
    render();
  };

  /* settings */
  $('#kwInput').addEventListener('keydown', e => {
    if (e.key !== 'Enter') return;
    const v = e.target.value.trim();
    if (!v) return;
    if (!S.keywords.some(k => norm(k) === norm(v))) S.keywords.push(v);
    e.target.value = '';
    save.keywords(); renderSettings(); render();
  });
  $('#pBio').addEventListener('change', e => { S.profile.bio = e.target.value; save.profile(); });
  $('#pSkills').addEventListener('change', e => { S.profile.skills = e.target.value; save.profile(); });
  $('#pLinks').addEventListener('change', e => {
    S.profile.links = e.target.value.split('\n').map(line => {
      const [name, url] = line.split('|').map(s => (s || '').trim());
      if (!name || !url) return null;
      return { id: name.toLowerCase().replace(/\s+/g, '-'), name, url };
    }).filter(Boolean);
    save.profile();
  });

  $('#aiProvider').addEventListener('change', e => {
    S.ai.provider = e.target.value;
    save.ai();
    $('#aiBaseWrap').hidden = S.ai.provider !== 'openai';
  });
  $('#aiModel').addEventListener('change', e => { S.ai.model = e.target.value; save.ai(); });
  $('#aiKey').addEventListener('change', e => {
    S.ai.key = e.target.value.trim();
    storeAiKey(S.ai.key, $('#aiPersist').checked);
    $('#aiStatus').textContent = !S.ai.key
      ? 'المفتاح فاضي.'
      : ($('#aiPersist').checked ? 'المفتاح محفوظ في المتصفح.' : 'المفتاح للجلسة بس، وهيتشال لما تقفل التاب.');
  });
  $('#aiPersist').addEventListener('change', e => {
    LS.set('kr_ai_persist', e.target.checked);
    storeAiKey(S.ai.key, e.target.checked);
    $('#aiStatus').textContent = e.target.checked
      ? 'المفتاح هيتحفظ في المتصفح.'
      : 'المفتاح للجلسة بس، وهيتشال لما تقفل التاب.';
  });
  $('#aiClear').onclick = () => {
    clearAiKey();
    $('#aiKey').value = '';
    $('#aiStatus').textContent = 'اتمسح المفتاح من المتصفح.';
  };
  $('#aiBase').addEventListener('change', e => { S.ai.base = e.target.value; save.ai(); });

  $('#aiModels').onclick = async () => {
    $('#aiStatus').textContent = 'بيجيب الموديلات…';
    try {
      const names = await aiListModels();
      $('#aiStatus').innerHTML = names.length
        ? 'الموديلات المتاحة: ' + names.slice(0, 12).map(n => `<button class="chip" data-model="${esc(n)}">${esc(n)}</button>`).join(' ')
        : 'مفيش موديلات رجعت.';
      $$('[data-model]').forEach(b => b.onclick = () => {
        $('#aiModel').value = b.dataset.model;
        S.ai.model = b.dataset.model; save.ai();
        $('#aiStatus').textContent = 'تم اختيار ' + b.dataset.model;
      });
    } catch (e) { $('#aiStatus').textContent = 'خطأ: ' + e.message; }
  };

  $('#aiTest').onclick = async () => {
    if (!currentItem) { $('#aiStatus').textContent = 'افتح طلب الأول عشان نجرّب عليه.'; return; }
    $('#aiStatus').textContent = 'بيجرّب…';
    try {
      await aiGenerate(currentItem, { tone: 'short', len: 's', price: '', days: '', links: [] });
      $('#aiStatus').textContent = 'الاتصال شغال ✅';
    } catch (e) { $('#aiStatus').textContent = 'فشل: ' + e.message; }
  };

  $('#fontRange').addEventListener('input', e => {
    S.ui.font = Number(e.target.value);
    $('#fontVal').textContent = S.ui.font;
    save.ui(); applyUi();
  });

  $('#exportState').onclick = () => {
    const blob = new Blob([JSON.stringify({ keywords: S.keywords, profile: S.profile, ai: { ...S.ai, key: '' }, bookmarks: S.bookmarks, done: S.done, manual: S.manual }, null, 2)], { type: 'application/json' });
    const a = document.createElement('a');
    a.href = URL.createObjectURL(blob);
    a.download = 'khamsat-radar-settings.json';
    a.click();
  };

  $('#resetState').onclick = () => {
    if (!confirm('هيتشال كل حاجة محفوظة في المتصفح: الكلمات، الملف، المفتاح، المحفوظات. متأكد؟')) return;
    ['kr_keywords', 'kr_profile', 'kr_ai', 'kr_ui', 'kr_bookmarks', 'kr_done', 'kr_manual', 'kr_texts', 'kr_images', 'kr_ai_persist', 'kr_ai_key', 'kr_ai_key_session'].forEach(LS.del);
    location.reload();
  };

  /* manual add */
  $('#addSave').onclick = () => {
    const title = $('#addTitle').value.trim();
    const desc = $('#addDesc').value.trim();
    const url = $('#addUrl').value.trim();
    if (!title) { toast('اكتب عنوان الطلب'); return; }
    const item = {
      id: 'm-' + Date.now(),
      title, description: desc, url: url || 'https://khamsat.com/community/requests',
      author: 'إضافة يدوية', author_url: '', keywords: [],
      posted_at: new Date().toISOString(), last_activity_at: new Date().toISOString(),
      comments: null
    };
    S.manual.push(item); save.manual();
    DATA.items.push({ ...item, source: 'manual' });
    $('#addTitle').value = ''; $('#addDesc').value = ''; $('#addUrl').value = '';
    $('#addModal').hidden = true;
    render();
    toast('تمت إضافة الطلب');
  };

  document.addEventListener('keydown', e => {
    if (e.key === '/' && document.activeElement.tagName !== 'INPUT' && document.activeElement.tagName !== 'TEXTAREA') {
      e.preventDefault(); $('#search').focus();
    }
    if (e.key === 'Escape') { closeComposer(); $$('.modal').forEach(m => m.hidden = true); }
  });
}

function renderSync() {
  const s = DATA.syncedAt ? fmtDate(DATA.syncedAt) : '—';
  const listed = DATA.items.filter(i => i.listed !== false).length;
  $('#syncInfo').textContent = `آخر سحب من خمسات: ${s}`;
  $('#footSync').textContent = s;
  const t = DATA.syncedAt ? new Date(DATA.syncedAt).getTime() : 0;
  const hours = t ? (Date.now() - t) / 3600000 : 999;
  const el = $('#staleNote');
  if (hours > 36) {
    const days = Math.floor(hours / 24);
    el.hidden = false;
    el.textContent = `آخر سحب من خمسات كان ${days >= 1 ? 'من ' + days + ' يوم' : Math.floor(hours) + ' ساعة'}. `
      + 'السحب التلقائي المفروض يشتغل مرة كل يوم؛ لو الرقم ده قديم، بص على صفحة التشغيل: '
      + 'https://github.com/mahmoud-gala-dev/khamsat-radar/actions';
  } else {
    el.hidden = true;
  }
  const cnt = $('#listCount');
  if (cnt && !cnt.textContent) cnt.textContent = `${listed} من ${DATA.items.length}`;
}

/* ============================================================
   11. boot
   ============================================================ */
async function boot() {
  applyUi();
  renderCatSelect();
  $('#list').innerHTML = Array.from({ length: 6 }).map(() => '<div class="skeleton"></div>').join('');
  await loadData();
  wire();
  renderSync();
  render();

  /* deep links: ?request=<id> يفتح العرض، ?settings=1 يفتح الإعدادات */
  const params = new URLSearchParams(location.search);
  const rid = params.get('request');
  if (rid && DATA.items.some(i => i.id === rid)) openComposer(rid);
  if (params.get('settings') === '1') { renderSettings(); $('#settingsModal').hidden = false; }
}

window.KR = { render, openComposer, buildProposal, get data() { return DATA; } };
boot();
})();
