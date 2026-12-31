import { initLang } from './ui/lang.js';
import { N_, onLangChange, t, tc } from '../../shared/i18n.js';
const TARGETS = [
  {"id":"lobby.bg",label:N_('大厅背景'),"sel":".lobby-hub","fit":"cover"},
  {"id":"panel",label:N_('侧边面板'),"sel":".hub-plate","fit":"100% 100%"},
  {"id":"ach",label:N_('成就卡片'),"sel":".hub-ach","fit":"100% 100%"},
  {"id":"tile",label:N_('小卡片'),"sel":".hub-tile","fit":"100% 100%"},
  {"id":"entry",label:N_('入口卡片'),"sel":".hub-entry","fit":"100% 100%"},
  {"id":"entryicon",label:N_('入口图标'),"sel":".hub-entry__icon","fit":"contain"},
  {"id":"tips",label:N_('作战提示'),"sel":".tips","fit":"100% 100%"},
  {"id":"pcard",label:N_('协议卡片'),"sel":".pcard","fit":"100% 100%"},
  {"id":"btn",label:N_('主按钮'),"sel":".btn--primary","fit":"100% 100%"},
  {"id":"dialog",label:N_('弹窗底'),"sel":".modal__box","fit":"100% 100%"},
  {"id":"topbar",label:N_('顶栏'),"sel":".topbar","fit":"cover"},
  {"id":"radar",label:N_('中央雷达'),"sel":".hub-radar","fit":"contain"},
  {"id":"mark",label:N_('中央徽记'),"sel":".hub-center__mark","fit":"contain"},
  {"id":"logo",label:N_('标题 Logo'),"sel":".hub-center__logo","fit":"contain"},
];
const KEY = 'sp-ui-preview-v2';
let map = JSON.parse(localStorage.getItem(KEY) || '{}');
let cur = null, MANIFEST = [], shown = 0, filtered = [];
const $ = (s) => document.querySelector(s);
const frame = $('#frame');

fetch('/assets/ui/autochess/manifest.json').then((r) => r.json()).then((m) => {
  MANIFEST = m;
  $('#total').textContent = t('{n} 张素材', { n: m.length });
});

function cssText() {
  const out = [];
  for (const t of TARGETS) {
    const m = map[t.id];
    if (!m) continue;
    const url = '/assets/ui/autochess/' + m + '.png';
    out.push(t.sel + '{background-image:url("' + url + '")!important;background-size:' + t.fit + '!important;background-repeat:no-repeat!important;background-position:center!important;}');
  }
  return out.join('\n');
}
function apply() {
  try {
    const doc = frame.contentDocument;
    if (!doc || !doc.head) return;
    let st = doc.getElementById('sp-preview-style');
    if (!st) { st = doc.createElement('style'); st.id = 'sp-preview-style'; doc.head.appendChild(st); }
    st.textContent = cssText();
  } catch (e) { console.warn(e); }
}
frame.addEventListener('load', () => setTimeout(apply, 300));

function render() {
  $('#targets').replaceChildren(...TARGETS.map((target) => {
    const asset = map[target.id];
    const row = document.createElement('div');
    row.className = 'tg' + (cur === target.id ? ' on' : '');
    row.dataset.k = target.id;
    const image = document.createElement('img');
    image.alt = '';
    if (asset) image.src = '/assets/ui/autochess/' + asset + '.png';
    const meta = document.createElement('div');
    const name = document.createElement('b');
    name.textContent = t(target.label);
    const note = document.createElement('small');
    note.textContent = asset || t('未设置');
    meta.append(name, note);
    row.append(image, meta);
    row.onclick = () => { cur = target.id; render(); openPicker(); };
    return row;
  }));
  $('#cnt').textContent = Object.keys(map).length + '/' + TARGETS.length;
}
function openPicker() {
  $('#picker').classList.add('on');
  $('#q').value = '';
  filter('');
}
function filter(q) {
  const s = q.toLowerCase();
  filtered = MANIFEST.filter((m) => !s || m.name.toLowerCase().includes(s) || (m.base && m.base.toLowerCase().includes(s)));
  shown = 0;
  $('#pgrid').innerHTML = '';
  $('#pcount').textContent = t('{n} 个结果', { n: filtered.length });
  more();
}
function more() {
  const chunk = filtered.slice(shown, shown + 200);
  shown += chunk.length;
  const html = chunk.map((m) =>
    '<div class="cell" data-n="' + m.name + '"><img loading="lazy" src="' + m.path + '"><span>' + m.name + '</span></div>').join('');
  $('#pgrid').insertAdjacentHTML('beforeend', html);
  document.querySelectorAll('.cell').forEach((el) => {
    el.onclick = () => {
      map[cur] = el.dataset.n;
      localStorage.setItem(KEY, JSON.stringify(map));
      $('#picker').classList.remove('on');
      render(); apply();
      toast(cur + ' ← ' + el.dataset.n);
    };
  });
  $('#more').style.display = shown < filtered.length ? '' : 'none';
}
$('#more').onclick = () => more();
$('#q').oninput = (e) => filter(e.target.value);
$('#pclose').onclick = () => $('#picker').classList.remove('on');
$('#reload').onclick = () => { frame.contentWindow.location.reload(); };
$('#reset').onclick = () => { map = {}; localStorage.setItem(KEY, '{}'); render(); apply(); };
$('#exp').onclick = () => {
  const blob = new Blob([cssText()], { type: 'text/css' });
  const a = document.createElement('a');
  a.href = URL.createObjectURL(blob);
  a.download = 'ui-skin.css';
  a.click();
  toast(t('已导出 ui-skin.css'));
};
function toast(t) { const m = $('#msg'); m.textContent = t; m.classList.add('on'); setTimeout(() => m.classList.remove('on'), 1400); }
function renderLabels() {
  document.title = t('官方 UI 预览台');
  $('#preview-elements').textContent = tc('ui-preview', '元素');
  $('#reload').textContent = t('重载大厅');
  $('#exp').textContent = t('导出 CSS');
  $('#reset').textContent = t('全部重置');
  $('#hint').textContent = t('左边选元素 → 挑素材 → 实时生效');
  $('#q').placeholder = t('搜索素材名（如 bkg / btn / left）');
  $('#more').textContent = t('加载更多');
  $('#pclose').textContent = t('关闭');
  $('#total').textContent = t('{n} 张素材', { n: MANIFEST.length });
  $('#pcount').textContent = t('{n} 个结果', { n: filtered.length });
  render();
}

initLang().then(renderLabels, renderLabels);
onLangChange(renderLabels);
renderLabels();
