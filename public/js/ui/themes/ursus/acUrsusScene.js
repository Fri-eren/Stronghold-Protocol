/**
 * 乌萨斯齐心团 —— 场景内核（不依赖任何框架）。
 *
 * 把主题包 ac_n_iron 的客户端 prefab 节点树（scenes/<prefab>.json）渲染成 DOM：
 * 每个节点一个绝对定位的 div[data-u="<id>"]，里面放 img（贴图来自 theme-library/ac_n_iron/textures/）。
 * 动画由 ac-ursus-anim.css 里生成的 ".u-<clip> [data-u]" 规则驱动，容器加类即可播放、移除即复位。
 *
 * 节点树是客户端原样导出（ak-ui-scenes-rect v2）：只带 anchorMin/anchorMax、anchoredPosition、
 * sizeDelta、pivot、LayoutGroup / ContentSizeFitter。这里按 UGUI 的规则把它们解成矩形再落到 DOM，
 * 不再依赖“导出时把锚点算好”的二次加工文件（2026-11-29：旧 scenes/*.json 丢了锚点和布局组，
 * 顶栏因此叠在一起）。文字槽位用传入的实时文案测宽，布局组里的数字/阶段字能各自占正位置。
 *
 *   const scene = await mountUrsusScene(el, 'round_start', { clip: 'iron_round_start_in' });
 *   scene.play('iron_round_start_out');
 *   scene.play('iron_round_end_perfect', { scene: 'round_result' });
 */
import { ursusArt } from './acUrsusTheme.js';
import { loadImageElement, preloadImage, recoverImageError } from '../../../image.js';

const CACHE = new Map();
const IMG = new Map();
const IMG_PENDING = new Map();
const TEX_SIZE = new Map();
const CANVAS = { w: 1920, h: 1080 };
// 提取器给同名的第二张图加了后缀。这里按演示使用的节点和原图尺寸选图。
const SPRITE_VARIANTS = {
  group_hud: { 'root_bg/bg_1': 'bg_1_2' }, // 446×52 顶栏
  effect_choose_self_select: { img_pop: 'avater_pop_2' }, // 240×74 空白气泡
};

/** 取一个 prefab 的场景 JSON（带缓存）。 */
export async function loadScene(prefab) {
  if (CACHE.has(prefab)) return CACHE.get(prefab);
  // 客户端原样导出：锚点 / sizeDelta / layout / le / fit / slice 都在，渲染时按 UGUI 规则求解。
  const url = new URL('/assets/ui-share-20261112/theme-library/ac_n_iron/scenes/' + prefab + '.json', document.baseURI);
  const request = fetch(url).then(async res => {
    if (!res.ok) throw new Error('ursus scene ' + prefab + ': HTTP ' + res.status);
    const json = await res.json();
    if (!json.nodes) json.nodes = [];
    const variants = SPRITE_VARIANTS[prefab];
    if (variants) for (const node of json.nodes) {
      if (Object.hasOwn(variants, node.rel)) node.sprite = variants[node.rel];
    }
    return json;
  }).catch(error => { CACHE.delete(prefab); throw error; });
  CACHE.set(prefab, request);
  return request;
}

/** 预载一个场景用到的所有贴图（同时记录原始像素，布局组按组件首选项量图）。 */
export function preloadScene(scene) {
  const jobs = [];
  for (const { sprite } of scene.nodes) {
    if (!sprite || IMG.has(sprite)) continue;
    if (!IMG_PENDING.has(sprite)) {
      const pending = loadImageElement(ursusArt(sprite)).then(im => {
        IMG.set(sprite, im);
        TEX_SIZE.set(sprite, [im.naturalWidth, im.naturalHeight]);
      }, () => {
        // An unavailable sprite leaves its node empty and can be retried on the next mount.
      }).finally(() => IMG_PENDING.delete(sprite));
      IMG_PENDING.set(sprite, pending);
    }
    jobs.push(IMG_PENDING.get(sprite));
  }
  return Promise.all(jobs);
}

// ---- UGUI 布局求解 -------------------------------------------------------------------------------

const measureCtx = (typeof document !== 'undefined' && document.createElement)
  ? document.createElement('canvas').getContext('2d') : null;

function relOf(n) {
  if (typeof n.rel === 'string') return n.rel;
  const i = (n.path || '').indexOf('/');
  return i >= 0 ? n.path.slice(i + 1) : '';
}

function samePath(a, b) {
  if (!a || !b) return a === b;
  return a === b || a.slice(-(b.length + 1)) === '/' + b || b.slice(-(a.length + 1)) === '/' + a;
}

function textOf(n, texts) {
  const rel = relOf(n);
  if (texts) {
    for (const key of Object.keys(texts)) {
      if (samePath(rel, key)) return String(texts[key]);
    }
  }
  return n.text === undefined || n.text === null ? '' : String(n.text);
}

function textWidth(n, texts) {
  const label = textOf(n, texts);
  if (!label) return 0;
  const fs = Number(n.fontSize) || 24;
  if (measureCtx) {
    measureCtx.font = fs + 'px "Microsoft YaHei UI","Microsoft YaHei",sans-serif';
    const w = measureCtx.measureText(label).width;
    if (isFinite(w) && w > 0) return w;
  }
  return label.length * fs;
}

/** 首选尺寸：LayoutElement > 文字实测 / 贴图原始像素 > 自身矩形。 */
function prefSize(n, rect, axis, texts) {
  const le = n.le || {};
  const v = axis === 'w' ? le.prefW : le.prefH;
  if (v !== undefined && v !== null && v >= 0) return v;
  if (n.kind === 'text' || n.text !== undefined) return axis === 'w' ? textWidth(n, texts) : (Number(n.fontSize) || 24) * 1.4;
  const size = n.sprite ? TEX_SIZE.get(n.sprite) : null;
  if (size) return axis === 'w' ? size[0] : size[1];
  const own = axis === 'w' ? rect.w : rect.h;
  return own > 0.01 ? own : 0;
}

function minSize(n, rect, axis, texts) {
  const le = n.le || {};
  const v = axis === 'w' ? le.minW : le.minH;
  if (v !== undefined && v !== null && v >= 0) return v;
  return prefSize(n, rect, axis, texts);
}

function flexSize(n, axis) {
  const le = n.le || {};
  const v = axis === 'w' ? le.flexW : le.flexH;
  return v !== undefined && v !== null && v > 0 ? v : 0;
}

function childrenOf(nodes, i) {
  const out = [];
  for (let k = 0; k < nodes.length; k++) if (nodes[k].parent === i) out.push(k);
  return out;
}

function isVertical(L, kids, rect) {
  if (L.cw && !L.ch) return false;
  if (L.ch && !L.cw) return true;
  let vx = 0, vy = 0, n = 0;
  for (const k of kids) { const r = rect[k]; vx += r.cx * r.cx; vy += r.cy * r.cy; n++; }
  return n > 1 && vy > vx;
}

function applyGroup(nodes, i, rect, texts) {
  const L = nodes[i].layout;
  const r = rect[i];
  const kids = childrenOf(nodes, i).filter(function (k) {
    const c = nodes[k];
    if (c.active === false) return false;
    if (c.le && c.le.ignore) return false;
    return true;
  });
  if (!kids.length) return;
  const vert = isVertical(L, kids, rect);
  const pad = L.pad || [0, 0, 0, 0], sp = L.spacing || 0;
  const innerW = r.w - pad[0] - pad[1], innerH = r.h - pad[2] - pad[3];
  const mainAxis = vert ? 'h' : 'w', crossAxis = vert ? 'w' : 'h';
  const innerMain = vert ? innerH : innerW, innerCross = vert ? innerW : innerH;
  const controlMain = vert ? L.ch : L.cw;
  const forceExpandMain = vert ? L.fh : L.fw;
  const sizes = [];
  let total = 0;
  for (const k of kids) {
    const kid = nodes[k], kr = rect[k];
    const s = controlMain ? prefSize(kid, kr, mainAxis, texts) : (mainAxis === 'w' ? kr.w : kr.h);
    sizes.push(s);
    total += s;
  }
  total += sp * (kids.length - 1);
  const extra = innerMain - total;
  if (extra > 0) {
    let flexSum = 0;
    for (let f = 0; f < kids.length; f++) flexSum += flexSize(nodes[kids[f]], mainAxis);
    if (flexSum > 0) {
      for (let f = 0; f < kids.length; f++) sizes[f] += extra * flexSize(nodes[kids[f]], mainAxis) / flexSum;
    } else if (forceExpandMain) {
      for (let f = 0; f < kids.length; f++) sizes[f] += extra / kids.length;
    }
  }
  let used = sp * (kids.length - 1);
  for (const s of sizes) used += s;
  const slack = innerMain - used;
  const alignMain = vert ? (Math.floor(L.align / 3) === 0 ? 0 : Math.floor(L.align / 3) === 1 ? 1 : 2) : (L.align % 3);
  const alignCross = vert ? (L.align % 3) : (Math.floor(L.align / 3));
  let cursor = -innerMain / 2 + (alignMain === 1 ? slack / 2 : alignMain === 2 ? slack : 0);
  const crossOrigin = -innerCross / 2;
  const order = [];
  for (let o = 0; o < kids.length; o++) order.push(o);
  if (L.reverse) order.reverse();
  for (const oi of order) {
    const idx = kids[oi], child = nodes[idx], cr = rect[idx];
    const sizeMain = Math.max(0, sizes[oi]);
    const sizeCross = Math.max(0, (vert ? L.cw : L.ch) ? prefSize(child, cr, crossAxis, texts) : (crossAxis === 'w' ? cr.w : cr.h));
    const mainCenter = cursor + sizeMain / 2;
    let crossCenter;
    if (alignCross === 0) crossCenter = crossOrigin + sizeCross / 2;
    else if (alignCross === 1) crossCenter = 0;
    else crossCenter = -crossOrigin - sizeCross / 2;
    rect[idx] = vert
      ? { cx: crossCenter, cy: mainCenter, w: sizeCross, h: sizeMain, laid: true, _fitW: null, _fitH: null }
      : { cx: mainCenter, cy: crossCenter, w: sizeMain, h: sizeCross, laid: true, _fitW: null, _fitH: null };
    cursor += sizeMain + sp;
  }
}

function groupPreferred(nodes, i, rect, texts) {
  const L = nodes[i].layout;
  if (!L) return null;
  const kids = childrenOf(nodes, i).filter(function (k) {
    const c = nodes[k];
    if (c.active === false) return false;
    if (c.le && c.le.ignore) return false;
    return true;
  });
  if (!kids.length) return null;
  const vert = isVertical(L, kids, rect);
  const mainAxis = vert ? 'h' : 'w', crossAxis = vert ? 'w' : 'h';
  let sumMain = 0, maxCross = 0, minMain = 0, minCross = 0;
  for (const k of kids) {
    const kid = nodes[k], kr = rect[k];
    sumMain += Math.max(0, prefSize(kid, kr, mainAxis, texts));
    minMain += Math.max(0, minSize(kid, kr, mainAxis, texts));
    maxCross = Math.max(maxCross, Math.max(0, prefSize(kid, kr, crossAxis, texts)));
    minCross = Math.max(minCross, Math.max(0, minSize(kid, kr, crossAxis, texts)));
  }
  const sp = (L.spacing || 0) * (kids.length - 1);
  const padMain = vert ? (L.pad[2] + L.pad[3]) : (L.pad[0] + L.pad[1]);
  const padCross = vert ? (L.pad[0] + L.pad[1]) : (L.pad[2] + L.pad[3]);
  return {
    prefW: vert ? maxCross + padCross : sumMain + sp + padMain,
    prefH: vert ? sumMain + sp + padMain : maxCross + padCross,
    minW: vert ? minCross + padCross : minMain + sp + padMain,
    minH: vert ? minMain + sp + padMain : minCross + padCross,
  };
}

function anchorRect(n, pw, ph, forceW, forceH) {
  const a0 = n.anchorMin || [0.5, 0.5], a1 = n.anchorMax || [0.5, 0.5], pv = n.pivot || [0.5, 0.5];
  const spanX = (a1[0] - a0[0]) * pw, spanY = (a1[1] - a0[1]) * ph;
  const w = forceW !== undefined ? forceW : spanX + (n.sizeDelta ? n.sizeDelta[0] : 0);
  const h = forceH !== undefined ? forceH : spanY + (n.sizeDelta ? n.sizeDelta[1] : 0);
  const ax = a0[0] * pw + pv[0] * spanX + (n.pos ? n.pos[0] : 0);
  const ay = a0[1] * ph + pv[1] * spanY + (n.pos ? n.pos[1] : 0);
  return {
    cx: ax + (0.5 - pv[0]) * w - pw / 2,
    cy: ay + (0.5 - pv[1]) * h - ph / 2,
    w, h, _ax: ax, _ay: ay, _pw: pw, _ph: ph, _pv: pv, laid: false, _fitW: null, _fitH: null,
  };
}

/** 解 UGUI 矩形：锚点 → ContentSizeFitter → LayoutGroup，最后把未接管节点的锚点按父级最终尺寸重算。 */
function resolveRects(scene, texts, canvas) {
  const nodes = scene.nodes;
  const n = nodes.length;
  const rect = new Array(n);
  const depth = new Array(n);
  const cw = canvas.w, ch = canvas.h;
  for (let i = 0; i < n; i++) {
    const nd = nodes[i], pr = nd.parent === null || nd.parent === undefined ? null : rect[nd.parent];
    depth[i] = pr ? depth[nd.parent] + 1 : 0;
    rect[i] = anchorRect(nd, pr ? pr.w : cw, pr ? pr.h : ch);
  }
  const order = [];
  for (let i = 0; i < n; i++) order.push(i);
  order.sort(function (a, b) { return depth[a] - depth[b]; });
  for (let pass = 0; pass < 3; pass++) {
    for (const idx of order) {
      const node = nodes[idx], rr = rect[idx];
      if (node.fit) {
        const gp = node.layout ? groupPreferred(nodes, idx, rect, texts) : null;
        if (gp) {
          if (node.fit[0] === 1) rr.w = rr._fitW = gp.minW;
          else if (node.fit[0] === 2) rr.w = rr._fitW = gp.prefW;
          if (node.fit[1] === 1) rr.h = rr._fitH = gp.minH;
          else if (node.fit[1] === 2) rr.h = rr._fitH = gp.prefH;
          rr.cx = rr._ax + (0.5 - rr._pv[0]) * rr.w - rr._pw / 2;
          rr.cy = rr._ay + (0.5 - rr._pv[1]) * rr.h - rr._ph / 2;
        }
      }
      if (node.layout) applyGroup(nodes, idx, rect, texts);
    }
  }
  for (let f = 0; f < n; f++) {
    const r2 = rect[f];
    if (r2.laid) continue;
    const pr2 = nodes[f].parent === null || nodes[f].parent === undefined ? null : rect[nodes[f].parent];
    const pw2 = pr2 ? pr2.w : cw, ph2 = pr2 ? pr2.h : ch;
    const fresh = anchorRect(nodes[f], pw2, ph2, r2._fitW === null ? undefined : r2._fitW, r2._fitH === null ? undefined : r2._fitH);
    fresh.laid = r2.laid;
    fresh._fitW = r2._fitW; fresh._fitH = r2._fitH;
    rect[f] = fresh;
  }
  return rect;
}

/**
 * 解场景并返回世界坐标 / 贴图外框。
 * filter 用来排除不进外框的节点（如倒计时的大底板）。
 */
export function layoutScene(scene, filter, texts, canvas) {
  const pass = layoutPass(scene, filter, texts, canvas);
  if (filter && (!isFinite(pass.box.x) || pass.box.w <= 0 || pass.box.h <= 0)) return layoutPass(scene, null, texts, canvas);
  return pass;
}

function layoutPass(scene, filter, texts, canvas) {
  const rects = resolveRects(scene, texts || {}, canvas || scene.canvas || CANVAS);
  const world = [];
  let minX = Infinity, maxX = -Infinity, minY = Infinity, maxY = -Infinity;
  scene.nodes.forEach(function (n, i) {
    const p = n.parent === null || n.parent === undefined ? null : world[n.parent];
    const r = rects[i];
    world[i] = {
      x: (p ? p.x : 0) + r.cx,
      y: (p ? p.y : 0) + r.cy,
      sx: (p ? p.sx : 1) * n.scale[0],
      sy: (p ? p.sy : 1) * n.scale[1],
    };
    if (!n.sprite) return;
    if (filter && !filter(relOf(n), n)) return;
    const w = Math.abs(r.w * world[i].sx), h = Math.abs(r.h * world[i].sy);
    minX = Math.min(minX, world[i].x - w / 2); maxX = Math.max(maxX, world[i].x + w / 2);
    minY = Math.min(minY, world[i].y - h / 2); maxY = Math.max(maxY, world[i].y + h / 2);
  });
  if (!isFinite(minX)) { minX = 0; maxX = 1; minY = 0; maxY = 1; }
  return { rects, world, box: { x: minX, y: minY, w: maxX - minX, h: maxY - minY } };
}

/**
 * 把一个场景挂到 container 上。
 * @param {HTMLElement} container
 * @param {object|string} sceneOrPrefab 场景 JSON 或 prefab 名
 * @param {{clip?: string, height?: number, width?: number, scale?: number, hide?: string[], cls?: string,
 *          texts?: Record<string,string>, textClass?: string, boxFilter?: Function, fit?: {w:number,h:number},
 *          hideIds?: (string|number)[]}} [opts]
 */
export async function mountUrsusScene(container, sceneOrPrefab, opts) {
  const o = opts || {};
  const scene = typeof sceneOrPrefab === 'string' ? await loadScene(sceneOrPrefab) : sceneOrPrefab;
  await preloadScene(scene);
  const laid = layoutScene(scene, o.boxFilter, o.texts, o.canvas);
  const rects = laid.rects, world = laid.world, box = laid.box;
  const scale = o.scale || 1;

  // fit：把整个场景等比装进 w×h（设计像素），再乘 scale —— 倒计时/横幅这类有超宽底衬的场景必须用
  let k = scale;
  let cssW = o.width || box.w, cssH = o.height || box.h;
  if (o.fit) {
    k = scale * Math.min(o.fit.w / box.w, o.fit.h / box.h);
    cssW = o.fit.w * scale;
    cssH = o.fit.h * scale;
  }
  if (container.__uClip) { container.classList.remove('u-' + container.__uClip); container.__uClip = ''; }
  container.classList.add('u-scene');
  container.dataset.prefab = scene.prefab;
  container.style.setProperty('--u-w', cssW + 'px');
  container.style.setProperty('--u-h', cssH + 'px');
  container.replaceChildren();

  const stage = document.createElement('div');
  stage.className = 'u-stage';
  stage.style.width = box.w + 'px';
  stage.style.height = box.h + 'px';
  const place = function (value) {
    stage.style.transform = 'translate(-50%,-50%) scale(' + value + ')';
  };
  place(k);
  container.appendChild(stage);

  const rectOf = function (n, i) {
    const w = world[i];
    const r = rects[i];
    const wpx = Math.abs(r.w * w.sx), hpx = Math.abs(r.h * w.sy);
    const sx = w.x - box.x;
    const sy = (box.y + box.h) - w.y;
    return { left: sx - wpx / 2, top: sy - hpx / 2, w: Math.max(1, wpx), h: Math.max(1, hpx) };
  };

  const hides = new Set(o.hide || []);
  const hideIds = new Set((o.hideIds || []).map(String));
  const nodes = [];
  const divs = new Array(scene.nodes.length).fill(null);
  const nodeRects = new Array(scene.nodes.length).fill(null);
  const skip = new Array(scene.nodes.length).fill(false);
  const hasChild = new Array(scene.nodes.length).fill(false);
  scene.nodes.forEach(function (n) {
    if (n.parent !== null && n.parent !== undefined && n.parent < scene.nodes.length) hasChild[n.parent] = true;
  });

  const textSlots = [];
  if (o.texts) {
    for (const key of Object.keys(o.texts)) {
      let idx = -1;
      scene.nodes.forEach(function (n, i) {
        if (idx >= 0) return;
        const p = relOf(n);
        if (samePath(p, key)) idx = i;
      });
      if (idx >= 0) textSlots.push({ key, idx });
    }
  }
  const textIdx = new Set(textSlots.map(function (s) { return s.idx; }));

  scene.nodes.forEach(function (n, i) {
    const nid = n.id !== undefined ? n.id : i;
    const parentIdx = n.parent === null || n.parent === undefined ? null : n.parent;
    if (parentIdx !== null && skip[parentIdx]) { skip[i] = true; return; }
    if (hides.has(n.path) || (n.rel && hides.has(n.rel)) || hideIds.has(String(nid))) { skip[i] = true; return; }
    const r = rectOf(n, i);
    nodeRects[i] = r;
    const el = document.createElement('div');
    el.className = 'u-node';
    el.setAttribute('data-u', String(nid));
    el.dataset.path = relOf(n) || n.path;
    if (n.sprite) el.dataset.sprite = n.sprite;
    const parentRect = parentIdx === null ? { left: 0, top: 0 } : nodeRects[parentIdx];
    el.style.left = (r.left - parentRect.left) + 'px';
    el.style.top = (r.top - parentRect.top) + 'px';
    el.style.width = r.w + 'px';
    el.style.height = r.h + 'px';
    // Unity 的 RectMask2D：导出里 clip:true 的节点（名字带 mask）把子树裁在它自己的矩形里。
    // 之前没做这一层，过渡动画里滑动的内容（作战/联防的 n/m 计数、终局血条的数字与图标）会画到遮罩外，
    // root_hp/light_mask 的 LP 高光带也从遮罩左边 125.7px 处直接亮在横幅上 ——
    // 就是用户 2026-12-01 报的「播放动画时个别 UI 在不该显示的位置显示出来」。
    // 遮罩节点自己是空图（kind:null），overflow:hidden 只裁子树，与 Unity 的 showMaskGraphic=false 一致。
    if (n.clip) el.style.overflow = 'hidden';
    if (n.active === false && !hasChild[i] && !textIdx.has(i) && !o.visibleInactive?.includes(relOf(n))) el.style.display = 'none';
    if (n.alpha !== undefined && n.alpha !== null && n.alpha < 0.999) el.style.setProperty('--u-node-alpha', String(n.alpha));
    if (textIdx.has(i)) el.style.zIndex = '3';
    if (n.rot) el.style.rotate = n.rot + 'rad';
    // 主题里大量光晕/闪光是 Additive（blend: add）；普通 alpha 叠上去会发灰。
    if (n.blend === 'add') el.style.mixBlendMode = 'screen';
    if (n.scale && (n.scale[0] < 0 || n.scale[1] < 0)) el.style.scale = (n.scale[0] < 0 ? -1 : 1) + ' ' + (n.scale[1] < 0 ? -1 : 1);
    const im = n.sprite ? IMG.get(n.sprite) : null;
    if (im) {
      if (n.sprite === 'text_matte' && n.color?.length >= 3) {
        // 阶段文字背光的源图是白色，实际颜色由 prefab 写入，透明度仍跟随动画。
        const color = n.color.slice(0, 3).map(channel => Math.round(channel * 255));
        const mask = `url("${im.src}") center / contain no-repeat`;
        el.style.backgroundColor = `rgb(${color.join(' ')})`;
        el.style.webkitMask = mask;
        el.style.mask = mask;
      } else if (n.imgType === 1 && Array.isArray(n.slice) && n.slice.some(function (v) { return v > 0; })) {
        // 九宫格：官方 sprite 的 border 在 slice 里，用 border-image 按原图边角拉伸
        el.style.boxSizing = 'border-box';
        el.style.borderStyle = 'solid';
        el.style.borderWidth = n.slice.map(function (v) { return (v * Math.abs(world[i].sx)) + 'px'; }).join(' ');
        el.style.borderImageSource = 'url("' + im.src + '")';
        el.style.borderImageSlice = n.slice.join(' ') + ' fill';
        el.style.borderImageRepeat = 'stretch';
        el.style.background = 'none';
      } else if (n.imgType === 2) {
        el.style.backgroundImage = 'url("' + im.src + '")';
        el.style.backgroundRepeat = 'repeat';
      } else {
        const e2 = preloadImage(im.src, { onError: (event) => recoverImageError(event) });
        e2.alt = '';
        e2.draggable = false;
        el.appendChild(e2);
      }
    }
    (parentIdx === null ? stage : divs[parentIdx]).appendChild(el);
    divs[i] = el;
    nodes.push(el);
  });

  const textEls = {};
  for (const slot of textSlots) {
    if (skip[slot.idx] || !divs[slot.idx]) continue;
    const n = scene.nodes[slot.idx];
    const el = document.createElement('span');
    el.className = 'u-text ' + (o.textClass || '');
    el.dataset.path = relOf(n);
    el.textContent = String(o.texts[slot.key]);
    el.style.left = '0px';
    el.style.top = '0px';
    el.style.width = '100%';
    el.style.height = '100%';
    divs[slot.idx].appendChild(el);
    textEls[slot.key] = el;
  }

  if (o.cls) container.classList.add(o.cls);
  let current = '';
  const api = {
    el: container,
    scene,
    box,
    play(clip) {
      if (current) container.classList.remove('u-' + current);
      current = clip || '';
      if (!current) { container.__uClip = ''; return api; }
      void container.offsetWidth;
      container.classList.add('u-' + current);
      container.__uClip = current;
      return api;
    },
    stop() { if (current) container.classList.remove('u-' + current); container.__uClip = ''; current = ''; return api; },
    text(key, value) { if (textEls[key]) textEls[key].textContent = String(value); return api; },
    node(id) { return container.querySelector('[data-u="' + id + '"]'); },
    hide(paths) {
      for (const el of nodes) {
        if ((paths || []).some(function (p) { return el.dataset.path === p || (el.dataset.path || '').slice(-(p.length + 1)) === '/' + p; })) el.style.display = 'none';
      }
      return api;
    },
    setScale(v) { place(v * k); return api; },
    destroy() {
      if (current) container.classList.remove('u-' + current);
      current = ''; container.__uClip = '';
      container.replaceChildren(); container.classList.remove('u-scene');
    },
  };
  if (o.clip) api.play(o.clip);
  return api;
}
