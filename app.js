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
      } else {
        map.set(it.id, { ...it, description: '', keywords: [], comments: null, source: 'feed' });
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

function matchedKeywords(item) {
  const t = textOf(item);
  return S.keywords.filter(k => {
    const nk = norm(k);
    return nk && t.includes(nk);
  });
}

function categoryOf(item) {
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
  if (F.cat) list = list.filter(it => { const c = categoryOf(it); return c && c.id === F.cat; });
  if (F.onlyMatch) list = list.filter(it => matchedKeywords(it).length > 0);
  if (F.onlySaved) list = list.filter(it => S.bookmarks.includes(it.id));
  if (F.kw) list = list.filter(it => matchedKeywords(it).some(k => norm(k) === norm(F.kw)));

  const t = (it) => new Date(it.posted_at || 0).getTime();
  const cm = (it) => (it.comments == null ? 9999 : it.comments);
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
  const lowComp = all.filter(i => i.comments != null && i.comments <= 15).length;
  const doneCount = Object.keys(S.done).length;
  $('#stats').innerHTML = `
    <div class="stat"><b>${all.length}</b><span>طلب محمّل</span></div>
    <div class="stat hot"><b>${fresh}</b><span>جديد آخر ٢٤ ساعة</span></div>
    <div class="stat good"><b>${matched}</b><span>مطابق لكلماتك</span></div>
    <div class="stat"><b>${lowComp}</b><span>تفاعل قليل (١٥ تعليق أو أقل)</span></div>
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
  sel.innerHTML = `<option value="">كل التصنيفات</option>` +
    CATEGORIES.map(c => `<option value="${c.id}">${c.name}</option>`).join('');
  sel.value = F.cat;
}

function cardHtml(it) {
  const hits = matchedKeywords(it);
  const cat = categoryOf(it);
  const saved = S.bookmarks.includes(it.id);
  const done = S.done[it.id];
  const compTag = it.comments == null
    ? `<span class="tag">التعليقات غير معروفة</span>`
    : (it.comments <= 15
      ? `<span class="tag low">${it.comments} تعليق</span>`
      : `<span class="tag comp">${it.comments} تعليق</span>`);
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
   6. proposal generator (offline)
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

const isLatin = (s) => /^[A-Za-z]/.test(String(s || ''));

const OPENERS = {
  pro: (n) => n ? (isLatin(n) ? `أهلاً ${n}،` : `أهلاً أستاذ ${n}،`) : 'أهلاً،',
  friendly: (n) => n ? `أهلاً ${n}،` : 'أهلاً،',
  short: (n) => n ? `أهلاً ${n}،` : 'أهلاً،'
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
  const coreCats = ['design', 'web', 'dev', 'video', 'marketing'];
  const plan = PLANS[catId] || PLANS.general;
  const tone = opts.tone || 'pro';
  const len = opts.len || 'm';
  const name = firstName(item.author);
  const pasted = (opts.text || '').trim();
  const reqs = requirements(item, len === 'l' ? 4 : len === 's' ? 2 : 3, pasted);
  const links = (S.profile.links || []).filter(l => (opts.links || []).includes(l.id));
  const bio = (S.profile.bio || '').trim();
  const skills = (S.profile.skills || '').split('\n').map(s => s.trim()).filter(Boolean);

  const lines = [];
  lines.push(OPENERS[tone](name));

  if (tone === 'short') {
    lines.push(`شفت طلبك بخصوص «${item.title}» وقدر أنفّذه لك.`);
    if (reqs[0]) lines.push(`أهم نقطة عندي: ${reqs[0]}`);
    lines.push(`خطة الشغل: ${plan[0]}، وبعدها ${plan[1]}، وفي الآخر ${plan[2]}.`);
  } else {
    lines.push(`قرأت طلبك بخصوص «${item.title}» وأفهم إنك محتاج شغل منفّذ بدقة ومن غير لف ودوران.`);
    if (reqs.length) {
      lines.push('اللي فهمته من طلبك:');
      reqs.forEach(r => lines.push(`• ${r}`));
    }
    lines.push('خطة التنفيذ اللي أقترحها:');
    plan.forEach((p, i) => lines.push(`${i + 1}. ${p}`));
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

  lines.push(tone === 'short'
    ? 'تحب أبدأ بالعينة؟'
    : 'لو حابب، ابعتلي التفاصيل الناقصة وأنا أجهّزلك عرض سعر ومدة مكتوبين قبل ما نبدأ.');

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
- التصنيف: ${cat ? cat.name : 'غير محدد'}
- صاحب الطلب: ${item.author || 'غير معروف'}
- عدد التعليقات الحالية: ${item.comments == null ? 'غير معروف' : item.comments}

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
    <span>${esc(item.author || '')}</span>
    ${cat ? `<span>${cat.name}</span>` : ''}
    <span>${timeAgo(item.posted_at)}</span>
    ${item.comments != null ? `<span>${item.comments} تعليق</span>` : ''}
    ${S.done[item.id] ? `<span style="color:var(--ok)">قدّمت عرض ${fmtDate(S.done[item.id])}</span>` : ''}`;
  $('#cReq').value = S.texts[item.id] || '';
  $('#cOpen').href = item.url;
  $('#cOut').value = '';
  $('#cStatus').textContent = '';

  const wrap = $('#cLinks');
  wrap.innerHTML = (S.profile.links || []).map(l => `
    <label><input type="checkbox" value="${esc(l.id)}" checked> ${esc(l.name)}</label>`).join('') || '<span class="hint">ضيف روابط أعمالك من الإعدادات.</span>';

  $('#cAiHint').textContent = aiReady()
    ? 'الذكاء الاصطناعي جاهز بالمفتاح المحفوظ في المتصفح.'
    : 'مولّد الذكاء الاصطناعي بيتفعّل لما تحط مفتاحك في الإعدادات. التوليد العادي شغال من غير إنترنت.';

  $('#composer').classList.add('open');
  $('#composer').setAttribute('aria-hidden', 'false');
  $('#scrim').hidden = false;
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
    toast('تم تحديث البيانات من آخر مزامنة');
  };

  $$('[data-close]').forEach(b => b.onclick = () => { $('#' + b.dataset.close).hidden = true; });
  $$('.modal').forEach(m => m.addEventListener('click', e => { if (e.target === m) m.hidden = true; }));
  $('#scrim').onclick = closeComposer;
  $('#cClose').onclick = closeComposer;

  $('#cGen').onclick = () => {
    if (!currentItem) return;
    const opts = composerOpts();
    S.texts[currentItem.id] = opts.text;
    save.texts();
    const text = buildProposal(currentItem, opts);
    $('#cOut').value = text;
    $('#cStatus').textContent = 'اتولّد محليًا بدون إنترنت. عدّل براحتك قبل النسخ.';
  };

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
    ['kr_keywords', 'kr_profile', 'kr_ai', 'kr_ui', 'kr_bookmarks', 'kr_done', 'kr_manual', 'kr_texts', 'kr_images'].forEach(LS.del);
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
  $('#syncInfo').textContent = `تفاصيل آخر مزامنة: ${s}`;
  $('#footSync').textContent = s;
  const t = DATA.syncedAt ? new Date(DATA.syncedAt).getTime() : 0;
  const hours = t ? (Date.now() - t) / 3600000 : 999;
  const el = $('#staleNote');
  if (hours > 12) {
    el.hidden = false;
    el.textContent = `آخر مزامنة للتفاصيل كانت ${Math.floor(hours)} ساعة فاتت. أي طلب جديد مش موجود هنا: افتحه من خمسات واضغط «إضافة طلب» والصق نصه، وبعدها تقدر تكتب عليه عرض.`;
  } else {
    el.hidden = true;
  }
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
