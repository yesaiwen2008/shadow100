// ==========================================================================
// 隐私政策 / 首次启动同意 / 备案号显示
// 必须在 app.js 之前加载（app.js 末尾调用 startWithPrivacy(init)）。
// ==========================================================================

// ★★★ 上架前请把下面三项填好 ★★★
const LEGAL = {
  DEVELOPER_NAME: '叶赛文',                // 开发者/主体名称（与小米开发者账号、软著、备案主体保持一致）
  CONTACT_EMAIL: 'yesaiwen985@qq.com',     // 联系邮箱
  ICP_NUMBER: '',      // APP 备案号，如：京ICP备12345678号-2A。备案通过前留空（留空则不显示）
  POLICY_DATE: '2026年12月11日',
  POLICY_VERSION: 1    // 政策内容有实质修改时 +1，所有用户会被重新询问一次
};

const PRIVACY_KEY = 'shadow_privacy_agreed';
const ICP_URL = 'https://beian.miit.gov.cn/';

function escHtml(s) {
  return String(s).replace(/[&<>"']/g, c => (
    { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]
  ));
}

// 未填写的项显示成醒目的“（待填写）”，避免带着空白上架
function legalField(v) {
  return v && String(v).trim()
    ? escHtml(v)
    : '<span class="policy-missing">（待填写）</span>';
}

// ---------- 政策正文（唯一来源：弹窗和“隐私政策”页面都从这里生成，内容保持一致） ----------
function privacyHtml() {
  const ver = (typeof APP_VERSION !== 'undefined') ? APP_VERSION : '';
  const sections = [
    {
      h: '一、适用范围与开发者信息',
      p: [
        `本政策适用于安卓应用「影子100」（包名 com.shadow.english，当前版本 v${escHtml(ver)}）。`,
        `开发者：${legalField(LEGAL.DEVELOPER_NAME)}`,
        `联系邮箱：${legalField(LEGAL.CONTACT_EMAIL)}`
      ]
    },
    {
      h: '二、我们处理哪些信息',
      p: ['以下信息全部只保存在你的手机本地。我们没有服务器和账号体系，不会收集、上传、出售，也不会向任何第三方提供这些信息。'],
      ul: [
        '<b>课程音频</b>：你通过系统文件选择器主动选择的音频文件或文件夹。应用把它复制或引用到本机，仅用于播放和跟读练习。',
        '<b>跟读录音</b>：你点击“开始录音”后，使用麦克风录制，保存在应用的本机存储中，用于回放、对比和统计。',
        '<b>练习统计</b>：每次练习的次数、时长、日期，以及你自己创建的文件夹名称和课程名称。这些在本机生成，仅用于统计页展示。',
        '<b>生词与歌词文本</b>：你自己选择的 TXT / LRC 文件内容（生词、歌词），保存在对应课程里，仅用于在练习页显示。',
        '<b>偏好设置</b>：播放速度、上次练习到哪一课、主题颜色、文字字号、是否已同意本政策。'
      ]
    },
    {
      h: '三、我们不收集的信息',
      p: [
        '我们不收集你的姓名、手机号、账号、位置、通讯录、短信、相册、已安装应用列表，也不收集 IMEI、OAID、Android ID 等设备标识信息。',
        '本应用不含广告，也没有集成任何第三方统计、推送、分享或定位类 SDK。应用使用的开源组件（Capacitor、JSZip）仅在你的设备本地运行。'
      ]
    },
    {
      h: '四、权限使用说明',
      ul: [
        '<b>麦克风（RECORD_AUDIO）</b>：仅在你第一次点击“开始录音”时申请，用于录制你的跟读练习。拒绝或关闭该权限后，你仍可播放音频、查看记录和统计，只是不能录音。',
        '<b>文件选择与导出</b>：导入音频、生词或歌词文本时，由你通过系统选择器选择文件或文件夹，应用只访问你选中的内容，不会扫描其他文件。导出录音或备份时，文件保存到手机“下载/影子100”目录。',
        '<b>屏幕常亮</b>：录音期间保持屏幕常亮，避免息屏中断录音，录音结束后自动恢复。该功能无需额外权限。',
        '<b>网络（INTERNET）</b>：本应用所有功能都可以离线使用，不会上传任何数据。该权限由应用运行框架声明；只有当你点击备案号链接时，才会由系统浏览器打开网页。',
        '<b>音频设置（MODIFY_AUDIO_SETTINGS）</b>：用于录音与播放时的音频通道协调。'
      ]
    },
    {
      h: '五、信息的存储、保护与删除',
      ul: [
        '所有数据只存储在本机应用的私有存储空间，保存到你主动删除或卸载应用为止。',
        '你可以在应用内删除课程或单条练习记录；也可以在手机“设置 → 应用 → 影子100 → 存储”中清除数据，或直接卸载应用，数据会一并删除。',
        '如果你的手机开启了系统或手机厂商的云备份功能，应用数据可能被系统备份，这由系统控制，并非本应用上传。',
        '由于数据只在本机，换机或卸载前，请先使用应用内“导入”页的“导出全部数据 / 导出录音文件”自行备份。'
      ]
    },
    {
      h: '六、你的权利',
      ul: [
        '查看：你的全部课程、录音和统计都可以在应用内直接查看。',
        '导出：在“导入”页可导出全部数据或录音文件。',
        '删除：可在应用内删除课程和练习记录，或清除应用数据、卸载应用。',
        '撤回授权：在手机“设置 → 应用 → 影子100 → 权限”中关闭麦克风权限。',
        '撤回同意：卸载应用，或清除应用数据后重新启动，应用会再次向你征求同意。'
      ]
    },
    {
      h: '七、未成年人',
      p: ['本应用不收集任何个人信息。未成年人使用时，建议在监护人指导下进行。']
    },
    {
      h: '八、政策更新',
      p: [`本政策更新于 ${escHtml(LEGAL.POLICY_DATE)}。政策内容发生实质变化时，我们会在应用内再次弹窗，征求你的同意。`]
    },
    {
      h: '九、联系我们',
      p: [`如对本政策有任何疑问，请联系开发者 ${legalField(LEGAL.DEVELOPER_NAME)}：邮箱 ${legalField(LEGAL.CONTACT_EMAIL)}。`]
    }
  ];

  let html = `<div class="policy"><h2 class="policy-title">《影子100 隐私政策》</h2>`
    + `<p class="policy-date">更新日期：${escHtml(LEGAL.POLICY_DATE)}</p>`;
  sections.forEach(s => {
    html += `<h3>${s.h}</h3>`;
    (s.p || []).forEach(t => { html += `<p>${t}</p>`; });
    if (s.ul) html += '<ul>' + s.ul.map(t => `<li>${t}</li>`).join('') + '</ul>';
  });
  return html + '</div>';
}

// ---------- 同意状态 ----------
function hasAgreedPrivacy() {
  try { return localStorage.getItem(PRIVACY_KEY) === String(LEGAL.POLICY_VERSION); }
  catch (e) { return false; }
}
function saveAgreedPrivacy() {
  try { localStorage.setItem(PRIVACY_KEY, String(LEGAL.POLICY_VERSION)); } catch (e) {}
}

// ---------- 备案号（留空则不显示；点击跳转工信部备案系统） ----------
function renderIcpLine() {
  const line = document.getElementById('icp-line');
  const link = document.getElementById('icp-link');
  if (!line || !link) return;
  const n = (LEGAL.ICP_NUMBER || '').trim();
  if (!n) { line.style.display = 'none'; return; }
  link.textContent = n;
  link.href = ICP_URL;
  line.style.display = 'block';
}

// ---------- 隐私政策页面（应用内独立页面） ----------
function openPrivacy() {
  document.getElementById('privacy-page-body').innerHTML = privacyHtml();
  showView('privacy');
}

// ---------- 首次启动弹窗 ----------
function exitAppNow() {
  try {
    const nat = window.Capacitor && window.Capacitor.Plugins && window.Capacitor.Plugins.NativeUtils;
    if (nat && nat.exitApp) { nat.exitApp(); return; }
  } catch (e) {}
  // 非原生环境（如浏览器预览）：无法退出，只给出提示
  document.getElementById('privacy-refused-tip').classList.remove('hidden');
}

function showPrivacyOverlay(onAgreed) {
  const ov = document.getElementById('privacy-overlay');
  document.getElementById('privacy-popup-body').innerHTML = privacyHtml();
  document.getElementById('privacy-popup-body').scrollTop = 0;
  document.getElementById('privacy-refused-tip').classList.add('hidden');
  ov.classList.remove('hidden');

  document.getElementById('privacy-agree').onclick = () => {
    saveAgreedPrivacy();
    ov.classList.add('hidden');
    onAgreed();
  };
  document.getElementById('privacy-refuse').onclick = () => {
    if (confirm('不同意《隐私政策》将无法使用本应用。\n\n确定不同意并退出吗？')) exitAppNow();
  };
}

// 启动入口：已同意 → 直接初始化；否则先弹窗，同意之后才初始化（同意前不读取任何数据）
function startWithPrivacy(initFn) {
  const run = () => { renderIcpLine(); initFn(); };
  if (hasAgreedPrivacy()) { run(); return; }
  showPrivacyOverlay(run);
}
