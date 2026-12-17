// 本地课表 · 校历网格、切周手势、课程详情和个性化设置。

import { isNative, onAppActive, onBackButton, exitApp } from "./platform.js";
import { fetchSchedule } from "./api.js";
import {
  loadSettings, saveSettings,
  loadCache, saveCache, clearCache,
  loadLastRefresh, saveLastRefresh,
  defaultSemester, defaultSemesterStart,
} from "./store.js";
import { icon } from "./icons.js";
import {
  WEEKDAY_NAMES, colOfWeekday, fmtYMD, parseYMD, fmtMonthDay, fmtDotDate,
  weekRangeOf, weekNoOf, inferSemesterStart, bigPeriodOf, BIG_PERIOD_CN, BIG_PERIOD_RANGE,
  todayColInWeek, DEFAULT_SEMESTER_START,
} from "./week.js";
import {
  DEFAULT_THEME, THEME_PRESETS, GLASS_TIERS, clamp, normalizeHex, validHex,
  hexToRgb, rgbToHex, rgbToHsv, hexToHsv, hsvToHex, buildTokens, resolveMode, resolveGlass,
  courseKey, buildDefaultHues, courseHex, coursePalette,
} from "./theme.js";
import { defaultPrefs, loadPrefsBundle, savePrefs, saveTheme, saveCourseColors, clearPersonalization, backupToText, parseBackup } from "./prefs.js";
import { DEFAULT_PERIOD_TIMES, courseProgress, dueReminder } from "./progress.js";
import { settingsRootHtml, settingsPageHtml, SETTINGS_PAGES, fmtRange } from "./settings.js";

const RESUME_REFRESH_MS = 60 * 1000;
const PERIOD_TIMES = DEFAULT_PERIOD_TIMES;

const state = {
  view: "boot",
  settingsPage: "root",
  settings: {
    semester: defaultSemester(),
    semester_start: DEFAULT_SEMESTER_START,
    start_source: "default",
  },
  cache: null,
  // —— 个性化 ——
  prefs: defaultPrefs(),
  themeColor: DEFAULT_THEME,
  courseColors: {},
  defaultHues: {},
  resolvedMode: "light",
  env: {},
  glassEff: null,
  tokens: null,
  autoGlassTier: null,
  autoDropped: false,
  battery: null,
  // —— 课表状态 ——
  week: 1,
  followCurrent: true,
  dayKey: "",
  lastPeriod: undefined,
  refreshing: false,
  banner: null,
  lastRefreshAt: 0,
  reminder: null,
  reminderKey: "",
  // —— 浮层 ——
  modal: null,
  sheet: null,
  picker: null,
  settingsRootScroll: 0,
  // —— 手势 / 动画 ——
  dragging: false,
  pendingRender: false,
  suppressClickUntil: 0,
};

let toastTimer = null;
let savePrefsTimer = null;
let pickerDrag = null;

// ------------------------------ 工具函数 ------------------------------
function esc(v) {
  return String(v == null ? "" : v)
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

/** 去掉【校区】前缀的教室名；空值兜底 */
function roomOf(name) {
  const s = String(name || "").replace(/^[【\[]([^】\]]*)[】\]]\s*/, "").replace(/\s+/g, " ").trim();
  return s || "教室待定";
}

function haptic(ms = 8) {
  if (!state.prefs.anim.haptics) return;
  try {
    if (navigator.userActivation && !navigator.userActivation.hasBeenActive) return;
    if (navigator.vibrate) navigator.vibrate(ms);
  } catch (e) {
    /* ignore */
  }
}

function semesterStart() {
  return state.settings.semester_start || defaultSemesterStart(state.settings.semester);
}

function maxWeek() {
  let m = 20;
  if (state.cache && Array.isArray(state.cache.courses)) {
    for (const c of state.cache.courses) {
      for (const w of c.weeks_list || []) if (w > m) m = w;
    }
  }
  return Math.min(Math.max(m, 20), 30);
}

function computeCurrentWeek(date = new Date()) {
  return weekNoOf(semesterStart(), date, maxWeek());
}

function todayKey() {
  return fmtYMD(new Date());
}

function currentPeriod(date = new Date()) {
  const mins = date.getHours() * 60 + date.getMinutes();
  for (const key of Object.keys(PERIOD_TIMES)) {
    const [s, e] = PERIOD_TIMES[key];
    if (mins >= s && mins <= e) return Number(key);
  }
  return null;
}

function weekRange(week) {
  return weekRangeOf(semesterStart(), week);
}

function fmtUpdated(ts) {
  if (!ts) return "尚未读取";
  const d = new Date(ts * 1000);
  const pad = (n) => String(n).padStart(2, "0");
  return `${d.getMonth() + 1}月${d.getDate()}日 ${pad(d.getHours())}:${pad(d.getMinutes())}`;
}

function fmtDayISO(iso) {
  const d = parseYMD(iso);
  if (!d) return iso || "—";
  return `${fmtMonthDay(d)} ${WEEKDAY_NAMES[d.getDay()]}`;
}

function semesterLabel() {
  return (state.cache && state.cache.semester) || state.settings.semester || defaultSemester();
}

function isActiveInWeek(c, week) {
  const wl = Array.isArray(c.weeks_list) ? c.weeks_list : [];
  return wl.length === 0 || wl.includes(week);
}

function coursesForWeek(week) {
  const courses = (state.cache && state.cache.courses) || [];
  return courses.filter((c) => isActiveInWeek(c, week));
}

function rebuildCourseMeta() {
  const courses = (state.cache && state.cache.courses) || [];
  state.defaultHues = buildDefaultHues(courses.map(courseKey));
}

function courseHexOf(c) {
  return courseHex(courseKey(c), state.courseColors, state.defaultHues);
}

function coursePalOf(c) {
  return coursePalette(courseHexOf(c), state.resolvedMode);
}

function findCourseByKey(key) {
  const courses = (state.cache && state.cache.courses) || [];
  return courses.find((c) => courseKey(c) === key) || null;
}

function toast(text, ms = 2000) {
  const el = document.getElementById("toast");
  if (!el) return;
  el.textContent = text;
  el.classList.add("show");
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => el.classList.remove("show"), ms);
}

/** 周次补充说明：仅单周 / 仅双周 / 每周 / 单周次 / 有间断 */
function parityInfo(c) {
  const raw = String(c.weeks || "");
  const wl = Array.isArray(c.weeks_list) ? c.weeks_list.slice().sort((a, b) => a - b) : [];
  if (!wl.length) return { short: "按周次", full: "以学校课表为准" };
  const min = wl[0];
  const max = wl[wl.length - 1];
  const hasOdd = /单/.test(raw);
  const hasEven = /双/.test(raw);
  if (hasOdd && hasEven) return { short: "单双周", full: `单周与双周均有安排，共 ${wl.length} 周` };
  if (hasOdd) return { short: "仅单周", full: `仅单周上课，共 ${wl.length} 周` };
  if (hasEven) return { short: "仅双周", full: `仅双周上课，共 ${wl.length} 周` };
  if (wl.length === 1) return { short: "单周次", full: `仅第 ${min} 周上课` };
  if (wl.length === max - min + 1) return { short: "每周", full: `第 ${min}–${max} 周每周都上，共 ${wl.length} 周` };
  return { short: "有间断", full: `第 ${min}–${max} 周期间共 ${wl.length} 周上课，有间断` };
}

// ------------------------------ 主题 / 液态玻璃 / 壁纸 ------------------------------
function readEnv() {
  const mqReduce = window.matchMedia ? window.matchMedia("(prefers-reduced-motion: reduce)") : null;
  const mqDark = window.matchMedia ? window.matchMedia("(prefers-color-scheme: dark)") : null;
  const gp = state.prefs.glass;
  const lowBattery = !!(state.battery && state.battery.charging === false && state.battery.level <= 0.2);
  const env = {
    cores: Number(navigator.hardwareConcurrency) || 4,
    mem: Number(navigator.deviceMemory) || 4,
    prefersDark: !!(mqDark && mqDark.matches),
    reducedMotion: !!(mqReduce && mqReduce.matches) || gp.reduceMotion === true,
    savePower: gp.savePower === true || lowBattery,
    lowBattery,
  };
  if (env.savePower) env.autoTier = "low";
  if (state.autoGlassTier) env.tierOverride = state.autoGlassTier;
  state.env = env;
}

/** 判断 CSS 颜色是否偏亮（决定状态栏图标用深色还是浅色） */
function isLightCssColor(color) {
  const s = String(color || "").trim();
  let r, g, b;
  let m = s.match(/^#([0-9a-f]{3}|[0-9a-f]{6})$/i);
  if (m) {
    let h = m[1];
    if (h.length === 3) h = h.split("").map((c) => c + c).join("");
    r = parseInt(h.slice(0, 2), 16);
    g = parseInt(h.slice(2, 4), 16);
    b = parseInt(h.slice(4, 6), 16);
  } else {
    m = s.match(/^rgba?\(\s*([\d.]+)[,\s]+([\d.]+)[,\s]+([\d.]+)/i);
    if (!m) return true;
    r = Number(m[1]);
    g = Number(m[2]);
    b = Number(m[3]);
  }
  if (![r, g, b].every((n) => isFinite(n))) return true;
  const lum = (0.299 * r + 0.587 * g + 0.114 * b) / 255;
  return lum > 0.56;
}

function applySafeInsets(top, bottom) {
  const root = document.documentElement;
  const t = Number(top);
  const b = Number(bottom);
  if (isFinite(t) && t >= 0) root.style.setProperty("--safe-top", Math.round(t) + "px");
  if (isFinite(b) && b >= 0) root.style.setProperty("--safe-bottom", Math.round(b) + "px");
}

window.__timetableApplyInsets = function (top, bottom) {
  applySafeInsets(top, bottom);
};

function syncNativeInsets() {
  try {
    const Native = window.TimetableNative;
    if (Native && typeof Native.getSafeAreaInsets === "function") {
      const raw = String(Native.getSafeAreaInsets() || "");
      const parts = raw.split(",").map(Number);
      if (parts.length >= 2 && [parts[0], parts[1]].every((n) => isFinite(n))) {
        applySafeInsets(parts[0], parts[1]);
      }
    }
  } catch (e) {
    /* ignore */
  }
}

function applyStatusBarTone(bgColor, mode) {
  // 壁纸模式按当前明暗模式判定；纯色/渐变按实际背景色亮度判定
  const darkIcons = bgColor ? isLightCssColor(bgColor) : mode !== "dark";
  state.statusBarDarkIcons = !!darkIcons;
  try {
    if (window.TimetableNative && typeof window.TimetableNative.setStatusBarStyle === "function") {
      window.TimetableNative.setStatusBarStyle(!!darkIcons);
    }
  } catch (e) {
    /* ignore */
  }
}

/** 壁纸模式：采样缩略图亮度并叠加遮罩，决定状态栏图标明暗 */
function analyzeWallpaperTone(bg, mode) {
  const src = bg.image;
  if (!src) return;
  const dim = Number(bg.dim) || 0;
  const dark = mode === "dark";
  const veilA = dark ? dim : dim * 0.88;
  const veilLum = dark ? 0 : 1;
  const done = (light) => {
    state.wpTone = { src, mode, dim, light };
    applyStatusBarTone(light ? "#ffffff" : "#000000", mode);
  };
  try {
    const img = new Image();
    img.onload = () => {
      try {
        const cv = document.createElement("canvas");
        cv.width = 16;
        cv.height = 16;
        const ctx = cv.getContext("2d");
        if (!ctx) return done(!dark);
        ctx.drawImage(img, 0, 0, 16, 16);
        const d = ctx.getImageData(0, 0, 16, 16).data;
        let sum = 0;
        let n = 0;
        for (let i = 0; i < d.length; i += 4) {
          sum += (0.299 * d[i] + 0.587 * d[i + 1] + 0.114 * d[i + 2]) / 255;
          n++;
        }
        const avg = n ? sum / n : 0.5;
        const lum = avg * (1 - veilA) + veilLum * veilA;
        done(lum > 0.56);
      } catch (e) {
        done(!dark);
      }
    };
    img.onerror = () => done(!dark);
    img.src = src;
  } catch (e) {
    done(!dark);
  }
}

function applyVisuals() {
  readEnv();
  const root = document.documentElement;
  const mode = resolveMode(state.prefs.mode, state.env.prefersDark);
  state.resolvedMode = mode;
  const gr = resolveGlass(state.prefs.glass, state.env);
  state.glassEff = gr;
  const tok = buildTokens({ themeColor: state.themeColor, mode, prefs: Object.assign({}, state.prefs, { glassEff: gr, env: state.env }) });
  state.tokens = tok;
  for (const k of Object.keys(tok.vars)) root.style.setProperty(k, tok.vars[k]);

  const p = state.prefs;
  root.style.setProperty("--font-scale", String(p.font.scale));
  root.style.setProperty("--card-scale", String(p.font.cardScale));
  root.style.setProperty("--card-weight", String(p.font.weight));
  root.style.setProperty("--card-radius", (p.card.radiusEnabled ? p.card.radius : 0) + "px");
  root.style.setProperty("--card-opacity", String(p.card.opacity));
  root.style.setProperty("--name-lines", String(p.fields.nameLines));
  root.style.setProperty("--room-lines", String(p.fields.roomLines));
  root.style.setProperty("--card-fs", (11 * p.font.cardScale).toFixed(2) + "px");
  root.style.setProperty("--card-room-fs", (9 * p.font.cardScale).toFixed(2) + "px");
  root.style.setProperty("--card-teacher-fs", (8.5 * p.font.cardScale).toFixed(2) + "px");
  const lineBase = mode === "dark" ? 0.12 : 0.08;
  root.style.setProperty(
    "--grid-line",
    p.grid.lines ? `rgba(${mode === "dark" ? "255,255,255" : "15,21,33"},${(lineBase * p.grid.lineOpacity).toFixed(3)})` : "transparent"
  );

  root.setAttribute("data-theme", mode);
  root.setAttribute("data-card-style", p.card.style);
  root.setAttribute("data-card-border", p.card.border ? "1" : "0");
  root.setAttribute("data-card-radius", p.card.radiusEnabled ? "on" : "off");
  root.setAttribute("data-tier", gr.tier);
  root.classList.toggle("glass-off", !gr.enabled);
  root.classList.toggle("tier-low", gr.tier === "low");
  root.classList.toggle("tier-ultra", gr.tier === "ultra");
  root.classList.toggle("flow-on", gr.enabled && gr.flow);
  root.classList.toggle("refract-on", gr.enabled && gr.refract);
  root.classList.toggle("press-on", !!p.anim.press);

  // 背景（渐变 / 纯色 / 图片）：全部渲染在 body 顶层的 #appBgRoot 固定层内
  const bg = p.bg;
  const solid = mode === "dark" ? bg.solidDark : bg.solidLight;
  const useImg = bg.type === "image" && !!bg.image;
  if (bg.type === "solid") {
    root.style.setProperty("--bg-active", solid);
  } else if (bg.type === "image") {
    root.style.setProperty("--bg-active", mode === "dark" ? "#0A0C12" : "#F2F4F9");
  } else {
    root.style.setProperty("--bg-active", tok.vars["--bg"]);
  }
  root.style.setProperty("--bg-grad-1", bg.type === "gradient" ? tok.vars["--bg-grad-1"] : "transparent");
  root.style.setProperty("--bg-grad-2", bg.type === "gradient" ? tok.vars["--bg-grad-2"] : "transparent");
  root.style.setProperty("--bg-grad-3", bg.type === "gradient" ? tok.vars["--bg-grad-3"] : "transparent");
  document.body.setAttribute("data-bg", useImg ? "wallpaper" : bg.type);
  const bgSolidEl = document.getElementById("bgSolid");
  if (bgSolidEl) bgSolidEl.style.background = root.style.getPropertyValue("--bg-active") || "var(--bg)";
  const bgGradientEl = document.getElementById("bgGradient");
  if (bgGradientEl) {
    bgGradientEl.style.backgroundImage =
      bg.type === "gradient"
        ? `radial-gradient(520px 320px at 88% -70px, ${tok.vars["--bg-grad-1"]}, transparent 70%), radial-gradient(420px 280px at -12% 22%, ${tok.vars["--bg-grad-2"]}, transparent 72%), radial-gradient(460px 320px at 105% 78%, ${tok.vars["--bg-grad-3"]}, transparent 72%)`
        : "none";
  }
  const bgWpEl = document.getElementById("bgWallpaper");
  if (bgWpEl) {
    bgWpEl.style.display = useImg ? "block" : "none";
    if (useImg) {
      bgWpEl.style.backgroundImage = `url("${bg.image}")`;
      bgWpEl.style.filter = `blur(${bg.blur}px)`;
    } else {
      bgWpEl.style.backgroundImage = "none";
      bgWpEl.style.filter = "none";
    }
  }
  const bgDimEl = document.getElementById("bgDim");
  if (bgDimEl) bgDimEl.style.background = useImg ? `rgba(0,0,0,${bg.dim})` : "transparent";
  const bgActive = (root.style.getPropertyValue("--bg-active") || tok.vars["--bg"] || "").trim();
  let meta = document.querySelector('meta[name="theme-color"]');
  if (meta && bgActive) meta.setAttribute("content", bgActive);
  if (bg.type === "image" && bg.image) {
    const t = state.wpTone;
    if (t && t.src === bg.image && t.mode === mode && t.dim === bg.dim) {
      applyStatusBarTone(t.light ? "#ffffff" : "#000000", mode);
    } else {
      applyStatusBarTone("", mode);
      analyzeWallpaperTone(bg, mode);
    }
  } else {
    applyStatusBarTone(bgActive, mode);
  }
}

// —— 液态玻璃掉帧监控：连续 3 个采样窗口 < 40 FPS 自动降档 ——
const glassMon = { raf: 0, frames: 0, t0: 0, bad: 0, active: false };

function stopGlassMonitor() {
  glassMon.active = false;
  if (glassMon.raf) cancelAnimationFrame(glassMon.raf);
  glassMon.raf = 0;
}

function startGlassMonitor() {
  stopGlassMonitor();
  const gr = state.glassEff;
  if (!gr || !gr.enabled) return;
  const requested = state.prefs.glass.tier;
  const need = requested === "auto" || gr.tier === "ultra";
  if (!need || gr.tier === "low") return;
  glassMon.active = true;
  glassMon.frames = 0;
  glassMon.bad = 0;
  glassMon.t0 = performance.now();
  const loop = (t) => {
    if (!glassMon.active) return;
    glassMon.frames++;
    const dt = t - glassMon.t0;
    if (dt >= 1500) {
      const fps = (glassMon.frames * 1000) / dt;
      glassMon.frames = 0;
      glassMon.t0 = t;
      const busy = document.hidden || !!state.sheet || !!state.modal || !!state.picker || state.dragging;
      if (!busy && fps < 40) glassMon.bad++;
      else if (fps >= 48) glassMon.bad = Math.max(0, glassMon.bad - 1);
      if (glassMon.bad >= 3 && state.glassEff && state.glassEff.tier !== "low") {
        glassMon.bad = 0;
        autoDowngradeGlass(fps);
        return;
      }
    }
    glassMon.raf = requestAnimationFrame(loop);
  };
  glassMon.raf = requestAnimationFrame(loop);
}

function autoDowngradeGlass(fps) {
  const cur = state.glassEff ? state.glassEff.tier : "balanced";
  const next = cur === "ultra" ? "balanced" : "low";
  if (cur === "low") return;
  state.autoGlassTier = next;
  state.autoDropped = true;
  applyVisuals();
  toast(`检测到掉帧（约 ${Math.round(fps)} FPS），液态玻璃已自动降为${GLASS_TIERS[next].label}档`, 3200);
  if (state.view === "settings") renderAll({ keepScroll: true });
  else if (state.view === "home") renderHomeMain();
  startGlassMonitor();
}

// ------------------------------ 应用栏 + 周切换 ------------------------------
function weekPillsHtml() {
  const cur = computeCurrentWeek();
  const total = maxWeek();
  let html = "";
  for (let w = 1; w <= total; w++) {
    const active = w === state.week;
    html += `<button type="button" class="week-pill ${active ? "active" : ""}" data-action="set-week" data-week="${w}">第${w}周${w === cur ? '<i class="cur-dot"></i>' : ""}</button>`;
  }
  return html;
}

function syncRefreshUI() {
  const btn = document.getElementById("btnRefresh");
  if (btn) btn.classList.toggle("spinning", !!state.refreshing);
  document.querySelectorAll(".sync-bar").forEach((el) => el.classList.toggle("active", !!state.refreshing));
}

function renderAppbar() {
  const bar = document.getElementById("appbar");
  if (!bar) return;
  if (state.view === "home") {
    const week = state.week;
    const cur = computeCurrentWeek();
    const isCur = week === cur;
    const range = weekRange(week);
    const total = maxWeek();
    bar.className = "appbar lg home";
    bar.innerHTML = `
      <div class="appbar-inner">
        <div class="home-head">
          <div class="kicker">
            <span class="kicker-logo">${icon("calendar", 13, 2.2)}</span>
            <span>本地课表</span>
            <span class="kicker-dot"></span>
            <span>${state.cache?.source === "demo" ? "示例课表" : esc(semesterLabel())}</span>
          </div>
          <div class="home-week-line">
            <h1 class="home-week" id="homeWeek">第 ${week} 周</h1>
            <span class="badge-now" id="homeBadge" ${isCur ? "" : "hidden"}>本周</span>
          </div>
          <div class="home-date-line">
            <span class="date-range" id="homeRange">${range.text}</span>
            <button type="button" class="mini-pill" id="homeBackCur" data-action="go-current-week" ${isCur ? "hidden" : ""}>回到本周</button>
          </div>
        </div>
        <div class="appbar-actions">
          <button type="button" class="round-btn ${state.refreshing ? "spinning" : ""}" id="btnRefresh" data-action="refresh" aria-label="刷新课表" title="刷新课表">${icon("refresh", 20, 2.1)}</button>
          <button type="button" class="round-btn" data-action="open-settings" aria-label="设置" title="设置">${icon("settings", 20, 1.9)}</button>
        </div>
      </div>
      <nav class="week-nav" aria-label="周次切换">
        <button type="button" class="wk-arrow" id="prevBtn" data-action="prev-week" aria-label="上一周" ${week <= 1 ? "disabled" : ""}>${icon("chevronLeft", 18, 2.4)}</button>
        <div class="week-pills" id="weekPills"><div class="week-pills-track" id="weekPillsTrack"><span class="week-pill-ind" id="weekPillInd" aria-hidden="true"></span>${weekPillsHtml()}</div></div>
        <button type="button" class="wk-arrow" id="nextBtn" data-action="next-week" aria-label="下一周" ${week >= total ? "disabled" : ""}>${icon("chevronRight", 18, 2.4)}</button>
      </nav>
      <div class="sync-bar ${state.refreshing ? "active" : ""}"></div>`;
    placePillIndicator(false);
  } else {
    const title = SETTINGS_PAGES[state.settingsPage] || "设置";
    const canBack = state.view === "settings";
    bar.className = "appbar lg sub";
    bar.innerHTML = `
      <div class="appbar-inner">
        ${canBack ? `<button type="button" class="round-btn plain" data-action="back" aria-label="返回">${icon("back", 22, 2.2)}</button>` : '<div class="round-btn placeholder"></div>'}
        <div class="page-title">${title}</div>
        <div class="round-btn placeholder"></div>
      </div>
      <div class="sync-bar"></div>`;
  }
}

function pillEls() {
  return {
    wrap: document.getElementById("weekPills"),
    track: document.getElementById("weekPillsTrack"),
    ind: document.getElementById("weekPillInd"),
  };
}

function placePillIndicator(animate = false) {
  const { wrap, track, ind } = pillEls();
  if (!wrap || !track || !ind) return;
  const act = track.querySelector(".week-pill.active");
  if (!act) return;
  const left = act.offsetLeft;
  const w = act.offsetWidth;
  if (animate) {
    ind.style.transition = "transform .46s cubic-bezier(.3,1.28,.44,1), width .46s cubic-bezier(.3,1.28,.44,1)";
  } else {
    ind.style.transition = "none";
  }
  ind.style.width = w + "px";
  ind.style.transform = `translate3d(${left}px,0,0)`;
  const target = Math.max(0, left - wrap.clientWidth / 2 + w / 2);
  if (animate && wrap.scrollTo) wrap.scrollTo({ left: target, behavior: "smooth" });
  else wrap.scrollLeft = target;
}

function pillDragRects() {
  const { track } = pillEls();
  if (!track) return null;
  const act = track.querySelector(".week-pill.active");
  if (!act) return null;
  const rect = (el) => (el && el.classList.contains("week-pill") ? { l: el.offsetLeft, w: el.offsetWidth } : null);
  return {
    cur: { l: act.offsetLeft, w: act.offsetWidth },
    next: state.week < maxWeek() ? rect(act.nextElementSibling) : null,
    prev: state.week > 1 ? rect(act.previousElementSibling) : null,
  };
}

/** p > 0 朝下一周胶囊滑动，p < 0 朝上一周 */
function setPillDrag(p, rects) {
  const { ind } = pillEls();
  if (!ind || !rects) return;
  let t = clamp(p, -1, 1);
  const nb = t >= 0 ? rects.next : rects.prev;
  if (!nb) t = 0;
  const a = Math.abs(t);
  const l = rects.cur.l + ((nb ? nb.l : rects.cur.l) - rects.cur.l) * a;
  const w = rects.cur.w + ((nb ? nb.w : rects.cur.w) - rects.cur.w) * a;
  ind.style.transition = "none";
  ind.style.width = w + "px";
  ind.style.transform = `translate3d(${l}px,0,0)`;
}

function updateWeekHeader(animate = false) {
  const week = state.week;
  const cur = computeCurrentWeek();
  const isCur = week === cur;
  const range = weekRange(week);
  const total = maxWeek();
  const hw = document.getElementById("homeWeek");
  if (hw) hw.textContent = `第 ${week} 周`;
  const badge = document.getElementById("homeBadge");
  if (badge) badge.hidden = !isCur;
  const hr = document.getElementById("homeRange");
  if (hr) hr.textContent = range.text;
  const back = document.getElementById("homeBackCur");
  if (back) back.hidden = isCur;
  const prev = document.getElementById("prevBtn");
  if (prev) prev.disabled = week <= 1;
  const next = document.getElementById("nextBtn");
  if (next) next.disabled = week >= total;
  const { track } = pillEls();
  if (track) {
    track.querySelectorAll(".week-pill").forEach((el) => {
      el.classList.toggle("active", Number(el.getAttribute("data-week")) === week);
    });
  }
  placePillIndicator(animate);
}

function renderBanner() {
  const b = state.banner;
  if (!b) return "";
  const action = '<button type="button" class="banner-action" data-action="refresh">重试</button>';
  return `
    <div class="banner error" role="alert">
      <div class="banner-ic">${icon("alert", 19, 2)}</div>
      <div class="banner-body">
        <div class="banner-title">${esc(b.title)}</div>
        <div class="banner-desc">${esc(b.desc || "")}</div>
      </div>
      ${action}
    </div>`;
}

// ------------------------------ 课前提醒 ------------------------------
function refreshReminder({ notify = true } = {}) {
  const r = state.prefs.remind;
  let due = null;
  if (r.enabled && state.cache && state.view === "home" && state.prefs.display) {
    due = dueReminder(state.cache.courses, {
      week: computeCurrentWeek(),
      date: new Date(),
      ahead: r.ahead,
      dndStart: r.dndStart,
      dndEnd: r.dndEnd,
      times: PERIOD_TIMES,
    });
  }
  const key = due ? `${todayKey()}|${courseKey(due.course)}|${due.course.start_period}` : "";
  const changed = key !== (state.reminderKey || "");
  state.reminder = due;
  if (due && changed) {
    state.reminderKey = key;
    if (notify) {
      toast(`还有 ${due.diff} 分钟上课：${due.course.course_name}`, 3400);
      haptic(40);
    }
  } else if (!due) {
    state.reminderKey = "";
  }
  return changed;
}

function renderReminder() {
  const r = state.reminder;
  if (!r) return "";
  const c = r.course;
  return `<div class="remind-banner lg" role="status">
    <span class="remind-ic">${icon("bell", 17, 2)}</span>
    <span class="remind-main"><b>${esc(c.course_name)}</b><small id="remindText">${r.diff <= 1 ? "即将开始" : `还有 ${r.diff} 分钟`} · ${esc(c.periods || "")} · ${esc(roomOf(c.classroom))}</small></span>
  </div>`;
}

function updateReminderBanner() {
  const el = document.getElementById("remindText");
  const r = state.reminder;
  if (!el || !r) return;
  el.textContent = `${r.diff <= 1 ? "即将开始" : `还有 ${r.diff} 分钟`} · ${r.periods || ""} · ${roomOf(r.course.classroom)}`;
}

// ------------------------------ 网格课表 ------------------------------
function visibleCols() {
  return [0, 1, 2, 3, 4, 5, 6];
}

function gridColOf(col) {
  return visibleCols().indexOf(col);
}

function cardNeededHeight() {
  const p = state.prefs;
  const fs = p.font.cardScale;
  const nameH = p.fields.nameLines * 11 * fs * 1.26;
  let extra = 0;
  if (p.fields.room) extra += p.fields.roomLines * 9 * fs * 1.26;
  if (p.fields.teacher) extra += 8.5 * fs * 1.32;
  if (p.fields.progress) extra += 13;
  if (extra > 0) extra += 3;
  return Math.ceil(16 + nameH + extra + 8);
}

function rowHeightPx() {
  const base = { compact: 86, standard: 104, loose: 126 }[state.prefs.card.density] || 104;
  return Math.max(base, cardNeededHeight());
}

function buildGridModel(week, rowFloor) {
  const all = (state.cache && state.cache.courses) || [];
  const active = all.filter((c) => isActiveInWeek(c, week));
  const vc = visibleCols();
  const allowed = new Set(vc);
  let maxRow = Math.max(5, Number(rowFloor) || 5);
  const byCol = new Map(vc.map((c) => [c, []]));

  for (const c of active) {
    const col = colOfWeekday(c.weekday);
    if (!allowed.has(col)) continue;
    const e1 = bigPeriodOf(c.end_period || c.start_period);
    if (e1 > maxRow) maxRow = e1;
    byCol.get(col).push({ c, s: Math.max(1, bigPeriodOf(c.start_period)), e: Math.max(1, e1) });
  }
  maxRow = Math.min(maxRow, BIG_PERIOD_CN.length);

  const clusters = [];
  for (const col of vc) {
    const items = byCol.get(col).sort(
      (a, b) => a.s - b.s || a.e - b.e || String(a.c.course_name).localeCompare(String(b.c.course_name), "zh-CN")
    );
    let cur = null;
    for (const it of items) {
      const s = Math.max(1, Math.min(maxRow, it.s));
      const e = Math.max(s, Math.min(maxRow, it.e));
      if (cur && s <= cur.e) {
        cur.e = Math.max(cur.e, e);
        cur.courses.push(it.c);
      } else {
        cur = { col, r: s, e, courses: [it.c], ghost: false };
        clusters.push(cur);
      }
    }
  }
  for (const cl of clusters) {
    cl.span = cl.e - cl.r + 1;
    cl.courses.sort(
      (a, b) =>
        (b.weeks_list ? b.weeks_list.length : 0) - (a.weeks_list ? a.weeks_list.length : 0) ||
        String(a.course_name).localeCompare(String(b.course_name), "zh-CN")
    );
  }

  // 非本周课程弱化显示：仅在空白位置放“幽灵卡”，与本周课程同格时不显示
  if (state.prefs.display.otherWeek === "mute") {
    const placed = clusters.map((cl) => ({ col: cl.col, s: cl.r, e: cl.e }));
    for (const c of all) {
      if (active.includes(c)) continue;
      const col = colOfWeekday(c.weekday);
      if (!allowed.has(col)) continue;
      const s = Math.max(1, bigPeriodOf(c.start_period));
      const e = Math.max(s, Math.min(maxRow, bigPeriodOf(c.end_period || c.start_period)));
      if (placed.some((p) => p.col === col && s <= p.e && e >= p.s)) continue;
      placed.push({ col, s, e });
      clusters.push({ col, r: s, e, span: e - s + 1, courses: [c], ghost: true });
    }
  }
  clusters.sort((a, b) => a.col - b.col || a.r - b.r);
  return { maxRow, clusters, active };
}

function gridHtml(week, rowFloor) {
  const { maxRow, clusters } = buildGridModel(week, rowFloor);
  const range = weekRange(week);
  const now = new Date();
  const prefs = state.prefs;
  const vc = visibleCols();
  const tcRaw = todayColInWeek(semesterStart(), week, now);
  const todayCol = tcRaw >= 0 && gridColOf(tcRaw) >= 0 ? tcRaw : -1;
  const nowP = prefs.display.nowLine ? currentPeriod(now) : null;
  const nowRow = nowP ? bigPeriodOf(nowP) : 0;
  const rowH = rowHeightPx();
  const monthLabel = `${range.start.getMonth() + 1}月`;

  let html = `<div class="timetable ${prefs.grid.lines ? "has-lines" : "no-lines"}" style="--rows:${maxRow};--cols:7;--row-h:${rowH}px">`;
  html += `<div class="tt-corner" style="grid-row:1;grid-column:1"><span>${monthLabel}</span></div>`;
  vc.forEach((col, i) => {
    const d = range.dates[col];
    const cls = ["tt-day"];
    if (col === todayCol) cls.push("is-today");
    if (col === 0 || col === 6) cls.push("is-weekend");
    html += `<div class="${cls.join(" ")}" style="grid-row:1;grid-column:${i + 2}">
      <span class="tt-day-name">${WEEKDAY_NAMES[col]}</span>
      <span class="tt-day-date">${fmtDotDate(d)}</span>
    </div>`;
  });
  for (let r = 1; r <= maxRow; r++) {
    const isNowRow = r === nowRow && todayCol >= 0;
    html += `<div class="tt-axis ${isNowRow ? "is-now" : ""}" style="grid-row:${r + 1};grid-column:1">
      <b>${BIG_PERIOD_CN[r - 1]}</b><small>${BIG_PERIOD_RANGE[r - 1] || ""}</small>
    </div>`;
    for (let i = 0; i < vc.length; i++) {
      html += `<div class="tt-cell" style="grid-row:${r + 1};grid-column:${i + 2}"></div>`;
    }
  }
  for (const cl of clusters) {
    const gc = gridColOf(cl.col);
    if (gc < 0) continue;
    const c = cl.courses[0];
    const isNow = !cl.ghost && todayCol === cl.col && nowRow >= cl.r && nowRow <= cl.e;
    if (cl.ghost) {
      html += `<div class="tt-card is-ghost" style="grid-row:${cl.r + 1} / span ${cl.span};grid-column:${gc + 2};--c-bar:${coursePalOf(c).bar}" aria-hidden="true">
        <span class="tt-card-name">${esc(c.course_name)}</span>
        <span class="tt-card-room">${esc(roomOf(c.classroom))}</span>
      </div>`;
      continue;
    }
    html += cardHtml(cl, gc, isNow, 2);
  }
  html += `</div>`;
  return html;
}

function cardHtml(cl, gc, isNow, colOff = 2) {
  const c = cl.courses[0];
  const pal = coursePalOf(c);
  const f = state.prefs.fields;
  const multi = cl.courses.length > 1;
  const prog = f.progress ? courseProgress(c, semesterStart(), new Date(), PERIOD_TIMES) : null;
  const style = state.prefs.card.style;
  const label = `${c.course_name} ${c.periods || ""}${multi ? ` 等 ${cl.courses.length} 门课` : ""}`;
  return `<button type="button" class="tt-card ${isNow ? "is-now" : ""} ${multi ? "is-multi" : ""}" style="grid-row:${cl.r + 1} / span ${cl.span};grid-column:${gc + colOff};--c-bar:${pal.bar};--c-tint:${pal.tint};--c-solid:${pal.solid};--c-ink:${pal.ink}" data-action="open-cell" data-col="${cl.col}" data-row="${cl.r}" aria-label="${esc(label)}">
      ${style === "bar" ? "" : '<span class="tt-card-bar" aria-hidden="true"></span>'}
      <span class="tt-card-body">
        <span class="tt-card-name">${esc(c.course_name)}</span>
        ${f.room ? `<span class="tt-card-room">${esc(roomOf(c.classroom))}</span>` : ""}
        ${f.teacher && c.teacher ? `<span class="tt-card-teacher">${esc(c.teacher)}</span>` : ""}
        ${f.progress && prog && prog.total ? `<span class="tt-card-prog">${prog.current}/${prog.total} 节</span>` : ""}
      </span>
      ${multi ? `<span class="tt-card-more" aria-hidden="true">+${cl.courses.length - 1}</span>` : ""}
      ${isNow ? '<span class="tt-card-dot" aria-hidden="true"></span>' : ""}
    </button>`;
}

// ------------------------------ 首页（单屏 7 天课表 + 横向拖动轨道） ------------------------------
const EMPTY_WEEK_HTML = `<div class="state-card empty-week lg-plain">
  <div class="state-icon blue">${icon("sparkle", 30, 1.8)}</div>
  <h2>本周暂无课程</h2>
  <p>假期或空周，左右滑动切换其他周看看</p>
</div>`;

function paneHtml(w, opts) {
  const o = opts || {};
  const active = coursesForWeek(w);
  const totalCourses = (state.cache && state.cache.courses.length) || 0;
  const rowFloor = o.rowFloor || 5;
  const cls = "pane" + (o.current ? " is-current" : "");
  const aria = o.hidden ? ' aria-hidden="true"' : "";
  const foot = `<div class="tt-foot"><span class="tt-foot-dot"></span>${w === computeCurrentWeek() ? "本周" : `第 ${w} 周`} ${active.length} 门课 · 全学期 ${totalCourses} 门 · 更新于 ${fmtUpdated(state.cache.fetched_at)}</div>`;
  if (active.length === 0) {
    return `<section class="${cls}" data-week="${w}"${aria}><div class="week-empty-wrap">${EMPTY_WEEK_HTML}</div>${foot}</section>`;
  }
  return `<section class="${cls}" data-week="${w}"${aria}>${gridHtml(w, rowFloor)}${foot}</section>`;
}

function renderHomeMain() {
  const main = document.getElementById("main");
  if (!main) return;
  refreshReminder({ notify: true });
  const week = state.week;
  const head = renderBanner() + renderReminder();

  if (!state.cache) {
    main.innerHTML = head + emptyOrLoadingHtml();
    return;
  }

  const total = maxWeek();
  const prevW = week > 1 ? week - 1 : null;
  const nextW = week < total ? week + 1 : null;
  // 相邻三周共用相同的行数，避免左右滑动时课表高度跳动
  let rowFloor = 5;
  for (const w of [prevW, week, nextW]) {
    if (w) rowFloor = Math.max(rowFloor, buildGridModel(w).maxRow);
  }
  const panes =
    (prevW ? paneHtml(prevW, { rowFloor, hidden: true }) : "") +
    paneHtml(week, { rowFloor, current: true }) +
    (nextW ? paneHtml(nextW, { rowFloor, hidden: true }) : "");

  const ptrHtml = `<div class="ptr" id="ptr"><span class="ptr-ic">${icon("refresh", 15, 2.2)}</span><span id="ptrText">下拉刷新</span></div>`;
  const viewportHtml = `<div class="schedule-viewport" id="scheduleViewport"><div class="schedule-track" id="scheduleTrack">${panes}</div></div>`;

  let fabHtml = "";
  if (state.prefs.display.fab && week !== computeCurrentWeek()) {
    fabHtml = `<button type="button" class="fab lg" data-action="go-current-week">${icon("calendar", 16, 2.1)}<span>回到本周</span></button>`;
  }

  main.innerHTML = `<div class="home-pull" id="homePull">${ptrHtml}${head}${viewportHtml}</div>${fabHtml}`;

  // 轨道默认把“当前周”居中；记录家位置，拖拽与提交都以它为基准
  const curPane = main.querySelector("#scheduleTrack > .pane.is-current");
  swipe.homeTx = curPane ? -curPane.offsetLeft : 0;
  swipe.offset = 0;
  applyTrackOffset(0, null);
  bindSwipeTouch();

  // 刷新过程中发生重绘时，保持下拉停留视觉，避免内容跳回顶部
  if (pull.refreshing) {
    applyPullOffset(PULL_HOLD, false);
    updatePullIndicator(0, "loading");
  }
}

function emptyOrLoadingHtml() {
  if (state.banner) return "";
  return `<div class="state-card lg-plain loading">
    <div class="state-icon blue spinning">${icon("refresh", 28, 2)}</div>
    <h2>正在读取本地课表…</h2>
  </div>`;
}

// ------------------------------ 课程详情 Bottom Sheet ------------------------------
function openCell(col, row) {
  if (performance.now() < state.suppressClickUntil) return;
  const model = buildGridModel(state.week);
  const cl = model.clusters.find((x) => !x.ghost && x.col === col && x.r === row);
  if (!cl) return;
  haptic(6);
  if (cl.courses.length === 1) {
    state.sheet = { mode: "detail", course: cl.courses[0], cell: { col, r: row, span: cl.span }, fromList: false };
  } else {
    state.sheet = { mode: "cell", cell: { col, r: row, span: cl.span }, courses: cl.courses };
  }
  renderOverlays();
}

function pickFromCell(index) {
  const S = state.sheet;
  if (!S || S.mode !== "cell") return;
  const c = S.courses[Number(index)];
  if (!c) return;
  state.sheet = { mode: "detail", course: c, cell: S.cell, fromList: true, list: S.courses };
  renderOverlays();
}

function sheetBackToList() {
  const S = state.sheet;
  if (!S || !S.list) return;
  state.sheet = { mode: "cell", cell: S.cell, courses: S.list };
  renderOverlays();
}

function closeSheet() {
  if (!state.sheet) return;
  state.sheet = null;
  renderOverlays();
}

function detailSheetHtml(S) {
  const c = S.course;
  const pal = coursePalOf(c);
  const colorDot = `<span class="sheet-color" style="background:${pal.base}" aria-hidden="true"></span>`;
  return `
    <div class="sheet-hero" style="--c-bar:${pal.bar};--c-tint:${pal.tint};--c-solid:${pal.solid}">
      <div class="sheet-hero-bar"></div>
      <div class="sheet-hero-main">
        <div class="sheet-kicker">${S.fromList ? `<button type="button" class="sheet-back" data-action="sheet-back">${icon("back", 15, 2.4)} 返回列表</button>` : "课程详情"}</div>
        <h2 class="sheet-title">${esc(c.course_name)}</h2>
        <div class="sheet-sub">${colorDot}${WEEKDAY_NAMES[colOfWeekday(c.weekday)]} · ${esc(c.periods || "—")}</div>
      </div>
      <button type="button" class="sheet-close" data-action="close-sheet" aria-label="关闭">${icon("close", 19, 2.3)}</button>
    </div>
    <div class="sheet-body">
      <div class="detail-card">
        <div class="detail-row">
          <div class="row-icon blue">${icon("teacher", 18, 1.9)}</div>
          <div class="detail-main">
            <div class="detail-label">教师</div>
            <div class="detail-value">${esc(c.teacher || "未填写")}</div>
          </div>
        </div>
        <div class="divider"></div>
        <div class="detail-row">
          <div class="row-icon orange">${icon("location", 18, 1.9)}</div>
          <div class="detail-main">
            <div class="detail-label">教室</div>
            <div class="detail-value">${esc(c.classroom || "未填写")}</div>
          </div>
        </div>
      </div>
      <div class="sheet-note">${icon("shield", 14, 1.9)}<span>课表数据仅展示查看，不提供任何修改操作</span></div>
      <button type="button" class="btn-primary sheet-ok" data-action="close-sheet">关 闭</button>
    </div>`;
}

function cellSheetHtml(S) {
  const cell = S.cell;
  const range = weekRange(state.week);
  const date = range.dates[cell.col];
  const total = S.courses.length;
  const items = S.courses
    .map((c, i) => {
      const pal = coursePalOf(c);
      const pi = parityInfo(c);
      const prog = courseProgress(c, semesterStart(), new Date(), PERIOD_TIMES);
      return `<button type="button" class="cell-item" data-action="sheet-pick" data-index="${i}" style="--c-bar:${pal.bar};--c-tint:${pal.tint}">
        <span class="cell-item-bar"></span>
        <span class="cell-item-main">
          <span class="cell-item-name">${esc(c.course_name)}</span>
          <span class="cell-item-meta">${icon("teacher", 13, 2)}${esc(c.teacher || "未填写")} · ${icon("location", 13, 2)}${esc(roomOf(c.classroom))}</span>
          <span class="cell-item-weeks">${icon("calendar", 13, 2)}${esc(c.weeks || "—")}<em>${esc(pi.short)}</em>${prog.total ? `<em>${prog.current}/${prog.total} 节</em>` : ""}</span>
        </span>
        <span class="cell-item-go">${icon("chevronRight", 18, 2.2)}</span>
      </button>`;
    })
    .join("");
  return `
    <div class="sheet-head">
      <div class="sheet-head-main">
        <div class="sheet-kicker">${WEEKDAY_NAMES[cell.col]} · 第${BIG_PERIOD_CN[cell.r - 1] || ""}大节（${BIG_PERIOD_RANGE[cell.r - 1] || ""}节）</div>
        <h2 class="sheet-title small-title">该时段共 ${total} 门课</h2>
        <div class="sheet-sub">第 ${state.week} 周 · ${fmtMonthDay(date)} · 点击查看课程详情</div>
      </div>
      <button type="button" class="sheet-close" data-action="close-sheet" aria-label="关闭">${icon("close", 19, 2.3)}</button>
    </div>
    <div class="sheet-body">
      <div class="cell-list">${items}</div>
      <div class="sheet-note">${icon("shield", 14, 1.9)}<span>同一时段有多门课（不同周次 / 单双周），按当前周次显示</span></div>
    </div>`;
}

// ------------------------------ 取色器 ------------------------------
function openPicker({ target, key = "", name = "" }) {
  let hex = DEFAULT_THEME;
  let title = "主题色";
  let defHex = DEFAULT_THEME;
  let isDefault = false;
  if (target === "theme") {
    hex = state.themeColor;
    defHex = DEFAULT_THEME;
    title = "主题色";
  } else if (target === "bg-solid") {
    const dark = state.resolvedMode === "dark";
    hex = dark ? state.prefs.bg.solidDark : state.prefs.bg.solidLight;
    defHex = dark ? "#0B0E15" : "#EEF2FA";
    title = "纯色背景";
  } else if (target === "course") {
    const hues = state.defaultHues || {};
    defHex = courseHex(key, {}, hues);
    hex = courseHex(key, state.courseColors, hues);
    title = "课程颜色";
    isDefault = !state.courseColors[key];
  }
  const hsv = hexToHsv(hex);
  state.picker = {
    target, key, name, title,
    hex: normalizeHex(hex),
    h: hsv.h, s: hsv.s, v: hsv.v,
    defHex,
    isDefault,
  };
  renderOverlays();
}

function pickerPreview() {
  const P = state.picker;
  const hex = P.hex;
  const mode = state.resolvedMode;
  if (P.target === "theme") {
    const gr = state.glassEff || resolveGlass(state.prefs.glass, state.env);
    const tok = buildTokens({
      themeColor: hex,
      mode,
      prefs: Object.assign({}, state.prefs, { glassEff: Object.assign({}, gr, { enabled: true }) }),
    });
    const style = Object.keys(tok.vars).map((k) => `${k}:${tok.vars[k]}`).join(";");
    return {
      style,
      html: `<div class="theme-prev">
        <div class="tp-bar lg"><span class="tp-dot">${icon("calendar", 12, 2.2)}</span><b>第 15 周</b><span class="tp-tag">本周</span><span class="tp-ic">${icon("refresh", 14, 2.2)}</span></div>
        <div class="tp-pills"><span class="tp-pill">第14周</span><span class="tp-pill on">第15周</span><span class="tp-pill">第16周</span></div>
        <div class="tp-row"><button type="button" class="tp-btn primary" tabindex="-1">确定</button><button type="button" class="tp-btn ghost" tabindex="-1">取消</button><span class="tp-cardbar"></span></div>
      </div>`,
    };
  }
  if (P.target === "course") {
    const pal = coursePalette(hex, mode);
    const c = findCourseByKey(P.key) || { course_name: P.name || "课程", classroom: "示例教室 A" };
    return {
      style: "",
      html: `<div class="picker-card-stage">
        <div class="tt-card cp-card" style="--c-bar:${pal.bar};--c-tint:${pal.tint};--c-solid:${pal.solid};--c-ink:${pal.ink}">
          <span class="tt-card-bar"></span>
          <span class="tt-card-body"><span class="tt-card-name">${esc(c.course_name)}</span><span class="tt-card-room">${esc(roomOf(c.classroom))}</span></span>
        </div>
        <div class="cp-note">实时预览 · 按当前卡片样式显示</div>
      </div>`,
    };
  }
  const dark = mode === "dark";
  const ink = dark ? "#F2F5FB" : "#0F1521";
  return {
    style: "",
    html: `<div class="bg-prev" style="background:${hex}">
      <div class="bg-prev-card" style="background:${dark ? "#171B25" : "#FFFFFF"};color:${ink}">示例课程 A</div>
      <div class="bg-prev-inner lg" style="color:${ink}"><b>背景预览</b><small class="mono">${hex}</small></div>
    </div>`,
  };
}

function pickerHtml() {
  const P = state.picker;
  const rgb = hexToRgb(P.hex) || { r: 0, g: 0, b: 0 };
  const recent = (state.prefs.recentColors || []).slice(0, 10);
  return `<div class="sheet-mask picker-mask" data-action="picker-mask">
    <div class="sheet picker-sheet lg" role="dialog" aria-modal="true" aria-label="取色器">
      <div class="sheet-grab"></div>
      <div class="picker-head">
        <div class="sheet-head-main">
          <div class="sheet-kicker">取色器 · 36 预设 + 调色盘</div>
          <h2 class="sheet-title small-title">${esc(P.title)}${P.target === "course" ? ` · ${esc(P.name)}` : ""}</h2>
        </div>
        <button type="button" class="sheet-close" data-action="picker-cancel" aria-label="关闭">${icon("close", 19, 2.3)}</button>
      </div>
      <div class="picker-scroll">
        <div class="picker-preview force-glass" id="pickerPreview"></div>
        <div class="picker-presets" id="pickerPresets">${THEME_PRESETS.map((h) => `<button type="button" class="preset-sw" data-action="picker-preset" data-hex="${h}" style="background:${h}" aria-label="颜色 ${h}"></button>`).join("")}</div>
        <div class="picker-panel">
          <div class="sv-area" id="pickSV"><span class="sv-knob" id="pickSVKnob"></span></div>
          <div class="hue-bar" id="pickHue"><span class="hue-knob" id="pickHueKnob"></span></div>
          <div class="picker-inputs">
            <label class="hex-field"><span>HEX</span><input id="pickHex" maxlength="7" spellcheck="false" autocomplete="off" value="${P.hex}"></label>
            <label><span>R</span><input id="pickR" type="number" min="0" max="255" inputmode="numeric" value="${rgb.r}"></label>
            <label><span>G</span><input id="pickG" type="number" min="0" max="255" inputmode="numeric" value="${rgb.g}"></label>
            <label><span>B</span><input id="pickB" type="number" min="0" max="255" inputmode="numeric" value="${rgb.b}"></label>
          </div>
          <div class="picker-meta">
            <div class="meta-line"><span class="meta-lab">当前</span><span class="meta-sw" style="background:${P.hex}"></span><span class="meta-hex mono">${P.hex}</span><span class="meta-lab">默认</span><span class="meta-sw" style="background:${P.defHex}"></span><span class="meta-hex mono">${P.defHex}</span></div>
            <div class="meta-line"><span class="meta-lab">最近</span><span class="recent-list">${
              recent.length
                ? recent.map((h) => `<button type="button" class="recent-sw" data-action="picker-recent" data-hex="${h}" style="background:${h}" aria-label="最近使用 ${h}"></button>`).join("")
                : '<span class="meta-empty">暂无</span>'
            }</span></div>
          </div>
          <div class="picker-actions">
            <button type="button" class="pill-btn ghost" data-action="picker-reset">恢复默认</button>
            <button type="button" class="pill-btn ghost" data-action="picker-cancel">取消</button>
            <button type="button" class="pill-btn primary" data-action="picker-confirm">确认</button>
          </div>
        </div>
      </div>
    </div>
  </div>`;
}

function updatePickerControls() {
  const P = state.picker;
  if (!P) return;
  const sv = document.getElementById("pickSV");
  const sk = document.getElementById("pickSVKnob");
  const hk = document.getElementById("pickHueKnob");
  if (sv) sv.style.setProperty("--pick-h", `hsl(${Math.round(P.h)},100%,50%)`);
  if (sk) {
    sk.style.left = (P.s * 100).toFixed(2) + "%";
    sk.style.top = ((1 - P.v) * 100).toFixed(2) + "%";
    sk.style.background = P.hex;
  }
  if (hk) hk.style.left = ((P.h / 360) * 100).toFixed(2) + "%";
  const hx = document.getElementById("pickHex");
  if (hx && document.activeElement !== hx) hx.value = P.hex;
  const rgb = hexToRgb(P.hex) || { r: 0, g: 0, b: 0 };
  for (const [id, ch] of [["pickR", "r"], ["pickG", "g"], ["pickB", "b"]]) {
    const inp = document.getElementById(id);
    if (inp && document.activeElement !== inp) inp.value = rgb[ch];
  }
  document.querySelectorAll(".preset-sw, .recent-sw").forEach((b) => {
    b.classList.toggle("active", normalizeHex(b.getAttribute("data-hex"), "#000000") === P.hex);
  });
  const curSw = document.querySelector(".meta-sw");
  if (curSw) curSw.style.background = P.hex;
  const curHex = document.querySelector(".meta-hex");
  if (curHex) curHex.textContent = P.hex;
  const pv = document.getElementById("pickerPreview");
  if (pv) {
    const p = pickerPreview();
    pv.setAttribute("style", p.style);
    pv.innerHTML = p.html;
  }
}

function pickerSetHsv(patch) {
  const P = state.picker;
  if (!P) return;
  if (patch.h != null) P.h = patch.h;
  if (patch.s != null) P.s = patch.s;
  if (patch.v != null) P.v = patch.v;
  P.hex = hsvToHex(P.h, P.s, P.v);
  updatePickerControls();
}

function pickerSetHex(hex, isDefault = false) {
  const P = state.picker;
  if (!P) return;
  if (!validHex(hex)) return;
  const hsv = hexToHsv(hex);
  P.h = hsv.h;
  P.s = hsv.s;
  P.v = hsv.v;
  P.hex = normalizeHex(hex);
  P.isDefault = !!isDefault;
  updatePickerControls();
}

function setPickerFromPointer(kind, e) {
  const P = state.picker;
  if (!P) return;
  if (kind === "sv") {
    const sv = document.getElementById("pickSV");
    if (!sv) return;
    const r = sv.getBoundingClientRect();
    const s = clamp((e.clientX - r.left) / Math.max(1, r.width), 0, 1);
    const v = clamp(1 - (e.clientY - r.top) / Math.max(1, r.height), 0, 1);
    P.isDefault = false;
    pickerSetHsv({ s, v });
  } else {
    const hb = document.getElementById("pickHue");
    if (!hb) return;
    const r = hb.getBoundingClientRect();
    const h = clamp((e.clientX - r.left) / Math.max(1, r.width), 0, 1) * 360;
    P.isDefault = false;
    pickerSetHsv({ h });
  }
}

function closePicker() {
  if (!state.picker) return;
  state.picker = null;
  pickerDrag = null;
  renderOverlays();
}

async function confirmPicker() {
  const P = state.picker;
  if (!P) return;
  const hex = P.hex;
  state.prefs.recentColors = [hex, ...(state.prefs.recentColors || []).filter((x) => normalizeHex(x) !== hex)].slice(0, 12);
  if (P.target === "theme") {
    state.themeColor = P.isDefault ? DEFAULT_THEME : hex;
    await saveTheme(state.themeColor);
  } else if (P.target === "course") {
    const def = courseHex(P.key, {}, state.defaultHues);
    if (P.isDefault || normalizeHex(hex) === normalizeHex(def)) delete state.courseColors[P.key];
    else state.courseColors[P.key] = hex;
    await saveCourseColors(state.courseColors);
  } else if (P.target === "bg-solid") {
    const dark = state.resolvedMode === "dark";
    const val = P.isDefault ? P.defHex : hex;
    if (dark) state.prefs.bg.solidDark = val;
    else state.prefs.bg.solidLight = val;
  }
  await savePrefs(state.prefs);
  state.picker = null;
  applyVisuals();
  startGlassMonitor();
  renderAll({ keepScroll: state.view === "settings" });
  toast(P.target === "theme" ? "主题色已更新" : P.target === "course" ? "课程颜色已更新" : "背景色已更新");
}

// ------------------------------ 浮层（弹窗 / 抽屉 / 取色器） ------------------------------
function renderOverlays() {
  const portal = document.getElementById("portal");
  if (!portal) return;
  let html = "";
  if (state.modal) {
    const m = state.modal;
    html += `
    <div class="modal-mask" data-action="modal-cancel">
      <div class="modal-card lg" role="dialog" aria-modal="true">
        <div class="modal-icon ${m.danger ? "danger" : ""}">${icon(m.icon || "info", 24, 1.9)}</div>
        <h3>${esc(m.title)}</h3>
        <p>${esc(m.text)}</p>
        <div class="modal-actions">
          <button type="button" class="btn-ghost" data-action="modal-cancel">取消</button>
          <button type="button" class="btn-primary small ${m.danger ? "danger" : ""}" data-action="modal-confirm">${esc(m.confirmText || "确定")}</button>
        </div>
      </div>
    </div>`;
  }
  if (state.sheet && state.cache) {
    const S = state.sheet;
    html += `
    <div class="sheet-mask" data-action="sheet-mask">
      <div class="sheet lg" role="dialog" aria-modal="true" aria-label="${S.mode === "detail" ? "课程详情" : "该时段课程列表"}">
        <div class="sheet-grab"></div>
        ${S.mode === "detail" ? detailSheetHtml(S) : cellSheetHtml(S)}
      </div>
    </div>`;
  }
  if (state.picker) html += pickerHtml();
  portal.innerHTML = html;
  document.documentElement.classList.toggle("overlay-open", !!(state.sheet || state.modal || state.picker));
  if (state.picker) updatePickerControls();
}

// ------------------------------ 设置页 ------------------------------
function calendarSourceInfo() {
  const s = state.settings;
  const start = semesterStart();
  if (s.start_source === "manual") {
    return { cls: "blue", text: "手动校准", desc: `手动校准：第一周第一天 ${fmtDayISO(start)}（周日起算），不会被默认值覆盖`, badge: "手动" };
  }
  if (s.start_source === "semester") {
    const demo = state.cache?.source === "demo";
    const label = demo ? "示例校历" : "课表文件";
    return { cls: "green", desc: `${label}：第一周第一天 ${fmtDayISO(start)}（周日起算）`, badge: label };
  }
  return { cls: "gray", desc: `估算日期：第一周第一天 ${fmtDayISO(start)}（可手动校准）`, badge: "估算" };
}

function settingsCtx() {
  return {
    resolvedMode: state.resolvedMode,
    glassEff: state.glassEff,
    env: state.env,
    autoDropped: state.autoDropped,
    calendarSourceInfo,
    semesterStart,
    semesterLabel,
    fmtUpdated,
    fmtDayISO,
    computeCurrentWeek,
    backupText: () => backupToText({ themeColor: state.themeColor, courseColors: state.courseColors, prefs: state.prefs }),
  };
}

function renderSettingsView() {
  const main = document.getElementById("main");
  if (!main) return;
  const ctx = settingsCtx();
  main.innerHTML = state.settingsPage === "root" ? settingsRootHtml(state, ctx) : settingsPageHtml(state.settingsPage, state, ctx);
  // 设置页使用独立滚动容器（#main）；仅记录根页滚动位置，返回根页时恢复
  main.onscroll = () => {
    if (state.view === "settings" && state.settingsPage === "root") state.settingsRootScroll = main.scrollTop;
  };
}

// ------------------------------ 页面过渡（设置与子页滑动） ------------------------------
let activeVT = null;
let vtFallbackTimer = null;

function systemReducedMotion() {
  try {
    return !!(window.matchMedia && window.matchMedia("(prefers-reduced-motion: reduce)").matches);
  } catch (e) {
    return false;
  }
}

/**
 * 用 View Transitions API 包裹一次视图切换：
 *   kind = "push"（新页面从右滑入，旧页向左退让并压暗）
 *        | "pop"（旧页向右滑出，新页从左侧回位）
 * 不支持或被系统要求减弱动效时直接执行 mutate。
 */
function runViewTransition(kind, mutate) {
  const root = document.documentElement;
  root.removeAttribute("data-vt");
  root.removeAttribute("data-vt-fallback");
  clearTimeout(vtFallbackTimer);
  if (systemReducedMotion()) {
    mutate();
    return;
  }
  if (typeof document.startViewTransition === "function") {
    if (activeVT) {
      try {
        activeVT.skipTransition();
      } catch (e) {
        /* ignore */
      }
      mutate();
      return;
    }
    root.setAttribute("data-vt", kind);
    let vt = null;
    try {
      vt = document.startViewTransition(() => {
        root.setAttribute("data-vt", kind);
        mutate();
      });
    } catch (e) {
      root.removeAttribute("data-vt");
      mutate();
      return;
    }
    activeVT = vt;
    const done = () => {
      if (activeVT === vt) activeVT = null;
      if (root.getAttribute("data-vt") === kind) root.removeAttribute("data-vt");
    };
    vt.finished.then(done, done);
    return;
  }
  // 旧内核无 View Transitions：给新页面一个轻量滑入/淡入兜底
  root.setAttribute("data-vt", kind);
  root.setAttribute("data-vt-fallback", "1");
  mutate();
  vtFallbackTimer = setTimeout(() => {
    root.removeAttribute("data-vt");
    root.removeAttribute("data-vt-fallback");
  }, 380);
}

function setSettingsPage(page, { restoreRoot = false } = {}) {
  if (state.view !== "settings" || !SETTINGS_PAGES[page] || page === state.settingsPage) return;
  const main = document.getElementById("main");
  if (state.settingsPage === "root" && page !== "root" && main) {
    state.settingsRootScroll = main.scrollTop || 0;
  }
  const kind = page === "root" ? "pop" : "push";
  runViewTransition(kind, () => {
    state.settingsPage = page;
    renderAll();
    const m = document.getElementById("main");
    if (m) {
      if (page === "root" && restoreRoot) m.scrollTop = state.settingsRootScroll || 0;
      else m.scrollTop = 0;
    }
  });
}

// ------------------------------ 视图渲染 ------------------------------
function renderAll(opts = {}) {
  const app = document.getElementById("app");
  if (!app) return;
  if (state.view === "boot") {
    app.innerHTML = `<div class="boot-screen"><div class="app-mark big">${icon("calendar", 40, 2)}</div><div class="boot-text">正在读取课表…</div></div>`;
    applyVisuals();
    return;
  }
  if (state.dragging || pull.dragging) {
    state.pendingRender = true;
    return;
  }
  if (!document.getElementById("appbar")) {
    app.innerHTML = `<header id="appbar" class="appbar lg"></header><main id="main" class="main"></main>`;
  }
  applyVisuals();
  document.documentElement.classList.toggle("view-settings", state.view === "settings");
  const keep = opts.keepScroll ? (state.view === "settings" ? (document.getElementById("main") || {}).scrollTop || 0 : window.scrollY) : null;
  renderAppbar();
  if (state.view === "home") renderHomeMain();
  else if (state.view === "settings") renderSettingsView();
  renderOverlays();
  if (keep != null) {
    if (state.view === "settings") {
      const m = document.getElementById("main");
      if (m) m.scrollTop = keep;
    } else window.scrollTo(0, keep);
  }
}

function openConfirm({ title, text, confirmText, danger, icon: ic, onConfirm }) {
  state.modal = { title, text, confirmText, danger, icon: ic, onConfirm };
  renderOverlays();
}

function closeModal() {
  state.modal = null;
  renderOverlays();
}

// ------------------------------ 校历校准 ------------------------------
function calibrateByWeekInput() {
  const input = document.getElementById("calibWeek");
  if (!input) return;
  const w = Math.trunc(Number(input.value));
  if (!Number.isFinite(w) || w < 1 || w > 30) {
    toast("请输入 1–30 之间的周数");
    input.focus();
    return;
  }
  const start = inferSemesterStart(w, new Date());
  if (!start) {
    toast("周数无效，请检查输入");
    return;
  }
  const s = state.settings;
  s.semester_start = start;
  s.start_source = "manual";
  saveSettings(s);
  state.followCurrent = true;
  state.week = weekNoOf(start, new Date(), maxWeek());
  renderAll({ keepScroll: true });
  toast(`已校准：第 ${w} 周 → 第一周第一天 ${start}`, 2600);
}

// ------------------------------ 重新加载本地课表 ------------------------------
function showRefreshResult(ok) {
  toast(ok ? "已重新读取本地课表" : state.cache ? "读取失败，仍显示上次加载的课表" : "课表读取失败");
}

async function startRefresh({ manual = false, pull: fromPull = false } = {}) {
  if (state.refreshing) {
    if (manual) toast("正在读取课表…");
    return null;
  }
  state.refreshing = true;
  syncRefreshUI();
  let ok = false;
  try {
    const data = await fetchSchedule();
    const settings = { ...state.settings, semester: data.semester };
    if (settings.start_source !== "manual") {
      const start = data.calibration?.startDate;
      settings.start_source = start ? "semester" : "default";
      settings.semester_start = start || defaultSemesterStart(data.semester);
    }
    await Promise.all([saveCache(data), saveSettings(settings)]);
    state.settings = settings;
    state.cache = data;
    rebuildCourseMeta();
    state.banner = null;
    ok = true;
  } catch (err) {
    state.banner = {
      title: "无法读取本地课表",
      desc: err?.message || "请检查 schedule.json 后重试",
    };
  } finally {
    state.refreshing = false;
    state.lastRefreshAt = Date.now();
    await saveLastRefresh(state.lastRefreshAt);
    state.week = state.followCurrent && ok ? computeCurrentWeek() : clamp(state.week, 1, maxWeek());
    if (fromPull) syncRefreshUI();
    else {
      renderAll({ keepScroll: state.view === "settings" });
      if (manual) showRefreshResult(ok);
    }
  }
  return ok;
}

function manualRefresh() {
  startRefresh({ manual: true });
}

// ------------------------------ 周切换（三屏轮播轨道 + 手势状态机） ------------------------------
const SWIPE_EASE = "cubic-bezier(.22,.86,.26,1)";
const PULL_MAX = 96;
const PULL_THRESHOLD = 58;
const PULL_HOLD = 54;
const PULL_EASE = "cubic-bezier(.22,.86,.26,1)";

const swipe = {
  source: null, // 'touch' | 'pointer'
  activeTouchId: null,
  pointerId: null,
  axis: null, // 'h' | 'v' | null
  dragging: false,
  busy: false, // 提交动画进行中，暂不接收新手势
  startX: 0,
  startY: 0,
  lastX: 0,
  lastT: 0,
  homeTx: 0, // 当前周居中时轨道的 translateX
  offset: 0, // 相对居中位置的偏移（px），负值 = 露出下一周
  startOffset: 0, // 手势开始时的偏移（动画中途接管时不为 0）
  vx: 0,
  endTimer: null,
  commitTimer: null,
  rects: null,
  touchMode: false,
  lastTouchAt: 0,
  lastSummary: null,
};

// 下拉刷新：内容整体跟手下移，指示器贴内容顶部随下拉露出
const pull = {
  tracking: false,
  dragging: false,
  startX: 0,
  startY: 0,
  startScroll: 0,
  dist: 0,
  armed: false,
  refreshing: false,
  settleTimer: null,
};

function gestureDebugEnabled() {
  if (window.__GESTURE_DEBUG__ === true) return true;
  try {
    return localStorage.getItem("local_timetable_gesture_debug") === "1";
  } catch (e) {
    return false;
  }
}

/** 手势日志：始终记录最近一次摘要到 window.__GESTURE_LAST__；仅调试开启时输出 console */
function gestureLog(label, data) {
  const rec = Object.assign({ label, t: Date.now() }, data || {});
  swipe.lastSummary = rec;
  try {
    window.__GESTURE_LAST__ = rec;
  } catch (e) {
    /* ignore */
  }
  if (!gestureDebugEnabled()) return;
  try {
    console.log("[gesture]", label, data || {});
  } catch (e) {
    /* ignore */
  }
}

try {
  window.__gestureLast = () => swipe.lastSummary;
  window.__gestureSummary = () => {
    const s = swipe.lastSummary;
    if (!s) return "暂无手势记录";
    const parts = [`${s.label}`];
    if (s.axis) parts.push(`axis=${s.axis}`);
    if (s.dx !== undefined) parts.push(`dx=${Math.round(s.dx)}`);
    if (s.dy !== undefined) parts.push(`dy=${Math.round(s.dy)}`);
    if (s.dxTotal !== undefined) parts.push(`dxTotal=${Math.round(s.dxTotal)}`);
    if (s.vx !== undefined) parts.push(`vx=${Number(s.vx).toFixed(2)}`);
    if (s.dir !== undefined) parts.push(`dir=${s.dir}`);
    if (s.switched !== undefined) parts.push(`switched=${s.switched ? 1 : 0}`);
    if (s.week !== undefined) parts.push(`week=${s.week}`);
    return parts.join(" ");
  };
} catch (e) {
  /* ignore */
}

function viewportWidth() {
  const vp = document.getElementById("scheduleViewport");
  return vp ? vp.clientWidth || 0 : 0;
}

function getTrack() {
  return document.getElementById("scheduleTrack");
}

/** 读取轨道当前真实 translateX */
function readTrackTx() {
  const track = getTrack();
  if (!track) return 0;
  let tx = 0;
  try {
    const tr = getComputedStyle(track).transform;
    if (tr && tr !== "none") {
      const m = tr.match(/^matrix(3d)?\((.+)\)$/);
      if (m) {
        const v = m[2].split(",").map(Number);
        tx = m[1] ? v[12] : v[4];
      }
    }
  } catch (e) {
    tx = swipe.homeTx + (swipe.offset || 0);
  }
  if (!Number.isFinite(tx)) tx = 0;
  return tx;
}

function clearSwipeTimers() {
  if (swipe.commitTimer) {
    clearTimeout(swipe.commitTimer);
    swipe.commitTimer = null;
  }
  if (swipe.endTimer) {
    clearTimeout(swipe.endTimer);
    swipe.endTimer = null;
  }
}

/** 按相对偏移平移轨道：offset = 0 当前周居中，<0 露出下一周，>0 露出上一周 */
function applyTrackOffset(offset, anim) {
  const track = getTrack();
  if (!track) return;
  swipe.offset = offset;
  if (swipe.endTimer) {
    clearTimeout(swipe.endTimer);
    swipe.endTimer = null;
  }
  const x = swipe.homeTx + offset;
  if (anim && anim.duration > 0) {
    track.style.transition = `transform ${anim.duration}ms ${anim.easing || SWIPE_EASE}`;
    track.style.transform = `translate3d(${x}px,0,0)`;
    swipe.endTimer = setTimeout(() => {
      swipe.endTimer = null;
      const t = getTrack();
      if (t) t.style.transition = "none";
    }, anim.duration + 60);
  } else {
    track.style.transition = "none";
    track.style.transform = `translate3d(${x}px,0,0)`;
  }
}

/** 冻结当前视觉位置（回弹/切周动画中途可无缝接管），返回相对偏移 */
function freezeTrackOffset() {
  const track = getTrack();
  clearSwipeTimers();
  if (!track) return 0;
  const tx = readTrackTx();
  track.style.transition = "none";
  track.style.transform = `translate3d(${tx}px,0,0)`;
  swipe.offset = tx - swipe.homeTx;
  return swipe.offset;
}

/** 立即切周：更新状态、渲染新课表与标题/胶囊，不等待任何动画，不发请求 */
function switchWeek(targetWeek) {
  const total = maxWeek();
  const nw = Math.max(1, Math.min(Number(targetWeek) || 1, total));
  if (nw === state.week) {
    updateWeekHeader(true);
    return false;
  }
  state.week = nw;
  state.followCurrent = nw === computeCurrentWeek();
  state.dragging = false;
  swipe.dragging = false;
  haptic(8);
  renderHomeMain();
  updateWeekHeader(true);
  window.scrollTo({ top: 0, behavior: "auto" });
  return true;
}

function setWeek(w, { follow = null, scrollTop = true } = {}) {
  const total = maxWeek();
  const nw = Math.max(1, Math.min(Number(w) || 1, total));
  const cur = computeCurrentWeek();
  state.followCurrent = follow === null ? nw === cur : !!follow;
  if (nw === state.week) {
    updateWeekHeader(true);
    return;
  }
  state.week = nw;
  state.dragging = false;
  swipe.dragging = false;
  haptic(8);
  renderHomeMain();
  updateWeekHeader(true);
  if (scrollTop) window.scrollTo({ top: 0, behavior: "auto" });
}

function resetSwipeState() {
  swipe.source = null;
  swipe.activeTouchId = null;
  swipe.pointerId = null;
  swipe.axis = null;
  swipe.dragging = false;
  swipe.vx = 0;
  state.dragging = false;
  swipe.rects = null;
}

/** 延后的重绘：拖拽 / 切周动画 / 下拉刷新进行中先攒着，结束后统一补 */
function flushPendingRender() {
  if (!state.pendingRender) return;
  if (state.dragging || swipe.busy || pull.dragging) return;
  state.pendingRender = false;
  renderAll();
}

function beginGesture(x, y, source, id) {
  if (swipe.busy) return false;
  if (!getTrack()) return false;
  const offset = freezeTrackOffset();
  swipe.source = source;
  if (source === "touch") swipe.activeTouchId = id;
  else swipe.pointerId = id;
  swipe.axis = null;
  swipe.dragging = false;
  state.dragging = false;
  swipe.startX = swipe.lastX = x;
  swipe.startY = y;
  swipe.lastT = performance.now();
  swipe.startOffset = offset;
  swipe.vx = 0;
  swipe.rects = pillDragRects();
  gestureLog("start", { source, x, y, baseTx: swipe.homeTx + offset });
  return true;
}

/** 跟手位移限幅：有相邻周时 1:1 跟手；首周末周边界、或拖过头时做阻尼，不露出空白页 */
function clampSwipeOffset(raw, cur, total, W) {
  const stretch = W * 0.16;
  if (raw > 0) {
    const limit = cur > 1 ? W : 0;
    if (raw <= limit) return raw;
    return limit + stretch * (1 - 1 / (1 + (raw - limit) / (W * 0.75)));
  }
  if (raw < 0) {
    const limit = cur < total ? -W : 0;
    if (raw >= limit) return raw;
    return limit - stretch * (1 - 1 / (1 + (limit - raw) / (W * 0.75)));
  }
  return 0;
}

function moveGesture(x, y, e) {
  if (swipe.busy) return;
  const dx = x - swipe.startX;
  const dy = y - swipe.startY;
  if (swipe.axis === null) {
    if (Math.abs(dx) < 7 && Math.abs(dy) < 7) return;
    if (Math.abs(dx) >= Math.abs(dy) * 1.2) {
      swipe.axis = "h";
      swipe.dragging = true;
      state.dragging = true;
      gestureLog("axis", { axis: "h", dx, dy });
    } else {
      swipe.axis = "v";
      gestureLog("axis", { axis: "v", dx, dy });
      return;
    }
  }
  if (swipe.axis !== "h") return;
  if (e && e.cancelable) e.preventDefault();
  const W = viewportWidth();
  if (W <= 0) return;
  const cur = state.week;
  const total = maxWeek();
  const offset = clampSwipeOffset(swipe.startOffset + dx, cur, total, W);
  applyTrackOffset(offset, null);
  if (Math.abs(dx) > 8) state.suppressClickUntil = performance.now() + 320;
  const now = performance.now();
  const dt = now - swipe.lastT;
  if (dt > 0 && dt < 160) {
    const inst = (x - swipe.lastX) / dt;
    swipe.vx = swipe.vx * 0.65 + inst * 0.35;
  }
  swipe.lastX = x;
  swipe.lastT = now;
  setPillDrag(-offset / W, swipe.rects);
  gestureLog("move", { dx, dy, tx: swipe.homeTx + offset, vx: swipe.vx });
}

function commitSwipe(dir, target, offset, W) {
  const dest = dir > 0 ? -W : W;
  const remain = Math.abs(dest - offset);
  const dur = Math.round(Math.max(180, Math.min(300, 130 + (remain / Math.max(1, W)) * 190)));
  swipe.busy = true;
  state.dragging = true;
  swipe.source = null;
  swipe.activeTouchId = null;
  swipe.pointerId = null;
  swipe.axis = null;
  swipe.rects = null;
  // 让相邻那一周从当前位置滑到屏幕中央，动画结束后再提交数据并复位轨道
  applyTrackOffset(dest, { duration: dur, easing: SWIPE_EASE });
  gestureLog("commit", { dir, target, dur });
  swipe.commitTimer = setTimeout(() => {
    swipe.commitTimer = null;
    swipe.busy = false;
    state.dragging = false;
    switchWeek(target);
    swipe.offset = 0;
    flushPendingRender();
  }, dur + 30);
}

function finishGesture(endX, canceled) {
  if (swipe.busy) return;
  if (swipe.axis !== "h" || !swipe.dragging) {
    resetSwipeState();
    flushPendingRender();
    return;
  }
  const W = viewportWidth();
  const dxTotal = (Number.isFinite(endX) ? endX : swipe.lastX) - swipe.startX;
  const offset = swipe.offset || 0;
  const vx = canceled ? 0 : swipe.vx;
  const threshold = Math.max(42, W * 0.18);
  const total = maxWeek();
  const current = state.week;
  let dir = 0;
  if (dxTotal <= -threshold || vx <= -0.35) dir = 1;
  else if (dxTotal >= threshold || vx >= 0.35) dir = -1;
  const target = current + dir;
  const canSwitch = dir !== 0 && target >= 1 && target <= total;
  swipe.dragging = false;
  state.dragging = false;

  if (canSwitch) {
    commitSwipe(dir, target, offset, W);
  } else {
    // 未达阈值或已到首/末周：按剩余距离平滑回弹到当前周
    const remain = Math.abs(offset);
    if (remain > 0.5) {
      const dur = Math.max(170, Math.min(320, 150 + (remain / Math.max(1, W)) * 220));
      applyTrackOffset(0, { duration: dur, easing: SWIPE_EASE });
    } else {
      applyTrackOffset(0, null);
    }
    placePillIndicator(true);
    if (!canceled && Math.abs(dxTotal) > 24 && dir !== 0) haptic(4);
    resetSwipeState();
    flushPendingRender();
  }
  gestureLog("end", {
    dxTotal,
    vx,
    threshold: Math.round(threshold),
    dir,
    switched: canSwitch,
    canceled: !!canceled,
    week: state.week,
  });
}

// —— Touch Events 主路径（Android WebView 真机可靠；绑定在 #scheduleViewport） ——
function onSwipeTouchStart(e) {
  if (state.view !== "home" || state.modal || state.sheet || state.picker) return;
  if (e.touches.length !== 1) return;
  if (swipe.busy) return;
  const target = e.target;
  if (target && target.closest && target.closest(".week-pills, .wk-arrow, .fab")) return;
  swipe.touchMode = true;
  swipe.lastTouchAt = performance.now();
  if (swipe.source) resetSwipeState();
  const t = e.touches[0];
  beginGesture(t.clientX, t.clientY, "touch", t.identifier);
}

function onSwipeTouchMove(e) {
  if (swipe.source !== "touch" || swipe.activeTouchId === null) return;
  let t = null;
  for (let i = 0; i < e.touches.length; i++) {
    if (e.touches[i].identifier === swipe.activeTouchId) {
      t = e.touches[i];
      break;
    }
  }
  if (!t) return;
  moveGesture(t.clientX, t.clientY, e);
  if (swipe.axis === "h") {
    try {
      e.stopPropagation();
    } catch (err) {
      /* ignore */
    }
  }
}

function onSwipeTouchEnd(e) {
  if (swipe.source !== "touch") return;
  const list = e.changedTouches || [];
  let t = null;
  for (let i = 0; i < list.length; i++) {
    if (list[i].identifier === swipe.activeTouchId) {
      t = list[i];
      break;
    }
  }
  if (!t) return;
  swipe.lastTouchAt = performance.now();
  finishGesture(t.clientX, false);
}

function onSwipeTouchCancel() {
  if (swipe.source !== "touch") return;
  swipe.lastTouchAt = performance.now();
  finishGesture(swipe.lastX, true);
}

function bindSwipeTouch() {
  const vp = document.getElementById("scheduleViewport");
  if (!vp || vp.dataset.swipeBound === "1") return;
  vp.dataset.swipeBound = "1";
  vp.addEventListener("touchstart", onSwipeTouchStart, { passive: true });
  vp.addEventListener("touchmove", onSwipeTouchMove, { passive: false });
  vp.addEventListener("touchend", onSwipeTouchEnd, { passive: true });
  vp.addEventListener("touchcancel", onSwipeTouchCancel, { passive: true });
}

// —— Pointer/Mouse 桌面回退（与 Touch 互斥，绝不与 touch 双触发；不依赖 setPointerCapture） ——
function pointerFallbackAllowed(e) {
  if (e.pointerType === "touch") return false;
  if (swipe.touchMode && performance.now() - swipe.lastTouchAt < 900) return false;
  return true;
}

function onSwipePointerDown(e) {
  if (!pointerFallbackAllowed(e)) return;
  if (state.view !== "home" || state.modal || state.sheet || state.picker) return;
  if (e.pointerType === "mouse" && e.button !== 0) return;
  if (swipe.source !== null || swipe.busy) return;
  const target = e.target;
  if (!target || !target.closest || !target.closest("#scheduleTrack")) return;
  if (target.closest(".week-pills, .wk-arrow, .fab")) return;
  beginGesture(e.clientX, e.clientY, "pointer", e.pointerId);
}

function onSwipePointerMove(e) {
  if (swipe.source !== "pointer" || e.pointerId !== swipe.pointerId) return;
  moveGesture(e.clientX, e.clientY, e);
}

function onSwipePointerUp(e) {
  if (swipe.source !== "pointer" || e.pointerId !== swipe.pointerId) return;
  swipe.touchMode = false;
  finishGesture(Number.isFinite(e.clientX) ? e.clientX : swipe.lastX, false);
}

function onSwipePointerCancel(e) {
  if (swipe.source !== "pointer" || e.pointerId !== swipe.pointerId) return;
  finishGesture(swipe.lastX, true);
}

// ------------------------------ 下拉刷新手势 ------------------------------
function dampPull(rawDy) {
  return PULL_MAX * (1 - 1 / (1 + Math.max(0, rawDy) / 120));
}

function applyPullOffset(dist, animate, duration = 300) {
  const wrap = document.getElementById("homePull");
  if (!wrap) return;
  if (pull.settleTimer) {
    clearTimeout(pull.settleTimer);
    pull.settleTimer = null;
  }
  pull.dist = dist;
  const y = `translate3d(0, ${dist}px, 0)`;
  if (animate) {
    wrap.style.transition = `transform ${duration}ms ${PULL_EASE}`;
    wrap.style.transform = y;
    pull.settleTimer = setTimeout(() => {
      pull.settleTimer = null;
      const w = document.getElementById("homePull");
      if (w) w.style.transition = "";
    }, duration + 40);
  } else {
    wrap.style.transition = "none";
    wrap.style.transform = y;
  }
}

/** 把内容从当前位置平滑过渡到 target，结束后 resolve */
function animatePullTo(target, duration = 300) {
  return new Promise((resolve) => {
    const wrap = document.getElementById("homePull");
    if (!wrap) {
      pull.dist = target;
      resolve();
      return;
    }
    if (pull.settleTimer) {
      clearTimeout(pull.settleTimer);
      pull.settleTimer = null;
    }
    // 先确保当前位移已写到样式上，再开启过渡，避免起点跳变
    void wrap.offsetHeight;
    wrap.style.transition = `transform ${duration}ms ${PULL_EASE}`;
    wrap.style.transform = `translate3d(0, ${target}px, 0)`;
    pull.dist = target;
    pull.settleTimer = setTimeout(() => {
      pull.settleTimer = null;
      const w = document.getElementById("homePull");
      if (w) w.style.transition = "";
      resolve();
    }, duration + 40);
  });
}

function updatePullIndicator(dist, mode) {
  const ptr = document.getElementById("ptr");
  if (!ptr) return;
  const txt = document.getElementById("ptrText");
  const ic = ptr.querySelector(".ptr-ic");
  if (mode === "loading") {
    ptr.classList.add("show", "loading");
    ptr.classList.remove("is-ready");
    ptr.style.transition = "opacity .16s ease";
    ptr.style.opacity = "1";
    if (ic) {
      ic.style.transition = "none";
      ic.style.transform = "none";
    }
    if (txt) txt.textContent = "正在刷新…";
    return;
  }
  if (mode === "hidden") {
    ptr.classList.remove("show", "is-ready", "loading");
    ptr.style.transition = "opacity .2s ease";
    ptr.style.opacity = "0";
    if (ic) {
      ic.style.transition = "transform .24s ease";
      ic.style.transform = "rotate(0deg)";
    }
    if (txt) txt.textContent = "下拉刷新";
    return;
  }
  // 跟手阶段：随下拉距离淡入并旋转图标，过阈值后高亮提示松手
  const p = Math.max(0, Math.min(1, dist / PULL_THRESHOLD));
  const ready = dist >= PULL_THRESHOLD;
  ptr.classList.toggle("show", dist > 2);
  ptr.classList.toggle("is-ready", ready);
  ptr.classList.remove("loading");
  ptr.style.transition = "none";
  ptr.style.opacity = String(Math.max(0, Math.min(1, (dist - 12) / 26)));
  if (ic) ic.style.transform = `rotate(${Math.round(p * 180)}deg)`;
  if (txt) txt.textContent = ready ? "松开立即刷新" : "下拉刷新";
}

function isPullBlockedTarget(target) {
  if (!target || !target.closest) return false;
  return !!target.closest(".week-pills, .wk-arrow, .fab, .ptr");
}

function onPullTouchStart(e) {
  if (state.view !== "home" || !state.cache || state.modal || state.sheet || state.picker) return;
  if (e.touches.length !== 1) return;
  if (pull.refreshing || state.refreshing || swipe.busy) return;
  if (isPullBlockedTarget(e.target)) return;
  const t = e.touches[0];
  pull.tracking = true;
  pull.dragging = false;
  pull.armed = false;
  pull.dist = 0;
  pull.startX = t.clientX;
  pull.startY = t.clientY;
  pull.startScroll = window.scrollY || document.documentElement.scrollTop || 0;
}

function onPullTouchMove(e) {
  if (!pull.tracking) return;
  if (e.touches.length !== 1) {
    pull.tracking = false;
    return;
  }
  if (swipe.source === "touch" && swipe.axis === "h") {
    pull.tracking = false;
    return;
  }
  const t = e.touches[0];
  const dx = t.clientX - pull.startX;
  const dy = t.clientY - pull.startY;
  if (!pull.dragging) {
    if (Math.abs(dx) < 8 && Math.abs(dy) < 8) return;
    if (Math.abs(dx) > Math.abs(dy) * 1.15) {
      pull.tracking = false;
      return;
    }
    if (dy <= 0 || (window.scrollY || 0) > 0 || pull.startScroll > 0) {
      pull.tracking = false;
      return;
    }
    pull.dragging = true;
    pull.armed = false;
  }
  const atTop = (window.scrollY || 0) <= 0 && pull.startScroll <= 0;
  const dist = atTop && dy > 0 ? dampPull(dy) : 0;
  pull.dist = dist;
  applyPullOffset(dist, false);
  updatePullIndicator(dist, "drag");
  if (dist > 6) {
    state.suppressClickUntil = performance.now() + 280;
    if (e.cancelable) e.preventDefault();
  }
  if (!pull.armed && dist >= PULL_THRESHOLD) {
    pull.armed = true;
    haptic(5);
  } else if (pull.armed && dist < PULL_THRESHOLD - 10) {
    pull.armed = false;
  }
}

function onPullTouchEnd() {
  if (!pull.tracking) return;
  pull.tracking = false;
  if (!pull.dragging) return;
  pull.dragging = false;
  const dist = pull.dist;
  if (dist >= PULL_THRESHOLD && !state.refreshing && state.view === "home") {
    triggerPullRefresh();
    return;
  }
  updatePullIndicator(dist, "hidden");
  if (dist > 0.5) {
    applyPullOffset(0, true, 280);
    setTimeout(() => {
      if (!pull.refreshing) flushPendingRender();
    }, 320);
  } else {
    applyPullOffset(0, false);
    flushPendingRender();
  }
}

function onPullTouchCancel() {
  if (!pull.tracking) return;
  pull.tracking = false;
  if (!pull.dragging) return;
  pull.dragging = false;
  const dist = pull.dist;
  updatePullIndicator(dist, "hidden");
  if (dist > 0.5) {
    applyPullOffset(0, true, 260);
    setTimeout(() => {
      if (!pull.refreshing) flushPendingRender();
    }, 300);
  } else {
    applyPullOffset(0, false);
    flushPendingRender();
  }
}

let pullRefreshBusy = false;
async function triggerPullRefresh() {
  if (pull.refreshing || pullRefreshBusy || state.refreshing) return;
  pullRefreshBusy = true;
  pull.refreshing = true;
  pull.armed = false;
  // 先停到“刷新停留位”，指示器切为旋转加载态
  updatePullIndicator(0, "loading");
  await animatePullTo(PULL_HOLD, 200);
  const startedAt = performance.now();
  let res = null;
  try {
    res = await startRefresh({ manual: true, pull: true });
    // 给加载态一个最短可见时长，避免瞬间闪回
    const rest = 420 - (performance.now() - startedAt);
    if (rest > 0) await new Promise((r) => setTimeout(r, rest));
  } finally {
    pull.refreshing = false;
    pullRefreshBusy = false;
    updatePullIndicator(0, "hidden");
    await animatePullTo(0, 300);
    state.pendingRender = false;
    renderAll();
  }
  // 内容收回后再提示结果。
  if (res !== null) showRefreshResult(res);
}

// ------------------------------ 导航 ------------------------------
function updateHash(view, extraWeek) {
  try {
    let h = "#/" + view;
    if (extraWeek) h += "?week=" + extraWeek;
    if (location.hash !== h) history.replaceState(null, "", h);
  } catch (e) {
    /* ignore */
  }
}

function navigate(view, opts = {}) {
  if (view === "settings") {
    const fromHome = state.view === "home";
    const applySettings = () => {
      state.view = "settings";
      state.settingsPage = "root";
      state.settingsRootScroll = 0;
      updateHash("settings");
      renderAll();
      const m = document.getElementById("main");
      if (m) m.scrollTop = 0;
      window.scrollTo(0, 0);
    };
    if (fromHome) runViewTransition("push", applySettings);
    else applySettings();
    return;
  }
  const fromSettings = state.view === "settings";
  const applyHome = () => {
    state.view = "home";
    state.settingsPage = "root";
    updateHash("home");
    if (!state.cache || !state.week || state.week < 1) state.week = computeCurrentWeek();
    if (state.week > maxWeek()) state.week = maxWeek();
    renderAll();
    window.scrollTo(0, 0);
  };
  if (!fromSettings) {
    applyHome();
    return;
  }
  // 退出设置：设置页向右滑出，首页从左侧回位
  runViewTransition("pop", applyHome);
}

function parseHash() {
  const h = (location.hash || "").replace(/^#\/?/, "");
  const [path, query] = h.split("?");
  const params = new URLSearchParams(query || "");
  const view = ["home", "settings"].includes(path) ? path : null;
  let week = Number(params.get("week"));
  if (!Number.isFinite(week) || week < 1) week = null;
  return { view, week };
}

// ------------------------------ 偏好变更 ------------------------------
function savePrefsDebounced() {
  clearTimeout(savePrefsTimer);
  savePrefsTimer = setTimeout(() => {
    savePrefs(state.prefs);
  }, 260);
}

function applyPrefValue(path, raw) {
  const parts = String(path || "").split(".");
  if (!parts.length || parts.length > 2 || !parts[0]) return;
  const sec = parts.length === 2 ? parts[0] : null;
  const key = parts.length === 2 ? parts[1] : parts[0];
  const box = sec ? state.prefs[sec] : state.prefs;
  if (!box) return;
  const cur = box[key];
  let v = raw;
  if (sec === "glass" && (key === "flow" || key === "refract")) v = raw === true || raw === "true";
  else if (typeof cur === "number") v = Number(raw);
  else if (typeof cur === "boolean") v = raw === true || raw === "true";
  box[key] = v;
  if (sec === "card" && key === "radius") state.prefs.card.radiusTouched = true;
  afterPrefChange(path, { reRender: true, prev: cur });
}

function afterPrefChange(path, { reRender = false } = {}) {
  if (path === "glass.tier") {
    state.autoGlassTier = null;
    state.autoDropped = false;
  }
  let msg = "";
  if (path === "glass.enabled" && state.prefs.glass.enabled) msg = `液态玻璃已开启（${GLASS_TIERS[resolveGlass(state.prefs.glass, state.env).tier].label}档）`;
  else if (path === "glass.enabled") msg = "液态玻璃已关闭";
  clearTimeout(savePrefsTimer);
  savePrefs(state.prefs);
  applyVisuals();
  startGlassMonitor();
  if (path === "glass.tier" && state.prefs.glass.enabled) {
    msg = `液态玻璃：${GLASS_TIERS[state.glassEff.tier].label}档${state.prefs.glass.tier === "auto" ? "（自动）" : ""}`;
  }
  if (reRender) {
    if (state.view === "settings") renderAll({ keepScroll: true });
    else renderAll();
  }
  if (msg) toast(msg);
}

async function resetGlassTierDefaults() {
  const gr = state.glassEff || resolveGlass(state.prefs.glass, state.env);
  const def = GLASS_TIERS[gr.tier];
  const g = state.prefs.glass;
  state.autoGlassTier = null;
  state.autoDropped = false;
  g.blur = def.blurDef;
  g.sat = def.satDef;
  g.opacity = 1;
  g.flow = null;
  g.refract = null;
  await savePrefs(state.prefs);
  applyVisuals();
  startGlassMonitor();
  renderAll({ keepScroll: true });
  toast(`已重置为「${def.label}」档默认参数`);
}

async function handleWallpaperFile(file) {
  if (!file || !/^image\//.test(file.type || "")) {
    toast("壁纸选择失败：请选择 JPG / PNG / WebP 等图片文件", 2600);
    return;
  }
  if (file.size > 25 * 1024 * 1024) {
    toast("壁纸选择失败：图片超过 25MB，请换一张较小的图片", 2800);
    return;
  }
  const reader = new FileReader();
  reader.onload = () => {
    const img = new Image();
    img.onload = () => {
      try {
        const maxW = 1080;
        const scale = Math.min(1, maxW / (img.width || maxW));
        const cw = Math.max(1, Math.round((img.width || maxW) * scale));
        const ch = Math.max(1, Math.round((img.height || maxW) * scale));
        const cv = document.createElement("canvas");
        cv.width = cw;
        cv.height = ch;
        const ctx2d = cv.getContext("2d");
        if (!ctx2d) throw new Error("canvas unavailable");
        ctx2d.drawImage(img, 0, 0, cw, ch);
        let out = cv.toDataURL("image/jpeg", 0.82);
        if (out.length > 1600000) out = cv.toDataURL("image/jpeg", 0.6);
        if (out.length > 3000000) {
          toast("图片过大，请选择更小的图片");
          return;
        }
        state.prefs.bg.image = out;
        state.prefs.bg.type = "image";
        savePrefs(state.prefs).then(() => {
          applyVisuals();
          renderAll({ keepScroll: true });
          toast("壁纸已设置");
        });
      } catch (e) {
        toast("壁纸处理失败：图片过大或无法解码，请更换图片后重试", 3000);
      }
    };
    img.onerror = () => toast("壁纸读取失败：图片格式不支持或文件已损坏，请更换图片", 3000);
    img.src = reader.result;
  };
  reader.onerror = () => toast("壁纸读取失败：无法读取所选文件，请重试或更换图片", 3000);
  try {
    reader.readAsDataURL(file);
  } catch (e) {
    toast("壁纸读取失败：无法读取所选文件，请重试或更换图片", 3000);
  }
}

function handleBackupFile(file) {
  if (!file) return;
  const reader = new FileReader();
  reader.onload = () => {
    const el = document.getElementById("backupIn");
    if (el) el.value = String(reader.result || "");
    toast("已读取文件，点击“导入并应用”");
  };
  reader.readAsText(file);
}

async function copyBackup(successMsg) {
  const el = document.getElementById("backupOut");
  const text = el ? el.value : settingsCtx().backupText();
  const doneMsg = successMsg || "备份 JSON 已复制";
  try {
    if (navigator.clipboard && navigator.clipboard.writeText) {
      await navigator.clipboard.writeText(text);
      toast(doneMsg, 2600);
      return true;
    }
  } catch (e) {
    /* fallthrough */
  }
  try {
    if (el) {
      el.removeAttribute("readonly");
      el.focus();
      el.select();
      const ok = document.execCommand("copy");
      el.setAttribute("readonly", "readonly");
      toast(ok ? doneMsg : "复制不可用，请长按文本框手动复制", 2800);
      return ok;
    }
  } catch (e) {
    /* ignore */
  }
  toast("复制不可用，请长按文本框手动复制", 2800);
  return false;
}

async function downloadBackup() {
  if (isNative()) {
    await copyBackup("当前环境不支持直接保存文件，已将备份 JSON 复制到剪贴板");
    return;
  }
  try {
    const text = settingsCtx().backupText();
    const blob = new Blob([text], { type: "application/json" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = `local-timetable-backup-${todayKey()}.json`;
    document.body.appendChild(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
    toast("已生成备份文件；若未开始下载，请使用“复制 JSON”");
  } catch (e) {
    await copyBackup("导出不可用，已降级为复制到剪贴板");
  }
}

function importBackup() {
  const el = document.getElementById("backupIn");
  const text = el ? el.value : "";
  if (!String(text || "").trim()) {
    toast("请先粘贴备份 JSON 或选择文件");
    return;
  }
  let bundle;
  try {
    bundle = parseBackup(text);
  } catch (e) {
    toast(e && e.message ? e.message : "备份格式无效", 2600);
    return;
  }
  openConfirm({
    title: "导入备份",
    text: "将用备份覆盖当前主题色、课程颜色与全部个性化参数（不影响课表缓存）。确定继续？",
    confirmText: "导入",
    icon: "export",
    onConfirm: async () => {
      state.themeColor = bundle.themeColor;
      state.courseColors = bundle.courseColors;
      state.prefs = bundle.prefs;
      state.autoGlassTier = null;
      state.autoDropped = false;
      await Promise.all([saveTheme(state.themeColor), saveCourseColors(state.courseColors), savePrefs(state.prefs)]);
      applyVisuals();
      startGlassMonitor();
      renderAll({ keepScroll: state.view === "settings" });
      toast("已导入并应用");
    },
  });
}

function resetPersonalization() {
  openConfirm({
    title: "恢复默认个性设置",
    text: "将清空主题色、课程自定义颜色与全部个性化参数，恢复为默认外观。不影响课表缓存。",
    confirmText: "恢复默认",
    danger: true,
    icon: "trash",
    onConfirm: async () => {
      await clearPersonalization();
      state.prefs = defaultPrefs();
      state.themeColor = DEFAULT_THEME;
      state.courseColors = {};
      state.autoGlassTier = null;
      state.autoDropped = false;
      applyVisuals();
      startGlassMonitor();
      if (state.view === "settings") state.settingsPage = "root";
      renderAll();
      toast("已恢复默认个性设置");
    },
  });
}

// ------------------------------ 事件 ------------------------------
let gestureDebugTaps = { count: 0, at: 0 };
/** 隐藏入口：设置-关于页连续点击左上角图标 5 次，切换真机手势调试日志 */
function maybeToggleGestureDebug() {
  const now = performance.now();
  if (now - gestureDebugTaps.at > 2500) gestureDebugTaps = { count: 0, at: now };
  gestureDebugTaps.count += 1;
  gestureDebugTaps.at = now;
  if (gestureDebugTaps.count < 5) return;
  gestureDebugTaps = { count: 0, at: 0 };
  let next = true;
  try {
    next = localStorage.getItem("local_timetable_gesture_debug") !== "1";
    if (next) localStorage.setItem("local_timetable_gesture_debug", "1");
    else localStorage.removeItem("local_timetable_gesture_debug");
  } catch (err) {
    /* ignore */
  }
  window.__GESTURE_DEBUG__ = next;
  toast(next ? "手势调试已开启（关于页可看最近手势）" : "手势调试已关闭");
  if (state.view === "settings") renderAll({ keepScroll: true });
}

function handleClick(e) {
  if (performance.now() < state.suppressClickUntil) {
    e.preventDefault();
    e.stopPropagation();
    return;
  }
  const logo = e.target.closest ? e.target.closest(".about-logo") : null;
  if (logo) maybeToggleGestureDebug();
  const el = e.target.closest("[data-action]");
  if (!el) return;
  const action = el.getAttribute("data-action");
  switch (action) {
    case "refresh":
      e.preventDefault();
      manualRefresh();
      break;
    case "open-settings":
      navigate("settings");
      break;
    case "open-home":
      navigate("home");
      break;
    case "open-settings-page": {
      const page = el.getAttribute("data-page");
      if (page && SETTINGS_PAGES[page]) {
        setSettingsPage(page);
      }
      break;
    }
    case "back":
      if (state.view === "settings") {
        if (state.settingsPage !== "root") {
          setSettingsPage("root", { restoreRoot: true });
        } else navigate("home");
      }
      break;
    case "prev-week":
      if (state.week > 1) setWeek(state.week - 1);
      break;
    case "next-week":
      if (state.week < maxWeek()) setWeek(state.week + 1);
      break;
    case "set-week": {
      const w = Number(el.getAttribute("data-week"));
      setWeek(w);
      break;
    }
    case "go-current-week":
      setWeek(computeCurrentWeek(), { follow: true });
      break;
    case "open-cell":
      openCell(Number(el.getAttribute("data-col")), Number(el.getAttribute("data-row")));
      break;
    case "sheet-pick":
      pickFromCell(el.getAttribute("data-index"));
      break;
    case "sheet-back":
      sheetBackToList();
      break;
    case "sheet-mask":
      if (e.target === el) closeSheet();
      break;
    case "close-sheet":
      closeSheet();
      break;
    case "calibrate-week":
      calibrateByWeekInput();
      break;
    case "set-pref": {
      e.preventDefault();
      applyPrefValue(el.getAttribute("data-pref"), el.getAttribute("data-value"));
      break;
    }
    case "pick-theme":
      openPicker({ target: "theme" });
      break;
    case "pick-bg-solid":
      openPicker({ target: "bg-solid" });
      break;
    case "pick-course": {
      const key = el.getAttribute("data-key") || "";
      const c = findCourseByKey(key);
      openPicker({ target: "course", key, name: c ? c.course_name : "" });
      break;
    }
    case "picker-preset":
    case "picker-recent": {
      const hex = el.getAttribute("data-hex");
      if (hex) pickerSetHex(hex, false);
      break;
    }
    case "picker-reset": {
      const P = state.picker;
      if (P) pickerSetHex(P.defHex, true);
      break;
    }
    case "picker-confirm":
      confirmPicker();
      break;
    case "picker-cancel":
      closePicker();
      break;
    case "picker-mask":
      if (e.target === el) closePicker();
      break;
    case "reset-glass-tier":
      resetGlassTierDefaults();
      break;
    case "pick-wallpaper": {
      const f = document.getElementById("wallpaperFile");
      if (f) f.click();
      break;
    }
    case "clear-wallpaper": {
      state.prefs.bg.image = "";
      if (state.prefs.bg.type === "image") state.prefs.bg.type = "gradient";
      savePrefs(state.prefs).then(() => {
        applyVisuals();
        renderAll({ keepScroll: true });
        toast("已移除壁纸");
      });
      break;
    }
    case "reset-all-course-colors":
      openConfirm({
        title: "恢复全部默认课程色",
        text: "将清除所有课程的自定义颜色，恢复为按课程键自动分配的默认色。主题色不受影响。",
        confirmText: "恢复默认",
        icon: "palette",
        onConfirm: async () => {
          state.courseColors = {};
          await saveCourseColors(state.courseColors);
          renderAll({ keepScroll: true });
          toast("已恢复默认课程色");
        },
      });
      break;
    case "copy-backup":
      copyBackup();
      break;
    case "download-backup":
      downloadBackup();
      break;
    case "pick-backup-file": {
      const f = document.getElementById("backupFile");
      if (f) f.click();
      break;
    }
    case "import-backup":
      importBackup();
      break;
    case "reset-personalization":
      resetPersonalization();
      break;
    case "clear-cache":
      openConfirm({
        title: "清除缓存",
        text: "将清除本地保存的课表缓存，不影响个性化设置。确定继续？",
        confirmText: "清除",
        icon: "trash",
        onConfirm: async () => {
          await clearCache();
          state.cache = null;
          rebuildCourseMeta();
          state.banner = null;
          state.sheet = null;
          toast("缓存已清除");
          renderAll();
          startRefresh();
        },
      });
      break;
    case "modal-cancel":
      if (e.target === el || e.target.closest(".btn-ghost")) closeModal();
      break;
    case "modal-confirm": {
      const fn = state.modal && state.modal.onConfirm;
      closeModal();
      if (fn) fn();
      break;
    }
    default:
      break;
  }
}

function handleInput(e) {
  const t = e.target;
  if (!t) return;

  // 滑块：实时生效，松手后持久化（change 事件）
  if (t.matches && t.matches('input[type="range"][data-pref]')) {
    const path = t.getAttribute("data-pref");
    const fmt = t.getAttribute("data-fmt") || "num";
    const parts = path.split(".");
    if (parts.length === 2 && state.prefs[parts[0]]) {
      state.prefs[parts[0]][parts[1]] = Number(t.value);
      if (path === "card.radius") state.prefs.card.radiusTouched = true;
      const out = document.querySelector(`[data-out="${path}"]`);
      if (out) out.textContent = fmtRange(Number(t.value), fmt);
      if (path === "fields.nameLines" || path === "fields.roomLines") {
        document.documentElement.style.setProperty(path === "fields.nameLines" ? "--name-lines" : "--room-lines", String(Number(t.value)));
      }
      applyVisuals();
      savePrefsDebounced();
    }
    return;
  }

  if (!t.id) return;
  if (t.id === "calibWeek") {
    const preview = document.getElementById("calibPreview");
    if (preview) {
      const w = Math.trunc(Number(t.value));
      const start = Number.isFinite(w) && w >= 1 && w <= 30 ? inferSemesterStart(w, new Date()) : null;
      const now = new Date();
      preview.textContent = start
        ? `第 ${w} 周 → 反推第一周第一天：${start}（周日）· 今天 ${fmtMonthDay(now)} ${WEEKDAY_NAMES[now.getDay()]}`
        : "输入 1–30 的周数后显示反推结果";
    }
  } else if (t.id === "pickHex") {
    const v = t.value.trim();
    const hex = v.startsWith("#") ? v : "#" + v;
    if (/^#[0-9a-fA-F]{6}$/.test(hex)) pickerSetHex(hex, false);
  } else if (t.id === "pickR" || t.id === "pickG" || t.id === "pickB") {
    const r = clamp(Number((document.getElementById("pickR") || {}).value), 0, 255);
    const g = clamp(Number((document.getElementById("pickG") || {}).value), 0, 255);
    const b = clamp(Number((document.getElementById("pickB") || {}).value), 0, 255);
    const hsv = rgbToHsv({ r, g, b });
    const P = state.picker;
    if (P) {
      P.h = hsv.h;
      P.s = isNaN(Number(document.getElementById("pickR").value)) && r === 0 ? 0 : hsv.s;
      P.v = hsv.v;
      P.hex = rgbToHex({ r, g, b });
      P.isDefault = false;
      updatePickerControls();
    }
  }
}

async function handleChange(e) {
  const t = e.target;
  if (!t) return;
  if (t.matches && t.matches('input[type="range"][data-pref]')) {
    clearTimeout(savePrefsTimer);
    await savePrefs(state.prefs);
    const path = t.getAttribute("data-pref");
    if (state.view === "settings" && (path === "fields.nameLines" || path === "fields.roomLines" || path === "glass.opacity")) {
      /* 数值已实时生效，无需重绘 */
    }
    return;
  }
  if (t.matches && t.matches('input[type="checkbox"][data-pref]')) {
    applyPrefValue(t.getAttribute("data-pref"), t.checked);
    return;
  }
  if (!t.id) return;
  if (t.id === "pickHex") {
    const P = state.picker;
    if (P) pickerSetHex(P.hex, P.isDefault);
    return;
  }
  if (t.id === "pickR" || t.id === "pickG" || t.id === "pickB") {
    updatePickerControls();
    return;
  }
  if (t.id === "setSemesterStart") {
    const v = t.value;
    const d = parseYMD(v);
    if (!d || fmtYMD(d) !== v || d.getDay() !== 0) {
      t.value = semesterStart();
      toast("请选择第一周的周日");
      return;
    }
    state.settings.semester_start = v;
    state.settings.start_source = "manual";
    await saveSettings(state.settings);
    if (state.followCurrent) state.week = computeCurrentWeek();
    toast("第一周第一天已保存", 2400);
    if (state.view === "settings") renderAll({ keepScroll: true });
  } else if (t.id === "remindDndStart" || t.id === "remindDndEnd") {
    const v = /^([01]\d|2[0-3]):[0-5]\d$/.test(t.value) ? t.value : null;
    if (!v) return;
    if (t.id === "remindDndStart") state.prefs.remind.dndStart = v;
    else state.prefs.remind.dndEnd = v;
    await savePrefs(state.prefs);
    toast("免打扰时段已保存");
  } else if (t.id === "wallpaperFile") {
    const file = t.files && t.files[0];
    t.value = "";
    if (file) handleWallpaperFile(file);
  } else if (t.id === "backupFile") {
    const file = t.files && t.files[0];
    t.value = "";
    if (file) handleBackupFile(file);
  }
}

// —— 取色器指针拖动 ——
function bindPickerPointer() {
  document.addEventListener("pointerdown", (e) => {
    if (!state.picker) return;
    const sv = e.target.closest ? e.target.closest("#pickSV") : null;
    const hb = e.target.closest ? e.target.closest("#pickHue") : null;
    if (sv) {
      pickerDrag = { kind: "sv" };
      setPickerFromPointer("sv", e);
      e.preventDefault();
    } else if (hb) {
      pickerDrag = { kind: "hue" };
      setPickerFromPointer("hue", e);
      e.preventDefault();
    }
  });
  window.addEventListener("pointermove", (e) => {
    if (pickerDrag && state.picker) setPickerFromPointer(pickerDrag.kind, e);
  });
  window.addEventListener("pointerup", () => {
    pickerDrag = null;
  });
  window.addEventListener("pointercancel", () => {
    pickerDrag = null;
  });
}

function bindEvents() {
  document.addEventListener("click", handleClick);
  document.addEventListener("input", handleInput);
  document.addEventListener("change", handleChange);
  document.addEventListener("keydown", (e) => {
    if (e.key === "Escape") {
      if (state.picker) closePicker();
      else if (state.sheet) closeSheet();
      else if (state.modal) closeModal();
    }
    if (e.key === "Enter" && e.target) {
      if (e.target.id === "calibWeek") {
        e.preventDefault();
        calibrateByWeekInput();
      } else if (e.target.id === "pickHex") {
        e.preventDefault();
        e.target.blur();
      }
    }
  });

  // 课表横向切周：Touch Events 绑定在 #scheduleViewport（见 bindSwipeTouch）；此处仅保留桌面 Pointer/Mouse 回退
  document.addEventListener("pointerdown", onSwipePointerDown, { passive: true });
  window.addEventListener("pointermove", onSwipePointerMove, { passive: false });
  window.addEventListener("pointerup", onSwipePointerUp);
  window.addEventListener("pointercancel", onSwipePointerCancel);

  // 下拉刷新（仅纵向；横向滑动由 #scheduleViewport 的 Touch 状态机接管）
  document.addEventListener("touchstart", onPullTouchStart, { passive: true });
  document.addEventListener("touchmove", onPullTouchMove, { passive: false });
  document.addEventListener("touchend", onPullTouchEnd, { passive: true });
  document.addEventListener("touchcancel", onPullTouchCancel, { passive: true });
}

// 跨零点 / 节次变化 / 提醒计时
function tickClock() {
  const today = todayKey();
  if (today !== state.dayKey) {
    const prevCur = computeCurrentWeek();
    state.dayKey = today;
    const newCur = computeCurrentWeek();
    if (state.followCurrent && newCur !== prevCur) {
      state.week = newCur;
          if (state.view === "home") {
        renderHomeMain();
        updateWeekHeader(true);
      } else renderAll({ keepScroll: state.view === "settings" });
    } else if (state.view === "home" || state.view === "settings") {
      renderAll({ keepScroll: state.view === "settings" });
    }
    state.lastPeriod = currentPeriod();
    refreshReminder({ notify: true });
    return;
  }
  const p = currentPeriod();
  const changedPeriod = p !== state.lastPeriod;
  if (changedPeriod) state.lastPeriod = p;
  const remChanged = refreshReminder({ notify: true });
  if (state.view === "home" && !state.dragging) {
    if (changedPeriod || remChanged) renderHomeMain();
    else updateReminderBanner();
  }
}
setInterval(tickClock, 20000);

// ------------------------------ 初始化 ------------------------------
async function boot() {
  syncNativeInsets();
  state.view = "boot";
  renderAll();
  const [settings, cache, lastRefresh, bundle] = await Promise.all([
    loadSettings(),
    loadCache(),
    loadLastRefresh(),
    loadPrefsBundle(),
  ]);
  state.settings = settings;
  state.cache = cache;
  state.lastRefreshAt = lastRefresh || 0;
  state.prefs = bundle.prefs;
  state.themeColor = bundle.themeColor;
  state.courseColors = bundle.courseColors;
  rebuildCourseMeta();
  applyVisuals();
  startGlassMonitor();
  bindMediaListeners();
  state.dayKey = todayKey();
  state.lastPeriod = currentPeriod();

  const hash = parseHash();
  state.view = hash.view === "settings" ? "settings" : "home";
  state.settingsPage = "root";
  state.followCurrent = !hash.week;
  state.week = Math.min(hash.week || computeCurrentWeek(), maxWeek());
  renderAll();
  // 先显示本机缓存，再读取当前版本的课表文件。
  startRefresh();
}


function bindMediaListeners() {
  try {
    const mqDark = window.matchMedia("(prefers-color-scheme: dark)");
    const mqReduce = window.matchMedia("(prefers-reduced-motion: reduce)");
    const on = () => {
      applyVisuals();
      startGlassMonitor();
      if (state.view === "settings") renderAll({ keepScroll: true });
    };
    if (mqDark.addEventListener) mqDark.addEventListener("change", on);
    else if (mqDark.addListener) mqDark.addListener(on);
    if (mqReduce.addEventListener) mqReduce.addEventListener("change", on);
    else if (mqReduce.addListener) mqReduce.addListener(on);
  } catch (e) {
    /* ignore */
  }
  try {
    window.addEventListener("resize", () => {
      syncNativeInsets();
    });
    document.addEventListener("visibilitychange", () => {
      if (!document.hidden) syncNativeInsets();
    });
  } catch (e) {
    /* ignore */
  }
  try {
    if (navigator.getBattery) {
      navigator.getBattery()
        .then((b) => {
          state.battery = { charging: b.charging, level: b.level };
          const on = () => {
            state.battery = { charging: b.charging, level: b.level };
            applyVisuals();
            startGlassMonitor();
          };
          b.addEventListener("chargingchange", on);
          b.addEventListener("levelchange", on);
        })
        .catch(() => {});
    }
  } catch (e) {
    /* ignore */
  }
}

// 应用回到前台：距上次刷新 > 60 秒则后台刷新；并重新计算本周 / 列头日期
onAppActive(() => {
  tickClock();
  applyVisuals();
  if (state.view !== "home" && state.view !== "settings") return;
  const stale = !state.lastRefreshAt || Date.now() - state.lastRefreshAt > RESUME_REFRESH_MS;
  if (!stale) return;
  startRefresh();
});

window.addEventListener("hashchange", () => {
  if (state.view === "boot") return;
  const h = parseHash();
  if (h.view && h.view !== state.view) {
    if (h.view === "settings") navigate("settings");
    else if (h.view === "home") {
      state.view = "home";
      state.settingsPage = "root";
      if (h.week) {
        state.week = h.week;
        state.followCurrent = false;
      }
      renderAll();
    }
  }
});

// 返回键处理：关闭取色器 / 抽屉 / 弹窗 → 设置子页返回 → 返回首页；返回 true 表示已消费
function handleBackButton() {
  if (state.picker) {
    closePicker();
    return true;
  }
  if (state.sheet) {
    closeSheet();
    return true;
  }
  if (state.modal) {
    closeModal();
    return true;
  }
  if (state.view === "settings") {
    if (state.settingsPage !== "root") {
      setSettingsPage("root", { restoreRoot: true });
    } else navigate("home");
    return true;
  }
  return false;
}
// 供 Android WebView 壳的返回键调用（结果同步返回，便于原生决定是否退出）
window.__timetableHandleBack = handleBackButton;
// Capacitor 环境（如后续打包）走原生 backButton 事件
onBackButton(() => {
  if (!handleBackButton()) exitApp();
});

bindEvents();
bindPickerPointer();
boot();
