// ==========================================================================
// 主题：暗色（默认）/ 浅色。选择保存在本机，下次启动自动应用。
// 同时通知原生层调整状态栏/导航栏的颜色与图标深浅（否则浅色主题下状态栏图标会看不清）。
// ==========================================================================
const THEME_KEY = 'shadow_theme';
const THEME_COLORS = { dark: '#0a0e16', light: '#f3f5f9' };

function getTheme() {
  try { return localStorage.getItem(THEME_KEY) === 'light' ? 'light' : 'dark'; }
  catch (e) { return 'dark'; }
}

function updateThemeUI() {
  const cur = getTheme();
  document.querySelectorAll('.theme-opt').forEach(b => {
    b.classList.toggle('active', b.dataset.theme === cur);
  });
}

function applyTheme(t) {
  document.documentElement.setAttribute('data-theme', t);
  const meta = document.querySelector('meta[name="theme-color"]');
  if (meta) meta.setAttribute('content', THEME_COLORS[t]);
  try {
    const nat = window.Capacitor && window.Capacitor.Plugins && window.Capacitor.Plugins.NativeUtils;
    if (nat && nat.setSystemBars) {
      Promise.resolve(nat.setSystemBars({ light: t === 'light', color: THEME_COLORS[t] })).catch(() => {});
    }
  } catch (e) {}
  updateThemeUI();
}

function setTheme(t) {
  try { localStorage.setItem(THEME_KEY, t); } catch (e) {}
  applyTheme(t);
}

function openSettings() {
  showView('settings');
  updateThemeUI();
}

applyTheme(getTheme());
// 原生桥有时在页面脚本执行之后才就绪，稍后再同步一次
document.addEventListener('DOMContentLoaded', () => setTimeout(() => applyTheme(getTheme()), 300));
