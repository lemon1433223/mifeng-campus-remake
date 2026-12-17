// 主题与色彩系统：主题色 / 液态玻璃 Token / 课程默认色（全部为纯函数，可单测）
// 规则：主题色只绑定全局 CSS 变量，与 courseColorMap 完全解耦；玻璃染色由主题色 HSL 动态推导并保证文字对比度 >= WCAG AA 4.5:1

export const DEFAULT_THEME = "#2F7CF6";

// 36 个预设颜色（6×6）：明度梯度（浅 → 标准 → 深）× 色相（红橙黄绿青蓝紫粉棕灰）
export const THEME_PRESETS = [
  "#FFD6D1", "#FFE0B8", "#FFF0B3", "#CFF3D6", "#C6F1EF", "#CDE8FF",
  "#FF8A80", "#FFB74D", "#FFE066", "#7ED68A", "#5FD3CD", "#7CC4FF",
  "#FF3B30", "#FF9500", "#FFCC00", "#34C759", "#00C7BE", "#0A84FF",
  "#D93025", "#E67E00", "#C99A00", "#1E9E45", "#00938C", "#0066CC",
  "#9E1B14", "#A65300", "#8A6A00", "#146C30", "#00625E", "#004A99",
  "#FF2D55", "#AF52DE", "#5856D6", "#8E6E53", "#6E6E73", "#3A3A3C",
];

export function clamp(n, min, max) {
  const v = Number(n);
  if (!Number.isFinite(v)) return min;
  return Math.max(min, Math.min(max, v));
}

export function validHex(hex) {
  return /^#([0-9a-fA-F]{6}|[0-9a-fA-F]{3})$/.test(String(hex || "").trim());
}

export function normalizeHex(hex, fallback = DEFAULT_THEME) {
  let s = String(hex || "").trim();
  if (!validHex(s)) return fallback;
  if (s.length === 4) s = "#" + s[1] + s[1] + s[2] + s[2] + s[3] + s[3];
  return s.toUpperCase();
}

export function hexToRgb(hex) {
  let s = String(hex || "").trim().replace(/^#/, "");
  if (s.length === 3) s = s[0] + s[0] + s[1] + s[1] + s[2] + s[2];
  if (!/^[0-9a-fA-F]{6}$/.test(s)) return null;
  return { r: parseInt(s.slice(0, 2), 16), g: parseInt(s.slice(2, 4), 16), b: parseInt(s.slice(4, 6), 16) };
}

function hex2(n) {
  const v = Math.round(clamp(n, 0, 255));
  return (v < 16 ? "0" : "") + v.toString(16).toUpperCase();
}

export function rgbToHex(rgb) {
  if (!rgb) return "#000000";
  return "#" + hex2(rgb.r) + hex2(rgb.g) + hex2(rgb.b);
}

/** rgb(0..255) → hsl: h 0..360, s/l 0..1 */
export function rgbToHsl(rgb) {
  const r = clamp(rgb.r, 0, 255) / 255;
  const g = clamp(rgb.g, 0, 255) / 255;
  const b = clamp(rgb.b, 0, 255) / 255;
  const max = Math.max(r, g, b);
  const min = Math.min(r, g, b);
  const l = (max + min) / 2;
  let h = 0;
  let s = 0;
  const d = max - min;
  if (d > 1e-6) {
    s = l > 0.5 ? d / (2 - max - min) : d / (max + min);
    if (max === r) h = ((g - b) / d + (g < b ? 6 : 0)) * 60;
    else if (max === g) h = ((b - r) / d + 2) * 60;
    else h = ((r - g) / d + 4) * 60;
  }
  return { h: ((h % 360) + 360) % 360, s, l };
}

export function hslToRgb(h, s, l) {
  const hh = ((((h % 360) + 360) % 360) / 360);
  const ss = clamp(s, 0, 1);
  const ll = clamp(l, 0, 1);
  if (ss === 0) {
    const v = Math.round(ll * 255);
    return { r: v, g: v, b: v };
  }
  const q = ll < 0.5 ? ll * (1 + ss) : ll + ss - ll * ss;
  const p = 2 * ll - q;
  const hue2rgb = (t) => {
    let x = t;
    if (x < 0) x += 1;
    if (x > 1) x -= 1;
    if (x < 1 / 6) return p + (q - p) * 6 * x;
    if (x < 1 / 2) return q;
    if (x < 2 / 3) return p + (q - p) * (2 / 3 - x) * 6;
    return p;
  };
  return {
    r: Math.round(hue2rgb(hh + 1 / 3) * 255),
    g: Math.round(hue2rgb(hh) * 255),
    b: Math.round(hue2rgb(hh - 1 / 3) * 255),
  };
}

export function hexToHsl(hex) {
  const rgb = hexToRgb(hex) || hexToRgb(DEFAULT_THEME);
  return rgbToHsl(rgb);
}

export function hslToHex(h, s, l) {
  return rgbToHex(hslToRgb(h, s, l));
}

/** rgb → hsv（h 0..360, s/v 0..1），取色器 SV 面板使用 */
export function rgbToHsv(rgb) {
  const r = clamp(rgb.r, 0, 255) / 255;
  const g = clamp(rgb.g, 0, 255) / 255;
  const b = clamp(rgb.b, 0, 255) / 255;
  const max = Math.max(r, g, b);
  const min = Math.min(r, g, b);
  const d = max - min;
  let h = 0;
  if (d > 1e-6) {
    if (max === r) h = ((g - b) / d + (g < b ? 6 : 0)) * 60;
    else if (max === g) h = ((b - r) / d + 2) * 60;
    else h = ((r - g) / d + 4) * 60;
  }
  return { h: ((h % 360) + 360) % 360, s: max === 0 ? 0 : d / max, v: max };
}

export function hsvToRgb(h, s, v) {
  const hh = ((((h % 360) + 360) % 360) / 60);
  const ss = clamp(s, 0, 1);
  const vv = clamp(v, 0, 1);
  const c = vv * ss;
  const x = c * (1 - Math.abs((hh % 2) - 1));
  const m = vv - c;
  let r = 0, g = 0, b = 0;
  if (hh < 1) { r = c; g = x; }
  else if (hh < 2) { r = x; g = c; }
  else if (hh < 3) { g = c; b = x; }
  else if (hh < 4) { g = x; b = c; }
  else if (hh < 5) { r = x; b = c; }
  else { r = c; b = x; }
  return { r: Math.round((r + m) * 255), g: Math.round((g + m) * 255), b: Math.round((b + m) * 255) };
}

export function hexToHsv(hex) {
  const rgb = hexToRgb(normalizeHex(hex)) || { r: 0, g: 0, b: 0 };
  return rgbToHsv(rgb);
}

export function hsvToHex(h, s, v) {
  return rgbToHex(hsvToRgb(h, s, v));
}

export function mixRgb(a, b, t) {
  const k = clamp(t, 0, 1);
  return {
    r: Math.round(a.r + (b.r - a.r) * k),
    g: Math.round(a.g + (b.g - a.g) * k),
    b: Math.round(a.b + (b.b - a.b) * k),
  };
}

export function rgba(rgb, a) {
  return `rgba(${Math.round(rgb.r)},${Math.round(rgb.g)},${Math.round(rgb.b)},${Math.round(clamp(a, 0, 1) * 1000) / 1000})`;
}

export function hsla(h, s, l, a) {
  const hh = Math.round((((h % 360) + 360) % 360) * 10) / 10;
  return `hsla(${hh},${Math.round(clamp(s, 0, 1) * 100)}%,${Math.round(clamp(l, 0, 1) * 100)}%,${Math.round(clamp(a, 0, 1) * 1000) / 1000})`;
}

/** 相对亮度（WCAG） */
export function luminance(rgb) {
  const f = (c) => {
    const v = clamp(c, 0, 255) / 255;
    return v <= 0.03928 ? v / 12.92 : Math.pow((v + 0.055) / 1.055, 2.4);
  };
  return 0.2126 * f(rgb.r) + 0.7152 * f(rgb.g) + 0.0722 * f(rgb.b);
}

export function contrast(a, b) {
  const la = luminance(a);
  const lb = luminance(b);
  const hi = Math.max(la, lb);
  const lo = Math.min(la, lb);
  return (hi + 0.05) / (lo + 0.05);
}

const INK_DARK = { r: 15, g: 20, b: 32 };
const INK_LIGHT = { r: 255, g: 255, b: 255 };

/** 在给定背景上选对比度更高的前景（深墨 or 白），返回 { rgb, hex, ratio, dark } */
export function bestForegroundOn(bgRgb) {
  const cDark = contrast(INK_DARK, bgRgb);
  const cLight = contrast(INK_LIGHT, bgRgb);
  if (cDark >= cLight) return { rgb: INK_DARK, hex: rgbToHex(INK_DARK), ratio: cDark, dark: true };
  return { rgb: INK_LIGHT, hex: "#FFFFFF", ratio: cLight, dark: false };
}

/**
 * 把任意颜色朝“可读”方向钳制：保证 color 与背景的对比度 >= minRatio
 * dir: -1 变暗 / +1 变亮
 */
function ensureContrastHsl(h, s, l, bgRgb, minRatio, dir) {
  let ll = clamp(l, 0.04, 0.97);
  for (let i = 0; i < 40; i++) {
    const rgb = hslToRgb(h, s, ll);
    if (contrast(rgb, bgRgb) >= minRatio) return { hex: rgbToHex(rgb), l: ll };
    ll = clamp(ll + dir * 0.02, 0.02, 0.98);
  }
  const rgb = hslToRgb(h, s, ll);
  return { hex: rgbToHex(rgb), l: ll };
}

export function resolveMode(mode, prefersDark) {
  if (mode === "light") return "light";
  if (mode === "dark") return "dark";
  return prefersDark ? "dark" : "light";
}

// ------------------------------ 液态玻璃性能档位 ------------------------------
// 低档（流畅）/ 均衡（默认）/ 极致，另有 auto 按设备与掉帧动态选择
export const GLASS_TIERS = {
  low: {
    key: "low", label: "流畅", blurMin: 8, blurMax: 10, blurDef: 9, satMin: 120, satMax: 150, satDef: 140,
    flowAllowed: false, flowDef: false, refractAllowed: false, border: "simple", shadow: "simple",
  },
  balanced: {
    key: "balanced", label: "均衡", blurMin: 16, blurMax: 20, blurDef: 18, satMin: 150, satMax: 180, satDef: 165,
    flowAllowed: true, flowDef: false, refractAllowed: false, border: "gradient", shadow: "soft",
  },
  ultra: {
    key: "ultra", label: "极致", blurMin: 24, blurMax: 30, blurDef: 26, satMin: 180, satMax: 200, satDef: 190,
    flowAllowed: true, flowDef: true, refractAllowed: true, border: "gradient", shadow: "glow",
  },
};

/** 根据设备信号选择自动档：省电/减弱动态 → 低档；8 核 8GB 以上 → 极致；其余均衡 */
export function detectAutoTier(env = {}) {
  if (env.reducedMotion || env.savePower) return "low";
  const cores = Number(env.cores) || 4;
  const mem = Number(env.mem) || 4;
  if (cores >= 8 && mem >= 8) return "ultra";
  return "balanced";
}

/**
 * 解析最终生效的玻璃参数：档位决定上下限，用户手动值被钳制在档位区间内。
 * glass: { enabled, tier, blur, sat, opacity, flow, refract }
 * env: { autoTier?, reducedMotion?, savePower?, cores?, mem?, flowAllowed?, refractAllowed? }
 */
export function resolveGlass(glass = {}, env = {}) {
  const req = ["auto", "low", "balanced", "ultra"].includes(glass.tier) ? glass.tier : "balanced";
  const autoTier = env.autoTier || detectAutoTier(env);
  const rank = { low: 0, balanced: 1, ultra: 2 };
  let tier = req === "auto" ? autoTier : req;
  // 运行时检测到掉帧时只允许降档（tierOverride）
  if (env.tierOverride && rank[env.tierOverride] != null && rank[env.tierOverride] < rank[tier]) tier = env.tierOverride;
  const t = GLASS_TIERS[tier] || GLASS_TIERS.balanced;
  const blur = Math.round(clamp(glass.blur == null ? t.blurDef : glass.blur, t.blurMin, t.blurMax));
  const sat = Math.round(clamp(glass.sat == null ? t.satDef : glass.sat, t.satMin, t.satMax));
  const opacity = clamp(glass.opacity == null ? 1 : glass.opacity, 0.5, 1.3);
  const flow = t.flowAllowed && env.flowAllowed !== false ? (glass.flow == null ? t.flowDef : glass.flow === true) : false;
  const refract = t.refractAllowed && env.refractAllowed !== false ? glass.refract === true : false;
  return {
    enabled: glass.enabled === true,
    requested: req,
    tier,
    tierDef: t,
    blur,
    sat,
    opacity,
    flow,
    refract,
    border: t.border,
    shadow: t.shadow,
  };
}

const BG_LIGHT = { r: 243, g: 245, b: 250 };
const BG_DARK = { r: 9, g: 11, b: 17 };
const SURFACE_LIGHT = { r: 255, g: 255, b: 255 };
const SURFACE_DARK = { r: 23, g: 27, b: 37 };

/**
 * 生成整套主题 CSS 变量。
 * @param {object} o { themeColor, mode: "light"|"dark", prefs }
 * @returns {{ mode:string, vars:Record<string,string>, accent:string, glassFg:string }}
 */
export function buildTokens({ themeColor, mode = "light", prefs = {} }) {
  const dark = mode === "dark";
  const raw = hexToRgb(normalizeHex(themeColor)) || hexToRgb(DEFAULT_THEME);
  const src = rgbToHsl(raw);
  const h = src.h;

  const bgBase = dark ? BG_DARK : BG_LIGHT;
  const surfSolid = dark ? SURFACE_DARK : SURFACE_LIGHT;

  // —— 强调色：按模式钳制明度，避免过亮/过暗 ——
  const aS = clamp(src.s, 0.58, 0.9);
  let aL = dark ? clamp(src.l, 0.56, 0.7) : clamp(src.l, 0.4, 0.53);
  // 若原始主题色极亮（黄/浅青）在浅色模式下压暗；极暗（深蓝/黑）在深色模式下提亮
  if (!dark && src.l > 0.78) aL = Math.min(aL, 0.46);
  if (dark && src.l < 0.16) aL = Math.max(aL, 0.62);
  let accent = hslToRgb(h, aS, aL);
  // 强调色上的文字：自动选深/白，对比度不足 4.5 时继续压暗/提亮强调色
  let onAccent = bestForegroundOn(accent);
  for (let i = 0; i < 16 && onAccent.ratio < 4.5; i++) {
    aL = clamp(aL + (dark ? 0.02 : -0.02), 0.3, 0.8);
    accent = hslToRgb(h, aS, aL);
    onAccent = bestForegroundOn(accent);
  }
  const accentHex = rgbToHex(accent);
  const accent2 = hslToRgb(h + 26, aS, clamp(aL + 0.04, 0.3, 0.78));

  // 背景主色：轻微混入主题色相
  const bg = mixRgb(bgBase, accent, dark ? 0.05 : 0.035);
  // 强调色文字（在页面/卡片背景上）：保证 AA
  const accentInk = ensureContrastHsl(h, clamp(src.s, 0.5, 0.85), dark ? 0.72 : 0.42, bg, 4.5, dark ? 1 : -1);
  const accentInkOnSurf = ensureContrastHsl(h, clamp(src.s, 0.5, 0.85), dark ? 0.72 : 0.42, surfSolid, 4.5, dark ? 1 : -1);

  // —— 背景渐变（由 prefs.bg.gradient 选择） ——
  const variant = prefs.bg && prefs.bg.gradient ? prefs.bg.gradient : "aurora";
  let hues;
  if (variant === "sunrise") hues = [h, h + 32, h + 66];
  else if (variant === "ocean") hues = [h - 24, h, h + 58];
  else if (variant === "mono") hues = [h, h, h];
  else hues = [h, h + 46, h - 58];
  const gA = dark ? [0.26, 0.15, 0.12] : [0.18, 0.11, 0.09];
  const bgGrad1 = hsla(hues[0], 0.86, dark ? 0.52 : 0.56, gA[0]);
  const bgGrad2 = hsla(hues[1], 0.84, dark ? 0.55 : 0.58, gA[1]);
  const bgGrad3 = hsla(hues[2], 0.82, dark ? 0.55 : 0.58, gA[2]);

  const text = dark ? { r: 242, g: 245, b: 251 } : { r: 15, g: 21, b: 33 };
  const text2 = dark ? { r: 170, g: 180, b: 198 } : { r: 86, g: 97, b: 118 };
  const text3 = dark ? { r: 118, g: 129, b: 150 } : { r: 136, g: 145, b: 162 };

  // —— 液态玻璃 Token（按档位解析后的参数） ——
  const gr = prefs.glassEff || resolveGlass(prefs.glass || {}, prefs.env || {});
  const gOpacity = clamp(gr.opacity == null ? 1 : gr.opacity, 0.4, 1.3);
  let gl = dark ? 0.16 : 0.92;
  const gs = dark ? 0.36 : 0.44;
  const gAlpha = clamp((dark ? 0.22 : 0.16) * gOpacity, 0.05, 0.34);
  let tintRgb = hslToRgb(h, gs, gl);
  let eff = mixRgb(bg, tintRgb, gAlpha);
  let fg = bestForegroundOn(eff);
  // 若亮度偏中间导致对比不足：浅色模式降低玻璃明度，深色模式提高玻璃明度
  for (let i = 0; i < 10 && fg.ratio < 4.5; i++) {
    gl = clamp(gl + (dark ? 0.03 : -0.03), 0.06, 0.97);
    tintRgb = hslToRgb(h, gs, gl);
    eff = mixRgb(bg, tintRgb, gAlpha);
    fg = bestForegroundOn(eff);
  }
  const lgFg2 = rgba(fg.rgb, dark ? 0.74 : 0.72);
  const lgFg3 = rgba(fg.rgb, dark ? 0.5 : 0.48);
  // 玻璃上的强调色文字：保证 AA
  const lgAccent = ensureContrastHsl(h, clamp(src.s, 0.5, 0.9), dark ? 0.76 : 0.4, eff, 4.5, dark ? 1 : -1);

  // 亮色主题色在浅色模式下会降低玻璃明度、加深文字；深色主题色在深色模式下提升高光
  const brightTheme = src.l > 0.74;
  const deepTheme = src.l < 0.2;
  const lgHiA = dark ? (deepTheme ? 0.2 : 0.14) : brightTheme ? 0.56 : 0.45;
  const lgLoA = dark ? 0.34 : 0.08;
  const edgeHi = dark
    ? hsla(h, 0.85, deepTheme ? 0.88 : 0.82, deepTheme ? 0.46 : 0.36)
    : `rgba(255,255,255,${brightTheme ? 0.94 : 0.88})`;
  const edgeMid = dark ? "rgba(255,255,255,0.14)" : hsla(h, 0.72, 0.72, 0.3);
  const edgeLo = dark ? "rgba(255,255,255,0.05)" : hsla(h, 0.62, 0.42, 0.1);
  const edgeHi2 = dark ? hsla(h, 0.85, 0.8, 0.22) : "rgba(255,255,255,0.56)";
  const inHi = dark ? `rgba(255,255,255,${deepTheme ? 0.28 : 0.2})` : "rgba(255,255,255,0.66)";
  const inLo = dark ? "rgba(255,255,255,0.06)" : "rgba(255,255,255,0.18)";
  const lgFlow = dark ? hsla(h, 0.9, 0.72, deepTheme ? 0.32 : 0.24) : hsla(h, 0.95, 0.84, brightTheme ? 0.5 : 0.62);
  const glow = dark ? hsla(h, 0.9, 0.62, 0.32) : hsla(h, 0.9, 0.58, 0.2);
  const lgShadowBase = dark
    ? `0 14px 40px rgba(0,0,0,${deepTheme ? 0.62 : 0.5})`
    : `0 10px 34px ${hsla(h, 0.5, 0.32, 0.16)}, 0 2px 6px rgba(16,24,40,0.05)`;
  const lgShadow =
    gr.shadow === "simple"
      ? dark
        ? "0 6px 18px rgba(0,0,0,0.38)"
        : "0 6px 18px rgba(16,24,40,0.08)"
      : gr.shadow === "glow"
        ? `${lgShadowBase}, 0 0 26px ${deepTheme ? hsla(h, 0.9, 0.62, 0.4) : glow}`
        : lgShadowBase;

  const gBlur = gr.enabled ? clamp(gr.blur, 0, 40) : 0;
  const gSat = clamp(gr.sat, 100, 240);

  const vars = {
    "--accent": accentHex,
    "--accent-2": rgbToHex(accent2),
    "--accent-ink": accentInk.hex,
    "--accent-ink-surf": accentInkOnSurf.hex,
    "--accent-soft": hsla(h, clamp(src.s, 0.6, 0.9), dark ? 0.6 : 0.5, dark ? 0.22 : 0.12),
    "--accent-softer": hsla(h, clamp(src.s, 0.6, 0.9), dark ? 0.6 : 0.5, dark ? 0.12 : 0.07),
    "--accent-contrast": onAccent.hex,
    "--accent-shadow": hsla(h, 0.8, dark ? 0.4 : 0.45, dark ? 0.4 : 0.3),
    "--accent-grad": `linear-gradient(140deg, ${hslToHex(h, aS, clamp(aL + 0.09, 0, 0.82))}, ${rgbToHex(accent2)})`,

    "--bg": rgbToHex(bg),
    "--bg-base": rgbToHex(bgBase),
    "--bg-grad-1": bgGrad1,
    "--bg-grad-2": bgGrad2,
    "--bg-grad-3": bgGrad3,

    "--surface": dark ? rgba(surfSolid, 0.78) : "rgba(255,255,255,0.82)",
    "--surface-solid": rgbToHex(surfSolid),
    "--surface-2": dark ? "rgba(255,255,255,0.06)" : "rgba(15,21,33,0.045)",
    "--surface-3": dark ? "rgba(255,255,255,0.1)" : "rgba(15,21,33,0.075)",
    "--text": rgbToHex(text),
    "--text-2": rgbToHex(text2),
    "--text-3": rgbToHex(text3),
    "--border": dark ? "rgba(255,255,255,0.08)" : "rgba(15,21,33,0.07)",
    "--border-strong": dark ? "rgba(255,255,255,0.15)" : "rgba(15,21,33,0.13)",
    "--shadow-sm": dark ? "0 1px 2px rgba(0,0,0,0.3), 0 4px 12px rgba(0,0,0,0.25)" : "0 1px 2px rgba(16,24,40,0.04), 0 4px 10px rgba(16,24,40,0.05)",
    "--shadow-card": dark ? "0 2px 4px rgba(0,0,0,0.26), 0 10px 24px rgba(0,0,0,0.3)" : "0 1px 2px rgba(16,24,40,0.035), 0 8px 18px rgba(16,24,40,0.055)",
    "--shadow-lg": dark ? "0 4px 10px rgba(0,0,0,0.32), 0 20px 48px rgba(0,0,0,0.45)" : "0 2px 4px rgba(16,24,40,0.04), 0 16px 40px rgba(16,24,40,0.09)",
    "--danger": dark ? "#FF5C7A" : "#E5324F",
    "--green": dark ? "#3DD68C" : "#1A9E4E",
    "--amber": dark ? "#FFA23A" : "#E07800",
    "--chip-blue": dark ? "#6DB8FF" : "#1F6FD6",
    "--chip-purple": dark ? "#B58CFF" : "#6B46D9",
    "--chip-green": dark ? "#4FD69A" : "#1A8F55",
    "--chip-orange": dark ? "#FFA65C" : "#C45F00",

    "--lg-tint": hsla(h, gs, gl, gAlpha),
    "--lg-hi": `linear-gradient(135deg, rgba(255,255,255,${lgHiA}), transparent 46%)`,
    "--lg-hi-solid": `rgba(255,255,255,${lgHiA})`,
    "--lg-lo": `linear-gradient(315deg, rgba(0,0,0,${lgLoA}), transparent 52%)`,
    "--lg-lo-solid": `rgba(0,0,0,${lgLoA})`,
    "--lg-edge-hi": edgeHi,
    "--lg-edge-mid": edgeMid,
    "--lg-edge-lo": edgeLo,
    "--lg-edge-hi2": edgeHi2,
    "--lg-in-hi": inHi,
    "--lg-in-lo": inLo,
    "--lg-shadow": lgShadow,
    "--lg-glow": glow,
    "--lg-flow": lgFlow,
    "--lg-fg": fg.hex,
    "--lg-fg-2": lgFg2,
    "--lg-fg-3": lgFg3,
    "--lg-accent": lgAccent.hex,
    "--lg-blur": gBlur + "px",
    "--lg-sat": gSat + "%",
    "--lg-flow-op": gr.flow ? 0.9 : 0,
    "--lg-edge-op": 1,
  };

  return { mode, vars, accent: accentHex, glassFg: fg.hex, glassContrast: fg.ratio, hue: h, glass: gr };
}

// ------------------------------ 课程颜色 ------------------------------

/** 按课程名称与教师生成稳定的配色键。 */
export function courseKey(c) {
  const name = String((c && c.course_name) || "").trim();
  const teacher = String((c && c.teacher) || "").trim();
  return name + "|" + teacher;
}

export function hash32(str) {
  let h = 2166136261 >>> 0;
  const s = String(str || "");
  for (let i = 0; i < s.length; i++) {
    h ^= s.charCodeAt(i);
    h = Math.imul(h, 16777619) >>> 0;
  }
  return h >>> 0;
}

export function hueDist(a, b) {
  const d = Math.abs(a - b) % 360;
  return Math.min(d, 360 - d);
}

/**
 * 默认课程色相：按课程键哈希取初始色相，再用黄金角 137.5° 探测避开相近色相（>= 20°）
 * 结果只依赖课程键集合，与主题色完全无关。
 */
export function buildDefaultHues(keys) {
  // 按课程键哈希排序打散顺序，再把 360° 色环均匀分配给 n 门课：
  // 同课程同色、不同课程色相最大程度分离（间隔 360/n，n<=18 时 >= 20°），不随机重复
  const uniq = Array.from(new Set((keys || []).map(String)));
  const out = {};
  const n = uniq.length;
  if (!n) return out;
  const ordered = uniq
    .map((k) => ({ k, h: hash32(k) }))
    .sort((a, b) => a.h - b.h || (a.k < b.k ? -1 : a.k > b.k ? 1 : 0));
  const step = 360 / n;
  ordered.forEach((it, i) => {
    out[it.k] = +(i * step).toFixed(4);
  });
  return out;
}

export function defaultCourseHex(hue) {
  const h = Number.isFinite(Number(hue)) ? Number(hue) : 210;
  // 柔和区间：饱和度 58%，明度 46%（浅色/深色模式下文字对比都清晰）
  return hslToHex(h, 0.58, 0.46);
}

/** 解析单门课程最终使用的颜色（自定义优先，否则默认色相） */
export function courseHex(key, customMap, defaultHues) {
  const custom = customMap && customMap[key];
  if (custom && validHex(custom)) return normalizeHex(custom);
  const hue = defaultHues && defaultHues[key] != null ? defaultHues[key] : (hash32(key) % 360);
  return defaultCourseHex(hue);
}

/** 由课程基色推导卡片用色（色条 / 柔和底 / 纯色底 / 深色文字） */
export function coursePalette(hex, mode = "light") {
  const rgb = hexToRgb(normalizeHex(hex)) || hexToRgb(DEFAULT_THEME);
  const hsl = rgbToHsl(rgb);
  const dark = mode === "dark";
  const barL = clamp(hsl.l, dark ? 0.56 : 0.4, dark ? 0.68 : 0.52);
  const bar = hslToHex(hsl.h, clamp(hsl.s, 0.42, 0.8), barL);
  const tint = rgba(rgb, dark ? 0.2 : 0.115);
  const solid = dark
    ? rgbToHex(mixRgb({ r: 20, g: 24, b: 34 }, rgb, 0.26))
    : rgbToHex(mixRgb({ r: 255, g: 255, b: 255 }, rgb, 0.16));
  const inkRgb = hslToRgb(hsl.h, clamp(hsl.s, 0.45, 0.85), dark ? 0.8 : 0.36);
  const ink = rgbToHex(inkRgb);
  return { base: rgbToHex(rgb), bar, tint, solid, ink };
}
