// 个性化偏好存储：主题色 / 课程颜色 / 外观与交互参数（独立 key，互不影响）
// 浏览器回退 localStorage，原生走 @capacitor/preferences

import { storage } from "./platform.js";
import { DEFAULT_THEME, normalizeHex, validHex, clamp } from "./theme.js";

export const PREFS_KEYS = {
  prefs: "local_timetable_prefs",
  theme: "local_timetable_theme",
  colors: "local_timetable_course_colors",
};

export function defaultPrefs() {
  return {
    mode: "system", // light | dark | system
    bg: {
      type: "gradient", // solid | gradient | image
      gradient: "aurora", // aurora | sunrise | ocean | mono
      solidLight: "#EEF2FA",
      solidDark: "#0B0E15",
      image: "",
      blur: 0, // 0..24 px
      dim: 0.12, // 0..0.75
    },
    glass: {
      enabled: false, // 默认关闭，开启后默认均衡档
      tier: "balanced", // auto | low | balanced | ultra
      blur: 18, // 用户期望值，实际按档位钳制（低 8-10 / 均衡 16-20 / 极致 24-30）
      sat: 165,
      opacity: 1, // 0.5..1.3
      flow: null, // null=按档位默认（均衡关 / 极致开）；true/false=用户显式开关
      refract: null, // null/false=关；true=开启边缘折射（仅极致档）
      savePower: false, // 用户手动开启省电降级：强制流畅档
      reduceMotion: false, // 用户手动关闭流动高光
    },
    card: {
      style: "soft", // solid | soft | bar
      radius: 8, // 8..24，v2.2.0 起默认 8
      radiusEnabled: true, // 圆角开关：关闭后课程卡片强制 0px
      radiusTouched: false, // 用户是否显式改过圆角（旧数据迁移用）
      opacity: 1, // 0.55..1
      border: false,
      density: "standard", // compact | standard | loose
    },
    display: {
      weekend: true,
      otherWeek: "hide", // hide | mute
      nowLine: true,
      fab: true,
    },
    fields: {
      name: true,
      room: true,
      teacher: false,
      progress: false,
      nameLines: 3,
      roomLines: 2,
    },
    font: {
      scale: 1, // 0.85..1.2
      cardScale: 1, // 0.85..1.25
      weight: 600, // 400 | 500 | 600 | 700
    },
    anim: {
      spring: true,
      strength: "standard", // soft | standard | strong
      haptics: true,
      press: true,
    },
    remind: {
      enabled: false,
      ahead: 15, // 5..60
      dndStart: "23:00",
      dndEnd: "07:00",
    },
    grid: {
      lines: true,
      lineOpacity: 0.55, // 0..1
    },
    recentColors: [],
  };
}

function obj(v) {
  return v && typeof v === "object" && !Array.isArray(v) ? v : {};
}

function pickEnum(v, list, def) {
  return list.includes(v) ? v : def;
}

function num(v, min, max, def) {
  const n = Number(v);
  if (!Number.isFinite(n)) return def;
  return clamp(n, min, max);
}

function timeStr(v, def) {
  const m = /^([01]\d|2[0-3]):([0-5]\d)$/.exec(String(v || ""));
  return m ? String(v) : def;
}

export function normalizePrefs(raw) {
  const d = defaultPrefs();
  const s = obj(raw);
  const bg = obj(s.bg);
  const gl = obj(s.glass);
  const card = obj(s.card);
  const disp = obj(s.display);
  const fields = obj(s.fields);
  const font = obj(s.font);
  const anim = obj(s.anim);
  const rem = obj(s.remind);
  const grid = obj(s.grid);
  // 圆角迁移：旧版本默认 16px 且未记录 radiusTouched；未显式改过（缺失或等于旧默认 16）迁移到 8px，
  // 用户显式调过的其它数值保留。
  const rawRadius = Number(card.radius);
  const hadOldDefault = !Number.isFinite(rawRadius) || rawRadius === 16;
  const radiusTouched = card.radiusTouched === true || !hadOldDefault;
  const radiusVal = num(radiusTouched ? rawRadius : 8, 8, 24, 8);
  return {
    mode: pickEnum(s.mode, ["light", "dark", "system"], d.mode),
    bg: {
      type: pickEnum(bg.type, ["solid", "gradient", "image"], d.bg.type),
      gradient: pickEnum(bg.gradient, ["aurora", "sunrise", "ocean", "mono"], d.bg.gradient),
      solidLight: validHex(bg.solidLight) ? normalizeHex(bg.solidLight) : d.bg.solidLight,
      solidDark: validHex(bg.solidDark) ? normalizeHex(bg.solidDark) : d.bg.solidDark,
      image: typeof bg.image === "string" && /^data:image\//.test(bg.image) ? bg.image : "",
      blur: num(bg.blur, 0, 24, d.bg.blur),
      dim: num(bg.dim, 0, 0.75, d.bg.dim),
    },
    glass: {
      enabled: gl.enabled === true,
      tier: pickEnum(gl.tier, ["auto", "low", "balanced", "ultra"], d.glass.tier),
      blur: num(gl.blur, 4, 36, d.glass.blur),
      sat: num(gl.sat, 110, 230, d.glass.sat),
      opacity: num(gl.opacity, 0.5, 1.3, d.glass.opacity),
      flow: typeof gl.flow === "boolean" ? gl.flow : null,
      refract: typeof gl.refract === "boolean" ? gl.refract : null,
      savePower: gl.savePower === true,
      reduceMotion: gl.reduceMotion === true,
    },
    card: {
      style: pickEnum(card.style, ["solid", "soft", "bar"], d.card.style),
      radius: radiusVal,
      radiusEnabled: card.radiusEnabled !== false,
      radiusTouched,
      opacity: num(card.opacity, 0.55, 1, d.card.opacity),
      border: card.border === true,
      density: pickEnum(card.density, ["compact", "standard", "loose"], d.card.density),
    },
    display: {
      weekend: disp.weekend !== false,
      otherWeek: pickEnum(disp.otherWeek, ["hide", "mute"], d.display.otherWeek),
      nowLine: disp.nowLine !== false,
      fab: disp.fab !== false,
    },
    fields: {
      name: true,
      room: fields.room !== false,
      teacher: fields.teacher === true,
      progress: fields.progress === true,
      nameLines: Math.round(num(fields.nameLines, 1, 3, d.fields.nameLines)),
      roomLines: Math.round(num(fields.roomLines, 1, 2, d.fields.roomLines)),
    },
    font: {
      scale: num(font.scale, 0.85, 1.2, d.font.scale),
      cardScale: num(font.cardScale, 0.85, 1.25, d.font.cardScale),
      weight: [400, 500, 600, 700].includes(Number(font.weight)) ? Number(font.weight) : d.font.weight,
    },
    anim: {
      spring: anim.spring !== false,
      strength: pickEnum(anim.strength, ["soft", "standard", "strong"], d.anim.strength),
      haptics: anim.haptics !== false,
      press: anim.press !== false,
    },
    remind: {
      enabled: rem.enabled === true,
      ahead: Math.round(num(rem.ahead, 1, 60, d.remind.ahead)),
      dndStart: timeStr(rem.dndStart, d.remind.dndStart),
      dndEnd: timeStr(rem.dndEnd, d.remind.dndEnd),
    },
    grid: {
      lines: grid.lines !== false,
      lineOpacity: num(grid.lineOpacity, 0, 1, d.grid.lineOpacity),
    },
    recentColors: Array.isArray(s.recentColors) ? s.recentColors.filter((c) => validHex(c)).map((c) => normalizeHex(c)).slice(0, 12) : [],
  };
}

function normalizeColors(raw) {
  const out = {};
  const s = obj(raw);
  for (const k of Object.keys(s)) {
    if (validHex(s[k])) out[k] = normalizeHex(s[k]);
  }
  return out;
}

async function getJSON(key, fallback) {
  try {
    const raw = await storage.get(key);
    if (!raw) return fallback;
    const val = JSON.parse(raw);
    return val == null ? fallback : val;
  } catch (e) {
    return fallback;
  }
}

export async function loadPrefsBundle() {
  const [rawPrefs, rawTheme, rawColors] = await Promise.all([
    getJSON(PREFS_KEYS.prefs, {}),
    storage.get(PREFS_KEYS.theme).catch(() => null),
    getJSON(PREFS_KEYS.colors, {}),
  ]);
  return {
    prefs: normalizePrefs(rawPrefs),
    themeColor: validHex(rawTheme) ? normalizeHex(rawTheme) : DEFAULT_THEME,
    courseColors: normalizeColors(rawColors),
  };
}

export async function savePrefs(prefs) {
  await storage.set(PREFS_KEYS.prefs, JSON.stringify(prefs));
}

export async function saveTheme(hex) {
  await storage.set(PREFS_KEYS.theme, normalizeHex(hex, DEFAULT_THEME));
}

export async function saveCourseColors(map) {
  const clean = normalizeColors(map);
  if (Object.keys(clean).length === 0) await storage.remove(PREFS_KEYS.colors);
  else await storage.set(PREFS_KEYS.colors, JSON.stringify(clean));
}

export async function clearPersonalization() {
  await Promise.all([storage.remove(PREFS_KEYS.prefs), storage.remove(PREFS_KEYS.theme), storage.remove(PREFS_KEYS.colors)]);
}

// ------------------------------ 备份 / 恢复 ------------------------------

export function buildBackup({ themeColor, courseColors, prefs }, now = new Date()) {
  return {
    app: "local_timetable",
    schema: 2,
    exported_at: now.toISOString(),
    themeColor: normalizeHex(themeColor, DEFAULT_THEME),
    courseColorMap: normalizeColors(courseColors),
    prefs: normalizePrefs(prefs),
  };
}

export function backupToText(bundle) {
  return JSON.stringify(buildBackup(bundle), null, 2);
}

/** 解析备份文本；失败抛出带中文说明的 Error */
export function parseBackup(text) {
  let data;
  try {
    data = JSON.parse(String(text || "").trim());
  } catch (e) {
    throw new Error("不是有效的 JSON 文本");
  }
  if (!data || typeof data !== "object" || Array.isArray(data)) throw new Error("备份内容不是对象");
  if (data.app && data.app !== "local_timetable") throw new Error("这不是本地课表的配置备份");
  if (!data.prefs && !data.themeColor && !data.courseColorMap && !data.courseColors) {
    throw new Error("备份里没有可识别的个性化配置");
  }
  const colors = data.courseColorMap || data.courseColors || {};
  return {
    themeColor: validHex(data.themeColor) ? normalizeHex(data.themeColor) : DEFAULT_THEME,
    courseColors: normalizeColors(colors),
    prefs: normalizePrefs(data.prefs || {}),
  };
}
