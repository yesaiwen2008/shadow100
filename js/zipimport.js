// ==========================================================================
// ZIP 一键导入：选一个 .zip，自动解压，把里面的语音 / 歌词 / 生词一次导入
//   · 语音（mp3 m4a aac wav ogg opus flac）→ 新建课程，规则和「导入语音」完全一致
//   · 歌词（.lrc）、生词（.txt）→ 自动识别类型、对应到课程，规则和「导入生词/歌词」一致
//   · 压缩包里放在子文件夹也行；文件夹名带“歌词/生词”也能帮助识别类型
//   · 已经导入过的语音（同名）自动跳过，不会重复；不会删除或覆盖任何已有的语音和录音
//   · 中文文件名：UTF-8 或 GBK（Windows 自带压缩常见）都能正确解出
// 需要在 db.js、texts.js 之后、app.js 之前加载。
// ==========================================================================

const ZIP_AUDIO_EXT = ['mp3', 'm4a', 'aac', 'wav', 'ogg', 'opus', 'flac'];
const ZIP_TEXT_EXT = ['lrc', 'txt'];
const ZIP_MIME = { mp3: 'audio/mpeg', m4a: 'audio/mp4', aac: 'audio/aac', wav: 'audio/wav', ogg: 'audio/ogg', opus: 'audio/ogg', flac: 'audio/flac' };
const ZIP_WARN_SIZE = 250 * 1024 * 1024;      // 压缩包超过这个大小会提醒拆分（手机内存有限）

// 课程有没有可播放的语音：audioBlob 必须是真正的 Blob（从旧备份恢复的课程里它会是个空对象），或者有 audioUri
function hasPlayableAudio(l) { return !!l && ((l.audioBlob instanceof Blob) || !!l.audioUri); }

function zipExt(name) { const m = /\.([A-Za-z0-9]+)$/.exec(name); return m ? m[1].toLowerCase() : ''; }
function zipBase(path) { return String(path).split('/').pop(); }
function zipDir(path) { const i = String(path).lastIndexOf('/'); return i >= 0 ? String(path).slice(0, i) : ''; }

// 文件名解码：有 UTF-8 标记的由 JSZip 自己处理；没有标记的先试 UTF-8，不行再按 GBK
function decodeZipName(bytes) {
  const u8 = (bytes instanceof Uint8Array) ? bytes : Uint8Array.from(bytes);
  try { return new TextDecoder('utf-8', { fatal: true }).decode(u8); }
  catch (e) {
    try { return new TextDecoder('gbk').decode(u8); }
    catch (e2) { return new TextDecoder('utf-8').decode(u8); }
  }
}

// 把压缩包里的路径分成：语音 / 文本 / 忽略（文件夹、__MACOSX、隐藏文件、图片等）
function classifyZipPaths(paths) {
  const audio = [], text = [], ignored = [];
  paths.forEach(p => {
    const base = zipBase(p);
    if (!base || p.endsWith('/')) return;                                   // 文件夹本身
    const low = base.toLowerCase();
    if (/^__macosx\//i.test(p) || p.split('/').some(seg => seg.toLowerCase() === '__macosx')
        || base.startsWith('.') || low === 'thumbs.db' || low === 'desktop.ini') { ignored.push(p); return; }
    const ext = zipExt(base);
    if (ZIP_AUDIO_EXT.includes(ext)) audio.push(p);
    else if (ZIP_TEXT_EXT.includes(ext)) text.push(p);
    else ignored.push(p);
  });
  const nat = (a, b) => a.localeCompare(b, 'zh', { numeric: true });
  audio.sort(nat); text.sort(nat);
  return { audio, text, ignored };
}

// 生成导入计划（只计算，不写库）
//   audioPaths：压缩包里的语音路径；textFiles：[{ name, hint, text }]；existing：该文件夹里已有的课程
function planZipImport(audioPaths, textFiles, existing, numRule) {
  const existMap = new Map();
  existing.forEach(l => { const k = normKey(l.title || ''); if (k && !existMap.has(k)) existMap.set(k, l); });
  const seen = new Set();
  const audio = [];
  let count = 0;
  audioPaths.forEach(path => {
    const name = zipBase(path);
    const title = name.replace(/\.[^.]+$/, '');
    const key = normKey(title);
    const m = name.match(/(\d+)/);
    const lesson = m ? parseInt(m[1], 10) : count + 1;           // 和“导入语音”同一规则：第一个数字，没有就按顺序
    const ex = key ? existMap.get(key) : null;
    const fix = !!ex && !hasPlayableAudio(ex);                       // 课程已存在但没有语音（比如从备份恢复的）→ 补回
    const dup = !!key && ((!!ex && !fix) || seen.has(key));          // 已有语音 / 压缩包里重名 → 跳过
    audio.push({ path, name, title, lesson, dup, fix, fixId: fix ? ex.id : null, mime: ZIP_MIME[zipExt(name)] || 'audio/mpeg' });
    if (!dup) { if (key) seen.add(key); if (!fix) count++; }
  });

  // 文本要对应的课程 = 已有的课程 + 这次将新建的课程（用虚拟课程占位，id 很大，保证已有课程优先）
  const virtual = audio.filter(a => !a.dup && !a.fix).map((a, i) => ({ id: 1e9 + i, lesson: a.lesson, book: 1, title: a.title }));
  const lookup = buildLessonLookup(existing.concat(virtual));
  const textPlan = planTextImport(textFiles, lookup, 'vocab', numRule);

  return { audio, newCount: audio.filter(a => !a.dup && !a.fix).length, fixCount: audio.filter(a => a.fix).length, dupCount: audio.filter(a => a.dup).length, textPlan };
}

// ==========================================================================
// 界面
// ==========================================================================
let zipImp = { file: null, zip: null, audioPaths: [], textFiles: [], ignored: 0, existing: [], busy: false, plan: null };

function zipNewFolderSelected() { return document.getElementById('zip-category').value === '__new__'; }

async function openZipImport() {
  const cats = await getAllCategories();
  const sel = document.getElementById('zip-category');
  sel.innerHTML = '';
  const optNew = document.createElement('option');
  optNew.value = '__new__'; optNew.textContent = '➕ 新建文件夹（默认用压缩包的名字）';
  sel.appendChild(optNew);
  cats.forEach(c => {
    const o = document.createElement('option');
    o.value = c.id; o.textContent = c.name;
    sel.appendChild(o);
  });
  zipImp = { file: null, zip: null, audioPaths: [], textFiles: [], ignored: 0, existing: [], busy: false, plan: null };
  document.getElementById('zip-file').value = '';
  document.getElementById('zip-newname').value = '';
  document.getElementById('zip-progress').classList.add('hidden');
  syncZipFolderUI();
  updateZipView();
  showView('zip');
}

function syncZipFolderUI() {
  document.getElementById('zip-new-box').classList.toggle('hidden', !zipNewFolderSelected());
}

async function reloadZipExisting() {
  const sel = document.getElementById('zip-category');
  zipImp.existing = zipNewFolderSelected() ? [] : await getLessonsByCategory(parseInt(sel.value, 10));
}

function updateZipView() {
  const sumEl = document.getElementById('zip-summary');
  const rowsEl = document.getElementById('zip-rows');
  const btn = document.getElementById('btn-zip-import');
  if (!zipImp.zip) { sumEl.innerHTML = ''; rowsEl.innerHTML = ''; btn.disabled = true; zipImp.plan = null; return; }

  const rule = document.getElementById('zip-numrule').value;
  const plan = planZipImport(zipImp.audioPaths, zipImp.textFiles, zipImp.existing, rule);
  zipImp.plan = plan;
  const tp = plan.textPlan;
  const okText = tp.rows.filter(r => r.status === 'ok').length;
  const badText = tp.rows.length - okText;

  const lines = [`压缩包：<b>${escHtml(zipImp.file.name)}</b>（${(zipImp.file.size / 1048576).toFixed(1)}MB）`];
  lines.push(`🎵 语音 <b>${zipImp.audioPaths.length}</b> 个：新增 <b>${plan.newCount}</b>`
    + (plan.fixCount ? `，补回语音 <b>${plan.fixCount}</b>（这些课程已存在但没有语音）` : '')
    + (plan.dupCount ? `，已有语音的 ${plan.dupCount} 个将跳过` : ''));
  lines.push(`🎼 歌词 <b>${tp.counts.lyrics}</b> 个 · 📝 生词 <b>${tp.counts.vocab}</b> 个` + (tp.overwrite ? `（其中 ${tp.overwrite} 项会覆盖已有内容）` : ''));
  if (badText) lines.push(`<span class="warn">⚠️ ${badText} 个文本文件无法对应到课程（见下方），不会导入</span>`);
  if (zipImp.ignored) lines.push(`其余 ${zipImp.ignored} 个文件（图片、系统文件等）已忽略`);
  if (zipImp.file.size > ZIP_WARN_SIZE) lines.push('<span class="warn">压缩包较大，手机内存可能不够；失败的话请拆成几个小压缩包（每个 200MB 以内）再导入</span>');
  sumEl.innerHTML = lines.map(l => `<div>${l}</div>`).join('');

  // 预览：先列出有问题的，再列前几个正常的
  const MSG = { notype: '未识别类型', nonum: '文件名里没有课号', empty: '文件内容为空' };
  const rowHtml = r => {
    let right;
    if (r.status === 'ok') right = `<span class="to">→ ${escHtml(labelOfLesson(r.lesson))}${r.how === 'name' ? '（名称相同）' : ''}</span>` + (r.note ? `<span class="note">${escHtml(r.note)}</span>` : '');
    else right = `<span class="warn">${r.status === 'nolesson' ? `这个文件夹里没有第 ${r.num} 课` : MSG[r.status]}</span>`;
    const tag = r.type ? `<span class="ttag t-${r.type}">${TEXT_TYPE_NAME[r.type]}</span>` : `<span class="ttag t-none">？</span>`;
    return `<div class="trow ${r.status === 'ok' ? '' : 'bad'}"><div class="tname">${escHtml(r.name)}</div><div class="tinfo">${tag}${right}</div></div>`;
  };
  const bad = tp.rows.filter(r => r.status !== 'ok');
  const good = tp.rows.filter(r => r.status === 'ok');
  let html = bad.slice(0, 100).map(rowHtml).join('');
  if (good.length) {
    html += `<div class="trow more">以下是正常对应的文本（共 ${good.length} 个，只显示前 6 个）</div>` + good.slice(0, 6).map(rowHtml).join('');
  }
  rowsEl.innerHTML = html;

  btn.disabled = zipImp.busy || (plan.newCount === 0 && plan.fixCount === 0 && tp.updates.length === 0);
}

async function onZipSelected(file) {
  if (!file) return;
  if (!/\.zip$/i.test(file.name)) {
    alert('这里只能导入 .zip 压缩包。\n（.rar / .7z 请先在电脑上重新压缩成 zip）');
    document.getElementById('zip-file').value = '';
    return;
  }
  const sumEl = document.getElementById('zip-summary');
  sumEl.innerHTML = '<div>正在读取压缩包…</div>';
  document.getElementById('zip-rows').innerHTML = '';
  document.getElementById('btn-zip-import').disabled = true;

  try {
    const zip = await JSZip.loadAsync(file, { decodeFileName: decodeZipName });
    const entries = Object.values(zip.files).filter(e => !e.dir);
    const cls = classifyZipPaths(entries.map(e => e.name));

    // 文本文件体积小，先读出来（用来判断是不是 LRC、是否为空）
    const textFiles = [];
    for (const p of cls.text) {
      const u8 = await zip.file(p).async('uint8array');
      if (u8.length > TEXT_MAX_FILE) { cls.ignored.push(p); continue; }
      const text = decodeTextBuffer(u8.buffer.slice(u8.byteOffset, u8.byteOffset + u8.byteLength));
      textFiles.push({ name: zipBase(p), hint: zipDir(p), text });
    }

    zipImp = { file, zip, audioPaths: cls.audio, textFiles, ignored: cls.ignored.length, existing: [], busy: false, plan: null };
    if (zipNewFolderSelected()) {
      const nm = document.getElementById('zip-newname');
      if (!nm.value.trim()) nm.value = file.name.replace(/\.zip$/i, '');
    }
    await reloadZipExisting();
    updateZipView();
    if (!cls.audio.length && !textFiles.length) alert('压缩包里没有找到语音（mp3 等）或歌词/生词文件（.lrc / .txt）。');
  } catch (e) {
    zipImp.zip = null;
    sumEl.innerHTML = '';
    alert('读取压缩包失败：' + (e && e.message ? e.message : e) + '\n可能是压缩包损坏、带密码，或者太大。太大时请拆成几个小压缩包。');
  }
}

function setZipProgress(done, total, text) {
  const box = document.getElementById('zip-progress');
  box.classList.remove('hidden');
  document.getElementById('zip-bar').style.width = (total ? Math.round(done / total * 100) : 0) + '%';
  document.getElementById('zip-progress-text').textContent = text;
}

async function doZipImport() {
  if (zipImp.busy || !zipImp.zip || !zipImp.plan) return;

  // 1) 确定文件夹
  let catId;
  if (zipNewFolderSelected()) {
    const name = document.getElementById('zip-newname').value.trim();
    if (!name) { alert('请输入新文件夹的名称'); return; }
    catId = (await ensureCategory(name)).id;
  } else {
    catId = parseInt(document.getElementById('zip-category').value, 10);
  }

  zipImp.busy = true;
  document.getElementById('btn-zip-import').disabled = true;
  document.getElementById('btn-zip-import').textContent = '导入中…请不要退出';
  const plan = zipImp.plan;
  const rule = document.getElementById('zip-numrule').value;

  // 重新读取这个文件夹里已有的课程（可能刚刚新建，也可能和预览时不同）
  const existingNow = await getLessonsByCategory(catId);
  const existMap = new Map();
  existingNow.forEach(l => { const k = normKey(l.title || ''); if (k && !existMap.has(k)) existMap.set(k, l); });

  let added = 0, fixed = 0, skipped = 0, failed = [];
  const todo = plan.audio;
  try {
    // 2) 语音：一个一个解压、一个一个写入，内存里同一时间只有一个音频
    for (let i = 0; i < todo.length; i++) {
      const a = todo[i];
      setZipProgress(i, todo.length, `正在导入语音 ${i + 1} / ${todo.length}：${a.name}`);
      const key = normKey(a.title);
      const ex = key ? existMap.get(key) : null;
      if (ex && hasPlayableAudio(ex)) { skipped++; continue; }    // 已有语音：不动它
      try {
        const raw = await zipImp.zip.file(a.path).async('blob');
        const blob = raw.slice(0, raw.size, a.mime);            // 给 Blob 标上音频类型，不复制数据
        if (ex) {                                               // 课程在、语音丢了：只补回语音
          await saveLessonAudio(ex.id, blob);
          ex.audioBlob = blob;
          fixed++;
        } else {
          const id = await addLesson({
            categoryId: catId, book: 1, lesson: a.lesson, title: a.title, subtitle: '',
            lyrics: null, audioBlob: blob, audioUri: null, time: Date.now()
          });
          if (key) existMap.set(key, { id, title: a.title, audioBlob: blob });
          added++;
        }
      } catch (e) {
        failed.push(a.name);
      }
    }

    // 3) 歌词 / 生词：用真实的课程重新对应一次，再一次性写入
    setZipProgress(todo.length, todo.length, '正在导入歌词和生词…');
    const lessonsNow = await getLessonsByCategory(catId);
    const tp = planTextImport(zipImp.textFiles, buildLessonLookup(lessonsNow), 'vocab', rule);
    if (tp.updates.length) await saveLessonFields(tp.updates);

    const unmatched = tp.rows.filter(r => r.status !== 'ok').length;
    let msg = `导入完成！\n语音：新增 ${added} 个` + (fixed ? `，补回 ${fixed} 个` : '') + (skipped ? `，已有语音跳过 ${skipped} 个` : '')
      + `\n歌词 ${tp.counts.lyrics} 个 · 生词 ${tp.counts.vocab} 个`;
    if (unmatched) msg += `\n（${unmatched} 个文本文件无法对应到课程，已跳过）`;
    if (failed.length) msg += `\n⚠️ ${failed.length} 个语音导入失败（可能是存储空间不足）：\n` + failed.slice(0, 5).join('\n');
    alert(msg);
  } catch (e) {
    alert('导入过程中出错：' + (e && e.message ? e.message : e) + '\n已导入的内容会保留，可以重新选择压缩包再导入一次（重复的语音会自动跳过）。');
  } finally {
    zipImp = { file: null, zip: null, audioPaths: [], textFiles: [], ignored: 0, existing: [], busy: false, plan: null };   // 释放内存
    document.getElementById('btn-zip-import').textContent = '开始导入';
    document.getElementById('zip-progress').classList.add('hidden');
  }
  goHome();
}

function setupZipImport() {
  document.getElementById('zip-file').onchange = (e) => onZipSelected(e.target.files[0]);
  document.getElementById('zip-category').onchange = async () => {
    syncZipFolderUI();
    if (zipImp.zip) { await reloadZipExisting(); updateZipView(); }
  };
  document.getElementById('zip-numrule').onchange = updateZipView;
}
