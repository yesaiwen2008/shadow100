// ==========================================================================
// 课程文本：生词（核心 / 拓展 / 专有名词等放在同一个文件里）+ 歌词（课文原文，可随播放同步）
//   · 练习页两个按钮「生词」「歌词」，默认全部关闭，点开才显示，一次只开一个；录音时也可以看着歌词跟读
//   · 导入：首页「导入生词/歌词」，一次选多个 TXT，按文件名自动识别类型和课号
// 数据存在课程对象里：vocabText（字符串）、lyrics（字符串）
// 需要在 db.js、privacy.js（escHtml）之后、app.js 之前加载。
// ==========================================================================

const TEXT_TABS = {
  vocab:  { field: 'vocabText', label: '生词', icon: '📝' },
  lyrics: { field: 'lyrics',    label: '歌词', icon: '🎵' }
};
const TEXT_SIZE_KEY = 'shadow_text_size';
const TEXT_SIZE_MIN = 14, TEXT_SIZE_MAX = 36, TEXT_SIZE_DEFAULT = 20;   // 默认就比较大
const TEXT_MAX_FILE = 1024 * 1024;                                       // 单个文本文件上限 1MB

let activeTextTab = null;     // null = 全部关闭（每次进入课程都重置）
let curLyrics = null;         // 当前已解析的歌词
let lrcActive = -1;           // 当前高亮的歌词行
let lrcLockUntil = 0;         // 用户手动滑动后，暂停自动滚动到这个时间点

// ---------- 字号 ----------
function loadTextSize() {
  try {
    const v = parseInt(localStorage.getItem(TEXT_SIZE_KEY), 10);
    if (v >= TEXT_SIZE_MIN && v <= TEXT_SIZE_MAX) return v;
  } catch (e) {}
  return TEXT_SIZE_DEFAULT;
}
let textSize = loadTextSize();

function applyTextSize() {
  const panel = document.getElementById('text-panel');
  if (panel) panel.style.setProperty('--ts', textSize + 'px');
}
function changeTextSize(delta) {
  textSize = Math.max(TEXT_SIZE_MIN, Math.min(TEXT_SIZE_MAX, textSize + delta));
  try { localStorage.setItem(TEXT_SIZE_KEY, String(textSize)); } catch (e) {}
  applyTextSize();
}

// ==========================================================================
// 歌词解析：直接吃网上下载的现成 LRC，常见写法都支持：
//   · [mm:ss.xx] / [mm:ss.xxx] / [mm:ss] / [mm:ss:xx] / 一行多个时间标签 / [offset:ms]
//   · 元信息行 [ti:] [ar:] [al:] [by:] 等自动忽略；逐词标签 <00:12.90> 自动去掉
//   · 英文和中文用【同一个时间标签】各占一行 → 合并成一句（中文显示在英文下面）
//   · 纯中文行紧跟在英文行后面（时间稍晚几秒）→ 同样并成翻译
//   · 同一行里“英文 + 中文”连在一起 → 自动拆开
//   · 没有任何时间标签 → 当普通课文显示（不同步）
//   · 没带时间标签的行（比如单独一行的翻译）并到上一句下面；第一句之前的行当小标题
// ==========================================================================
const LRC_LEAD = /^((?:\[\d{1,3}:\d{1,2}(?:[.:]\d{1,3})?\]\s*)+)(.*)$/;
const LRC_TAG = /\[(\d{1,3}):(\d{1,2})(?:[.:](\d{1,3}))?\]/g;
const LRC_META = /^\[(?:ti|ar|al|by|au|length|re|ve|tool|la|#)\s*[:：]/i;
const LRC_WORDTAG = /<\d{1,3}:\d{1,2}(?:[.:]\d{1,3})?>/g;
const CJK_ANY = /[\u3400-\u9fff\uf900-\ufaff]/;
const LATIN_ANY = /[A-Za-z]/;
const isCjkOnly = t => CJK_ANY.test(t) && !LATIN_ANY.test(t);

// 同一行里“英文 + 中文”连在一起：拆成 [英文, 中文]；拆不开（或不像翻译）就原样返回
function splitInlineBilingual(text) {
  const m = CJK_ANY.exec(text);
  if (!m || m.index < 3) return [text];
  const en = text.slice(0, m.index).replace(/[\s\-–—:：|\/]+$/, '');
  const zh = text.slice(m.index).trim();
  if (!/[A-Za-z]{2,}/.test(en) || !zh) return [text];
  const zhLike = (zh.match(/[\u3400-\u9fff\uf900-\ufaff，。！？、；：“”‘’（）…—\s]/g) || []).length;
  if (zhLike / zh.length < 0.6) return [text];       // 英文句子里只是夹了个中文词，不拆
  return [en, zh];
}

function parseLyrics(raw) {
  const lines = String(raw || '').replace(/^\uFEFF/, '').split(/\r?\n/);
  const entries = [], head = [], plain = [];
  let offset = 0, anyTime = false, lastExtra = null;

  lines.forEach(line => {
    const t = line.trim();
    if (!t) return;
    const om = /^\[offset\s*:\s*([+-]?\d+)\s*\]/i.exec(t);
    if (om) { offset = parseInt(om[1], 10) / 1000; return; }
    if (LRC_META.test(t)) return;

    const lead = LRC_LEAD.exec(t);
    if (lead) {
      anyTime = true;
      const clean = lead[2].replace(LRC_WORDTAG, '').replace(/\s+/g, ' ').trim();
      const parts = splitInlineBilingual(clean);
      const content = parts[0];
      const extra = parts.slice(1);
      lastExtra = extra;
      if (!content) return;                           // 只有时间没有文字的行：忽略
      const tags = lead[1].match(LRC_TAG) || [];
      tags.forEach(tag => {
        LRC_TAG.lastIndex = 0;
        const m = LRC_TAG.exec(tag);
        LRC_TAG.lastIndex = 0;
        const frac = m[3] ? parseFloat('0.' + m[3]) : 0;
        const time = Math.max(0, parseInt(m[1], 10) * 60 + parseInt(m[2], 10) + frac - offset);
        entries.push({ time, text: content, extra });
      });
    } else {
      plain.push(t);
      if (lastExtra) lastExtra.push(t); else head.push(t);
    }
  });

  if (!anyTime || entries.length === 0) return { synced: false, lines: plain };

  entries.forEach(e => { e.extra = e.extra.slice(); });   // 一行多标签时各自独立，免得合并时互相影响
  entries.sort((a, b) => a.time - b.time);

  // 合并：同一时刻的中英文行 / 紧跟在英文后面的纯中文行 → 并成一句
  const merged = [];
  entries.forEach(e => {
    const prev = merged[merged.length - 1];
    if (prev) {
      const dt = e.time - prev.time;
      const sameMoment = dt < 0.05;
      const zhAfterEn = isCjkOnly(e.text) && LATIN_ANY.test(prev.text) && dt <= 12;   // 纯中文行紧跟在英文行后面 = 翻译
      if (sameMoment && isCjkOnly(prev.text) && LATIN_ANY.test(e.text)) {     // 中文在前、英文在后：以英文为主
        e.time = prev.time;
        e.extra = [prev.text, ...prev.extra, ...e.extra];
        merged[merged.length - 1] = e;
        return;
      }
      if (sameMoment || zhAfterEn) { prev.extra.push(e.text, ...e.extra); return; }
    }
    merged.push(e);
  });
  return { synced: true, entries: merged, head };
}

// 二分查找：当前时间应该高亮哪一句（略微提前 0.25 秒，视觉上更跟手）
function lyricIndexAt(entries, t) {
  const x = t + 0.25;
  let lo = 0, hi = entries.length - 1, ans = -1;
  while (lo <= hi) {
    const mid = (lo + hi) >> 1;
    if (entries[mid].time <= x) { ans = mid; lo = mid + 1; } else { hi = mid - 1; }
  }
  return ans;
}

function lessonText(field) {
  const l = currentLesson;
  if (!l) return '';
  const v = l[field];
  if (typeof v === 'string' && v.trim()) return v;
  if (field === 'vocabText') {            // 兼容开发中曾用过的旧字段（生词精 / 生词详细），合并显示
    const parts = [];
    if (typeof l.vocabBrief === 'string' && l.vocabBrief.trim()) parts.push('【生词精】\n' + l.vocabBrief.trim());
    if (typeof l.vocabDetail === 'string' && l.vocabDetail.trim()) parts.push('【生词详细】\n' + l.vocabDetail.trim());
    return parts.join('\n\n');
  }
  return typeof v === 'string' ? v : '';
}

// ==========================================================================
// 生词排版：
//   【核心生词】          ← 分类标题（单独一行，全角方括号）→ 醒目的小节标题，顶部出现快速跳转
//   1. word /音标/ 词性 释义   ← 顶格、以“序号.”开头 → 词条行（加粗）
//      例：英文例句 中文翻译   ← 以空格缩进 → 说明行（小一号、灰色）
//   其他行按普通文字显示，所以没按这个格式写的 TXT 也能正常看。
// ==========================================================================
const V_SEC_RE = /^【(.+?)】$/;
const V_HEAD_RE = /^\d+\s*[.、)）]\s*\S/;

function renderVocabBody(raw) {
  const lines = String(raw).replace(/\r\n?/g, '\n').split('\n');
  const secs = [];
  let html = '', blank = false;
  lines.forEach(line => {
    const t = line.replace(/\s+$/, '');
    if (!t.trim()) { blank = true; return; }
    const trimmed = t.trim();
    const sec = V_SEC_RE.exec(trimmed);
    if (sec) {
      const id = 'vsec-' + secs.length;
      secs.push({ id, name: sec[1], count: 0 });
      html += `<div class="v-sec" id="${id}">${escHtml(sec[1])}</div>`;
    } else if (/^[ \t\u3000]/.test(t)) {
      html += `<div class="v-sub">${escHtml(trimmed)}</div>`;
    } else if (V_HEAD_RE.test(trimmed)) {
      if (secs.length) secs[secs.length - 1].count++;
      html += `<div class="v-head">${escHtml(trimmed)}</div>`;
    } else {
      html += `<div class="v-line${blank && html ? ' gap' : ''}">${escHtml(trimmed)}</div>`;
    }
    blank = false;
  });
  return { html, secs };
}

// 点顶部的分类按钮，滚动到对应小节
function jumpVocabSec(id) {
  const body = document.getElementById('text-body');
  const el = document.getElementById(id);
  if (body && el) body.scrollTo({ top: Math.max(0, el.offsetTop - 6), behavior: 'smooth' });
}

function renderLyricsBody(raw) {
  curLyrics = parseLyrics(raw);
  lrcActive = -1;
  if (!curLyrics.synced) {
    return curLyrics.lines.map(t => `<div class="lrc-plain">${escHtml(t)}</div>`).join('');
  }
  let html = '';
  if (shadowMode !== 'original') {
    html += '<div class="lrc-note">正在跟读你自己的录音，歌词不同步，仅供阅读。</div>';
  }
  html += curLyrics.head.map(t => `<div class="lrc-head">${escHtml(t)}</div>`).join('');
  html += curLyrics.entries.map((e, i) =>
    `<div class="lrc-line" data-i="${i}">${escHtml(e.text)}`
    + e.extra.map(x => `<div class="lrc-extra">${escHtml(x)}</div>`).join('') + '</div>'
  ).join('');
  return html;
}

// 播放时同步高亮 + 自动滚动（用户手动滑动后 3.5 秒内不抢滚动）
function syncLyricsHighlight(force) {
  if (activeTextTab !== 'lyrics' || !curLyrics || !curLyrics.synced) return;
  const body = document.getElementById('text-body');
  if (!body) return;
  const audio = document.getElementById('audio');
  const idx = (shadowMode === 'original') ? lyricIndexAt(curLyrics.entries, audio.currentTime || 0) : -1;
  if (!force && idx === lrcActive) return;

  const prev = body.querySelector('.lrc-line.active');
  if (prev) prev.classList.remove('active');
  lrcActive = idx;
  if (idx < 0) return;
  const el = body.querySelector(`.lrc-line[data-i="${idx}"]`);
  if (!el) return;
  el.classList.add('active');
  if (force || Date.now() >= lrcLockUntil) {
    body.scrollTo({
      top: Math.max(0, el.offsetTop - body.clientHeight / 2 + el.offsetHeight / 2),
      behavior: force ? 'auto' : 'smooth'
    });
  }
}

// ==========================================================================
// 练习页：三个按钮 + 面板
// ==========================================================================
function toggleTextTab(tab) {
  activeTextTab = (activeTextTab === tab) ? null : tab;     // 录音中也可以打开/切换/关闭
  renderTextPanel();
}

// 面板内容没变就不重建，免得录音开始/结束时歌词滚动位置被重置
let panelKey = '';

// 录音时不隐藏文字：打开着的「生词 / 歌词」继续显示，歌词继续随播放同步，
// 另外在录音期间显示“录音中”提示条，并给页面加上 is-recording 标记（面板略微收矮，让停止按钮留在屏幕里）
function renderTextPanel() {
  const panel = document.getElementById('text-panel');
  const hint = document.getElementById('record-hint');

  document.querySelectorAll('#text-tabs button').forEach(b => {
    const t = b.dataset.tab;
    b.classList.toggle('active', t === activeTextTab);
    b.classList.toggle('empty', !lessonText(TEXT_TABS[t].field).trim());
  });

  hint.classList.toggle('hidden', !isRecording);
  document.body.classList.toggle('is-recording', !!isRecording);

  if (!activeTextTab || !currentLesson) { panel.style.display = 'none'; panelKey = ''; return; }

  const def = TEXT_TABS[activeTextTab];
  const raw = lessonText(def.field);
  const key = [activeTextTab, currentLesson.id, raw.length, raw.slice(0, 24), shadowMode].join('|');
  if (panelKey === key && panel.style.display === 'block') return;   // 内容没变：保持现状（含滚动位置）
  let body, chips = '';
  if (!raw.trim()) {
    body = `<div class="text-empty">这一课还没有导入「${def.label}」。<br>回到首页，点「📝 导入生词/歌词」导入。</div>`;
  } else if (activeTextTab === 'lyrics') {
    body = renderLyricsBody(raw);
  } else {
    const v = renderVocabBody(raw);
    body = v.html;
    if (v.secs.length >= 2) {
      chips = '<div class="v-chips">' + v.secs.map(x =>
        `<button onclick="jumpVocabSec('${x.id}')">${escHtml(x.name)}${x.count ? ` <i>${x.count}</i>` : ''}</button>`).join('') + '</div>';
    }
  }

  panel.innerHTML =
    `<div class="text-head"><span>${def.icon} ${def.label}</span>`
    + `<span class="size-ctl"><button onclick="changeTextSize(-2)" aria-label="缩小字号">A−</button>`
    + `<button onclick="changeTextSize(2)" aria-label="放大字号">A+</button></span></div>`
    + chips
    + `<div class="text-body" id="text-body">${body}</div>`;
  panel.style.display = 'block';
  panelKey = key;
  applyTextSize();
  if (activeTextTab === 'lyrics') syncLyricsHighlight(true);
}

// 点“开始录音”时：打开着的面板回到开头（歌词从第一句开始跟），
// 并把页面滚到“按钮 + 歌词 + 停止录音按钮”刚好都能看到的位置
function onRecordStartTexts() {
  if (!activeTextTab || !currentLesson) return;
  const body = document.getElementById('text-body');
  if (body) {
    body.scrollTop = 0;
    const act = body.querySelector('.lrc-line.active');
    if (act) act.classList.remove('active');
  }
  lrcActive = -1;
  document.getElementById('text-tabs').scrollIntoView({ behavior: 'smooth', block: 'start' });
}

function setupTexts() {
  // 播放进度 → 歌词高亮
  const audio = document.getElementById('audio');
  audio.addEventListener('timeupdate', () => syncLyricsHighlight(false));
  audio.addEventListener('seeked', () => syncLyricsHighlight(true));

  // 用户手动滑动歌词时，暂停自动滚动一会儿
  const panel = document.getElementById('text-panel');
  ['touchstart', 'wheel', 'mousedown'].forEach(ev =>
    panel.addEventListener(ev, () => { lrcLockUntil = Date.now() + 3500; }, { passive: true }));

  setupTextImport();
}

// ==========================================================================
// 导入：生词 / 歌词（TXT、LRC）
// ==========================================================================
const TEXT_TYPE_NAME = { vocab: '生词', lyrics: '歌词' };

// 按文件名识别类型（英文关键词用“前后不是字母”判断，这样 05_vocab.txt 这种下划线命名也能识别）
//   含「生词 / 词汇 / 单词」或 vocab → 生词；含「歌词 / 课文 / 原文 / 同步」或 .lrc → 歌词（中文关键词优先）
function detectTextType(name) {
  const n = String(name).toLowerCase();
  if (/\.lrc$/.test(n)) return 'lyrics';
  if (/生词|词汇|单词/.test(n)) return 'vocab';
  if (/歌词|课文|原文|同步/.test(n)) return 'lyrics';
  if (/(?:^|[^a-z])vocab(?:ulary)?(?![a-z])/.test(n)) return 'vocab';
  if (/(?:^|[^a-z])(?:lrc|lyrics?)(?![a-z])/.test(n)) return 'lyrics';
  return '';
}

// 课号：取文件名里的第一个数字（默认，和“导入语音”的规则一致），也可以选“最后一个数字”
function lessonNumFromName(name, rule) {
  const groups = String(name).replace(/\.[^.]+$/, '').match(/\d+/g);
  if (!groups) return null;
  return parseInt(rule === 'last' ? groups[groups.length - 1] : groups[0], 10);
}

function labelOfLesson(l) {
  return `${l.book}-${String(l.lesson).padStart(2, '0')} ${l.title || ''}`.trim();
}

// 内容像 LRC（有时间标签）：文件名里没写类型时，据此判断为歌词
function looksLikeLrc(text) {
  const lines = String(text).split(/\r?\n/).filter(l => l.trim());
  if (!lines.length) return false;
  const timed = lines.filter(l => /^\s*\[\d{1,3}:\d{1,2}(?:[.:]\d{1,3})?\]/.test(l)).length;
  return timed >= 3 && timed / lines.length >= 0.3;
}

// 去掉文件名里表示类型的字样（生词/歌词/课文…，英文 lrc/lyrics/vocab 只在前后不是字母时才算），再拿去和语音文件名比较
const TYPE_WORDS_RE = /生词|词汇|单词|歌词|课文|原文|同步|(^|[^a-z])(?:lrc|lyrics?|vocab(?:ulary)?)(?![a-z])/gi;
function stripTypeWords(s) { return String(s).replace(TYPE_WORDS_RE, (m, pre) => (pre !== undefined ? pre : '') + ' '); }
function normKey(s) { return String(s).toLowerCase().replace(/[^a-z0-9\u3400-\u9fff\uf900-\ufaff]+/g, ''); }

// 建立两张对应表：课号 → 课程；名称 → 课程（名称 = 导入语音时的文件名，和下载的 lrc/txt 同名时最准）
function buildLessonLookup(lessons) {
  const byNum = {}, byTitle = new Map();
  lessons.slice().sort((a, b) => a.id - b.id).forEach(l => {
    if (!byNum[l.lesson]) byNum[l.lesson] = l;
    const k = normKey(l.title || '');
    if (k.length >= 4) byTitle.set(k, byTitle.has(k) ? null : l);   // 重名则作废，避免误配
  });
  return { byNum, byTitle };
}

// 先看“去掉类型字样后的文件名”是否和某课的名称完全一致；否则按课号
function matchLessonForFile(name, lookup, numRule) {
  const base = String(name).replace(/\.[^.]+$/, '');
  const key = normKey(stripTypeWords(base));
  if (key.length >= 4) {
    const l = lookup.byTitle.get(key);
    if (l) return { lesson: l, how: 'name', num: l.lesson, status: 'ok' };
  }
  const num = lessonNumFromName(name, numRule);
  if (num === null) return { lesson: null, num: null, status: 'nonum' };
  const l = lookup.byNum[num];
  return l ? { lesson: l, how: 'num', num, status: 'ok' } : { lesson: null, num, status: 'nolesson' };
}

// 生成导入计划（只计算，不写库）
function planTextImport(files, lookup, fallbackType, numRule) {
  const rows = [];
  const upd = new Map();                      // lessonId -> { lesson, fields }
  const counts = { vocab: 0, lyrics: 0 };
  let overwrite = 0;

  files.forEach(f => {
    // 类型：文件名（.lrc / 关键词）→ 所在文件夹名（f.hint）→ 内容像 LRC → 默认类型
    const type = detectTextType(f.name) || (f.hint ? detectTextType(f.hint) : '') || (looksLikeLrc(f.text) ? 'lyrics' : '') || fallbackType || '';
    const row = { name: f.name, type, num: null, lesson: null, how: '', status: 'ok', note: '' };

    if (!type) { row.status = 'notype'; rows.push(row); return; }
    if (!f.text.trim()) { row.status = 'empty'; rows.push(row); return; }
    const mt = matchLessonForFile(f.name, lookup, numRule);
    row.num = mt.num;
    if (mt.status !== 'ok') { row.status = mt.status; rows.push(row); return; }

    const lesson = mt.lesson;
    const field = TEXT_TABS[type].field;
    row.lesson = lesson; row.how = mt.how;
    let u = upd.get(lesson.id);
    if (!u) { u = { lesson, fields: {} }; upd.set(lesson.id, u); }
    if (u.fields[field] !== undefined) row.note = '同一课同类型有多个文件，以后面的为准';
    else if (typeof lesson[field] === 'string' && lesson[field].trim()) { row.note = '覆盖已有内容'; overwrite++; }
    u.fields[field] = f.text.replace(/\r\n?/g, '\n').replace(/^\uFEFF/, '').replace(/\s+$/, '');
    counts[type]++;
    rows.push(row);
  });

  return { rows, updates: [...upd.values()].map(u => ({ id: u.lesson.id, fields: u.fields })), counts, overwrite };
}

let textImp = { files: [], lookup: { byNum: {}, byTitle: new Map() } };

// 把一段字节解码成文本：UTF-16（带 BOM）→ UTF-8 → GBK（网上下载的 lrc / Windows 记事本常见）
function decodeTextBuffer(buf) {
  const u8 = new Uint8Array(buf);
  if (u8[0] === 0xFF && u8[1] === 0xFE) return new TextDecoder('utf-16le').decode(buf).replace(/^\uFEFF/, '');
  if (u8[0] === 0xFE && u8[1] === 0xFF) return new TextDecoder('utf-16be').decode(buf).replace(/^\uFEFF/, '');
  try { return new TextDecoder('utf-8', { fatal: true }).decode(buf).replace(/^\uFEFF/, ''); }
  catch (e) {
    try { return new TextDecoder('gbk').decode(buf); }
    catch (e2) { return new TextDecoder('utf-8').decode(buf); }
  }
}

async function readTextFile(file) {
  if (file.size > TEXT_MAX_FILE) throw new Error(`「${file.name}」太大（超过 1MB）`);
  return decodeTextBuffer(await file.arrayBuffer());
}

async function loadTextFolderLessons() {
  const catId = parseInt(document.getElementById('text-category').value, 10);
  textImp.lookup = buildLessonLookup(await getLessonsByCategory(catId));
}

async function openTextImport() {
  const cats = await getAllCategories();
  const sel = document.getElementById('text-category');
  const keep = sel.value;
  sel.innerHTML = '';
  cats.forEach(c => {
    const o = document.createElement('option');
    o.value = c.id; o.textContent = c.name;
    sel.appendChild(o);
  });
  if (keep && cats.some(c => String(c.id) === keep)) sel.value = keep;
  textImp.files = [];
  document.getElementById('text-files').value = '';
  await loadTextFolderLessons();
  updateTextImportView();
  showView('texts');
}

function updateTextImportView() {
  const sumEl = document.getElementById('text-summary');
  const rowsEl = document.getElementById('text-rows');
  const btn = document.getElementById('btn-text-import');
  if (!textImp.files.length) { sumEl.innerHTML = ''; rowsEl.innerHTML = ''; btn.disabled = true; return; }

  const fallback = document.getElementById('text-fallback').value;
  const plan = planTextImport(textImp.files, textImp.lookup, fallback, document.getElementById('text-numrule').value);
  textImp.plan = plan;
  const ok = plan.rows.filter(r => r.status === 'ok').length;
  const bad = plan.rows.length - ok;

  const parts = ['vocab', 'lyrics'].filter(k => plan.counts[k]).map(k => `${TEXT_TYPE_NAME[k]} ${plan.counts[k]}`);
  sumEl.innerHTML = `共选择 <b>${plan.rows.length}</b> 个文件，可导入 <b>${ok}</b> 个`
    + (parts.length ? `（${parts.join(' · ')}）` : '')
    + (bad ? `，<span class="warn">${bad} 个无法导入</span>` : '')
    + (plan.overwrite ? `，其中 ${plan.overwrite} 项会覆盖已有内容` : '');

  const MSG = { notype: '未识别类型（请在上面选择「默认类型」）', nonum: '文件名里没有课号', empty: '文件内容为空', nolesson: null };
  const MAX_ROWS = 200;
  rowsEl.innerHTML = plan.rows.slice(0, MAX_ROWS).map(r => {
    let right;
    if (r.status === 'ok') right = `<span class="to">→ ${escHtml(labelOfLesson(r.lesson))}${r.how === 'name' ? '（名称相同）' : ''}</span>` + (r.note ? `<span class="note">${escHtml(r.note)}</span>` : '');
    else right = `<span class="warn">${r.status === 'nolesson' ? `这个文件夹里没有第 ${r.num} 课` : MSG[r.status]}</span>`;
    const tag = r.type ? `<span class="ttag t-${r.type}">${TEXT_TYPE_NAME[r.type]}</span>` : `<span class="ttag t-none">？</span>`;
    return `<div class="trow ${r.status === 'ok' ? '' : 'bad'}"><div class="tname">${escHtml(r.name)}</div><div class="tinfo">${tag}${right}</div></div>`;
  }).join('') + (plan.rows.length > MAX_ROWS ? `<div class="trow more">…还有 ${plan.rows.length - MAX_ROWS} 个文件未显示（都会参与导入）</div>` : '');

  btn.disabled = plan.updates.length === 0;
}

function setupTextImport() {
  document.getElementById('text-category').onchange = async () => { await loadTextFolderLessons(); updateTextImportView(); };
  document.getElementById('text-fallback').onchange = updateTextImportView;
  document.getElementById('text-numrule').onchange = updateTextImportView;
  document.getElementById('text-files').onchange = async (e) => {
    const picked = Array.from(e.target.files || []);
    for (const f of picked) {
      try {
        const text = await readTextFile(f);
        const i = textImp.files.findIndex(x => x.name === f.name);   // 同名文件：用后选的
        const item = { name: f.name, text };
        if (i >= 0) textImp.files[i] = item; else textImp.files.push(item);
      } catch (err) {
        alert('读取失败：' + (err && err.message ? err.message : err));
      }
    }
    e.target.value = '';
    updateTextImportView();
  };
}

function clearTextFiles() {
  textImp.files = [];
  updateTextImportView();
}

async function doTextImport() {
  const plan = textImp.plan;
  if (!plan || !plan.updates.length) return;
  try {
    await saveLessonFields(plan.updates);
  } catch (e) {
    alert('导入失败：' + (e && e.message ? e.message : e));
    return;
  }
  const c = plan.counts;
  const skipped = plan.rows.filter(r => r.status !== 'ok').length;
  alert(`导入完成！\n生词 ${c.vocab} 个 · 歌词 ${c.lyrics} 个`
    + (skipped ? `\n（${skipped} 个文件无法导入，已跳过）` : ''));
  textImp.files = [];
  await loadTextFolderLessons();     // 课程对象已更新，重新读取
  updateTextImportView();
}
