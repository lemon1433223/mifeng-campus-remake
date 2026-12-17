// 设置系统 UI（纯渲染函数，事件通过 data-action / data-pref 交给 main.js 统一处理）

import { icon } from "./icons.js";
import { GLASS_TIERS, courseKey, buildDefaultHues, courseHex, coursePalette, DEFAULT_THEME } from "./theme.js";
import { WEEKDAY_NAMES, fmtMonthDay } from "./week.js";

export const SETTINGS_PAGES = {
  root: "设置",
  calendar: "学期与校历",
  background: "背景与壁纸",
  glass: "液态玻璃",
  card: "卡片样式",
  display: "显示范围",
  fields: "卡片显示字段",
  font: "字体与字号",
  anim: "动画与触感",
  remind: "课前提醒",
  grid: "网格与空课",
  courses: "课程颜色",
  backup: "备份与导入导出",
  about: "关于",
};

export const PAGE_SIZE = 12;

function esc(v) {
  return String(v == null ? "" : v)
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

function seg(path, value, items, opts = {}) {
  return (
    `<div class="seg ${opts.block ? "seg-block" : ""} ${opts.disabled ? "is-disabled" : ""}">` +
    items
      .map(
        (it) =>
          `<button type="button" class="seg-btn ${String(it.v) === String(value) ? "active" : ""}" data-action="set-pref" data-pref="${path}" data-value="${esc(it.v)}" ${opts.disabled ? "disabled" : ""}>${it.l}</button>`
      )
      .join("") +
    `</div>`
  );
}

function swRow(title, sub, path, checked, opts = {}) {
  return `<label class="list-row switch-row ${opts.disabled ? "is-disabled" : ""}">
    <div class="row-main"><div class="row-title">${title}</div>${sub ? `<div class="row-sub">${sub}</div>` : ""}</div>
    <input type="checkbox" class="switch" data-pref="${path}" ${checked ? "checked" : ""} ${opts.disabled ? "disabled" : ""}>
    <span class="switch-ui" aria-hidden="true"></span>
  </label>`;
}

function rangeRow(title, sub, path, { min, max, step = 1, value, unit = "", fmt = "num", disabled = false }) {
  return `<div class="list-row column range-row ${disabled ? "is-disabled" : ""}">
    <div class="row-main">
      <div class="row-title">${title} <span class="range-out" data-out="${path}" data-fmt="${fmt}">${fmtRange(value, fmt)}</span><small class="range-unit">${unit}</small></div>
      ${sub ? `<div class="row-sub">${sub}</div>` : ""}
    </div>
    <input type="range" class="range" data-pref="${path}" data-fmt="${fmt}" min="${min}" max="${max}" step="${step}" value="${value}" ${disabled ? "disabled" : ""}>
  </div>`;
}

export function fmtRange(v, fmt) {
  const n = Number(v);
  if (fmt === "pct") return Math.round(n * 100) + "%";
  if (fmt === "x") return (Math.round(n * 100) / 100).toFixed(2) + "×";
  if (fmt === "int") return String(Math.round(n));
  return String(Math.round(n * 10) / 10);
}

function navRow(iconName, tone, title, sub, action, page, right = "") {
  return `<button type="button" class="list-row action-row" data-action="${action}" data-page="${page}">
    <div class="row-icon ${tone}">${icon(iconName, 19, 1.9)}</div>
    <div class="row-main"><div class="row-title">${title}</div><div class="row-sub">${sub}</div></div>
    ${right}${icon("chevronRight", 18, 2)}
  </button>`;
}

function section(label, inner) {
  return `<section class="setting-section"><div class="section-label">${label}</div>${inner}</section>`;
}

function card(inner, cls = "") {
  // 设置面板统一带 lg：液态玻璃开启时呈现模糊/染色/镜面描边，关闭时退回实体卡片
  return `<div class="card list-card lg ${cls}">${inner}</div>`;
}

const DIV = '<div class="divider"></div>';

// ------------------------------ 设置首页 ------------------------------
export function settingsRootHtml(state, ctx) {
  const p = state.prefs;
  const gl = ctx.glassEff || { enabled: false, tier: "balanced" };
  const courses = courseList(state.cache);
  const customCount = Object.keys(state.courseColors || {}).length;
  const themeHex = state.themeColor || DEFAULT_THEME;

  const bgSummary = p.bg.type === "image" ? "自定义图片壁纸" : p.bg.type === "solid" ? "纯色背景" : "渐变背景（随主题色变化）";
  const glassSummary = gl.enabled ? `已开启 · ${GLASS_TIERS[gl.tier].label}档${gl.flow ? " · 流动高光" : ""}` : "已关闭（默认）";
  const cardSummary = `${cardStyleLabel(p.card.style)} · ${densityLabel(p.card.density)} · 圆角 ${p.card.radiusEnabled ? p.card.radius + "px" : "关闭（直角）"}`;
  const dispSummary = `7天视图 · 非本周${p.display.otherWeek === "hide" ? "隐藏" : "弱化"}`;
  const animSummary = p.anim.spring ? `弹簧回弹 · ${strengthLabel(p.anim.strength)}` : "无动画（直接切换）";

  return `<div class="settings-page" data-page="root">
    ${section(
      "个性化外观",
      card(
        `<button type="button" class="list-row action-row" data-action="pick-theme">
          <div class="row-icon blue">${icon("sparkle", 19, 1.8)}</div>
          <div class="row-main"><div class="row-title">主题色</div><div class="row-sub">强调色、按钮、日期高亮与玻璃染色；不影响课程颜色</div></div>
          <span class="theme-dot" style="background:${themeHex}"></span>
          <span class="row-value mono">${themeHex}</span>
          ${icon("chevronRight", 18, 2)}
        </button>${DIV}
        <div class="list-row column">
          <div class="row-line">
            <div class="row-icon purple">${icon("eye", 19, 1.9)}</div>
            <div class="row-main"><div class="row-title">外观模式</div><div class="row-sub">浅色 / 深色 / 跟随系统，各自适配文字与玻璃对比度</div></div>
          </div>
          ${seg("mode", p.mode, [{ v: "light", l: "浅色" }, { v: "dark", l: "深色" }, { v: "system", l: "跟随系统" }], { block: true })}
        </div>${DIV}
        ${navRow("image", "orange", "背景与壁纸", bgSummary, "open-settings-page", "background")}${DIV}
        ${navRow("sparkle", "blue", "液态玻璃", glassSummary, "open-settings-page", "glass")}`
      )
    )}
    ${section(
      "课表样式",
      card(
        navRow("palette", "pink", "课程颜色", `共 ${courses.length} 门课 · 已自定义 ${customCount} 门`, "open-settings-page", "courses") + DIV +
        navRow("layers", "blue", "卡片样式", cardSummary, "open-settings-page", "card") + DIV +
        navRow("calendar", "green", "显示范围", dispSummary, "open-settings-page", "display") + DIV +
        navRow("list", "orange", "卡片显示字段", `名称${p.fields.room ? " · 教室" : ""}${p.fields.teacher ? " · 教师" : ""}${p.fields.progress ? " · 课时" : ""}`, "open-settings-page", "fields") + DIV +
        navRow("type", "purple", "字体与字号", `全局 ${Math.round(p.font.scale * 100)}% · 卡片 ${Math.round(p.font.cardScale * 100)}% · 字重 ${p.font.weight}`, "open-settings-page", "font") + DIV +
        navRow("grid", "gray", "网格与空课", `空课透明 · 网格线${p.grid.lines ? "开" : "关"}`, "open-settings-page", "grid")
      )
    )}
    ${section(
      "交互",
      card(
        navRow("motion", "blue", "动画与触感", animSummary, "open-settings-page", "anim") + DIV +
        navRow("bell", "amber", "课前提醒", p.remind.enabled ? `提前 ${p.remind.ahead} 分钟 · 免打扰 ${p.remind.dndStart}–${p.remind.dndEnd}` : "已关闭", "open-settings-page", "remind")
      )
    )}
    ${section(
      "数据与学期",
      card(
        navRow("export", "green", "备份与导入导出", "导出 / 导入主题色、课程颜色、玻璃与背景配置", "open-settings-page", "backup") + DIV +
        navRow("calendar", "blue", "学期与校历", `校历来源：${esc(ctx.calendarSourceInfo().badge)}`, "open-settings-page", "calendar") + DIV +
        navRow("info", "gray", "关于", "本地课表 · 无需登录", "open-settings-page", "about")
      )
    )}
    ${section(
      "操作",
      card(
        `<button type="button" class="list-row action-row" data-action="refresh">
          <div class="row-icon blue">${icon("refresh", 19, 2)}</div>
          <div class="row-main"><div class="row-title">手动刷新</div><div class="row-sub">${state.refreshing ? "正在读取课表…" : "重新读取本地课表文件"}</div></div>
          ${icon("chevronRight", 18, 2)}
        </button>${DIV}
        <button type="button" class="list-row action-row" data-action="clear-cache">
          <div class="row-icon gray">${icon("trash", 19, 1.9)}</div>
          <div class="row-main"><div class="row-title">清除缓存</div><div class="row-sub">仅清除本地课表缓存，不影响个性化</div></div>
          ${icon("chevronRight", 18, 2)}
        </button>`
      )
    )}
    <div class="settings-foot">本地课表 · 源数据来自应用内的 JSON 文件</div>
  </div>`;
}

// ------------------------------ 子页面 ------------------------------
export function settingsPageHtml(page, state, ctx) {
  switch (page) {
    case "background":
      return backgroundPage(state, ctx);
    case "glass":
      return glassPage(state, ctx);
    case "card":
      return cardPage(state, ctx);
    case "display":
      return displayPage(state, ctx);
    case "fields":
      return fieldsPage(state, ctx);
    case "font":
      return fontPage(state, ctx);
    case "anim":
      return animPage(state, ctx);
    case "remind":
      return remindPage(state, ctx);
    case "grid":
      return gridPage(state, ctx);
    case "courses":
      return coursesPage(state, ctx);
    case "backup":
      return backupPage(state, ctx);
    case "calendar":
      return calendarPage(state, ctx);
    case "about":
      return aboutPage(state, ctx);
    default:
      return settingsRootHtml(state, ctx);
  }
}

function backgroundPage(state) {
  const b = state.prefs.bg;
  const dark = state.resolvedMode === "dark";
  const solid = dark ? b.solidDark : b.solidLight;
  return `<div class="settings-page" data-page="background">
    ${section(
      "背景类型",
      card(
        `<div class="list-row column">
          <div class="row-main"><div class="row-title">背景来源</div><div class="row-sub">液态玻璃依靠背景层次呈现模糊与透光，渐变和壁纸效果更明显</div></div>
          ${seg("bg.type", b.type, [{ v: "gradient", l: "渐变" }, { v: "solid", l: "纯色" }, { v: "image", l: "图片壁纸" }], { block: true })}
        </div>${DIV}
        <div class="list-row column ${b.type === "gradient" ? "" : "is-muted"}">
          <div class="row-main"><div class="row-title">渐变风格</div><div class="row-sub">由主题色动态生成的多层径向渐变</div></div>
          ${seg("bg.gradient", b.gradient, [{ v: "aurora", l: "极光" }, { v: "sunrise", l: "暖阳" }, { v: "ocean", l: "海雾" }, { v: "mono", l: "单色" }], { block: true, disabled: b.type !== "gradient" })}
        </div>${DIV}
        <button type="button" class="list-row action-row ${b.type === "solid" ? "" : "is-muted"}" data-action="pick-bg-solid">
          <div class="row-icon orange">${icon("image", 19, 1.9)}</div>
          <div class="row-main"><div class="row-title">纯色背景色</div><div class="row-sub">当前为${dark ? "深色" : "浅色"}模式：<span class="mono">${solid}</span></div></div>
          <span class="theme-dot" style="background:${solid}"></span>
          ${icon("chevronRight", 18, 2)}
        </button>`
      )
    )}
    ${section(
      "图片壁纸",
      card(
        `<button type="button" class="list-row action-row" data-action="pick-wallpaper">
          <div class="row-icon purple">${icon("image", 19, 1.9)}</div>
          <div class="row-main"><div class="row-title">${b.image ? "更换壁纸" : "选择图片"}</div><div class="row-sub">仅保存在本机（压缩后存 Preferences），不上传任何服务器</div></div>
          ${icon("chevronRight", 18, 2)}
        </button>
        ${b.image ? `<div class="divider"></div><div class="wp-preview-wrap"><img class="wp-preview" src="${b.image}" alt="壁纸预览"><button type="button" class="pill-btn ghost" data-action="clear-wallpaper">移除壁纸</button></div>` : ""}
        <input type="file" id="wallpaperFile" accept="image/*" class="hidden-file">
        ${DIV}
        ${rangeRow("壁纸模糊", "模糊壁纸以突出前景内容", "bg.blur", { min: 0, max: 24, step: 1, value: b.blur, unit: " px", disabled: !b.image })}
        ${DIV}
        ${rangeRow("壁纸压暗 / 遮罩", "调整遮罩强度，保证卡片与文字可读", "bg.dim", { min: 0, max: 0.75, step: 0.05, value: b.dim, fmt: "pct" })}
        `
      )
    )}
    <div class="settings-foot">浅色模式使用白色遮罩，深色模式使用黑色压暗</div>
  </div>`;
}

function glassPage(state, ctx) {
  const g = state.prefs.glass;
  const eff = ctx.glassEff;
  const tier = eff.tier;
  const def = GLASS_TIERS[tier];
  const autoText =
    g.tier === "auto"
      ? `自动档当前解析为「${def.label}」：${ctx.env && ctx.env.reducedMotion ? "系统开启了减弱动态效果" : `${ctx.env && ctx.env.cores ? ctx.env.cores : "?"} 核 / ${ctx.env && ctx.env.mem ? ctx.env.mem : "?"}GB 内存`}${state.autoDropped ? "；检测到掉帧已自动降档" : ""}`
      : "";
  const flowDisabled = !eff.enabled || !def.flowAllowed;
  const refractDisabled = !eff.enabled || !def.refractAllowed;
  const tierItems = [
    { v: "auto", l: "自动" },
    { v: "low", l: "流畅" },
    { v: "balanced", l: "均衡" },
    { v: "ultra", l: "极致" },
  ];
  return `<div class="settings-page" data-page="glass">
    ${section(
      "液态玻璃",
      card(
        swRow("开启液态玻璃", "默认关闭。开启后作用于顶栏、周切换栏、弹窗、设置面板、悬浮按钮与课表课程卡片", "glass.enabled", g.enabled) + DIV +
        swRow("省电模式降级", "开启后强制使用流畅档（低模糊、无流动高光、无折射）", "glass.savePower", g.savePower, { disabled: !g.enabled }) + DIV +
        swRow("减弱动态效果", "关闭流动高光动画（系统“减弱动态效果”开启时也会自动生效）", "glass.reduceMotion", g.reduceMotion, { disabled: !g.enabled })
      )
    )}
    ${section(
      "性能档位",
      card(
        `<div class="list-row column">
          <div class="row-main"><div class="row-title">档位</div><div class="row-sub">${g.tier === "auto" ? esc(autoText) : def ? `模糊 ${def.blurMin}–${def.blurMax}px · 饱和 ${def.satMin}–${def.satMax}%${def.flowAllowed ? " · 可开流动高光" : ""}${def.refractAllowed ? " · 可开边缘折射" : ""}` : ""}</div></div>
          ${seg("glass.tier", g.tier, tierItems, { block: true, disabled: !g.enabled })}
        </div>${DIV}
        ${swRow("动态流动高光", def.flowAllowed ? "缓慢流动的液态高光层（6–12s 循环），会增加 GPU 负担" : "流畅档不支持，可切换到均衡 / 极致档", "glass.flow", eff.flow, { disabled: flowDisabled })}${DIV}
        ${swRow("边缘折射扭曲", "在描边高光上叠加轻微 SVG 位移折射，仅极致档可用，建议高性能设备开启", "glass.refract", eff.refract, { disabled: refractDisabled })}
        `
      )
    )}
    ${section(
      "玻璃参数（受档位限制）",
      card(
        rangeRow("模糊强度", `当前档位允许 ${def.blurMin}–${def.blurMax} px`, "glass.blur", { min: def.blurMin, max: def.blurMax, step: 1, value: eff.blur, unit: " px", disabled: !g.enabled }) + DIV +
        rangeRow("饱和度", `当前档位允许 ${def.satMin}–${def.satMax}%`, "glass.sat", { min: def.satMin, max: def.satMax, step: 5, value: eff.sat, unit: "%", disabled: !g.enabled }) + DIV +
        rangeRow("玻璃透明度", "玻璃底色不透明度系数（0.5×–1.3×），越高越实、越低越通透", "glass.opacity", { min: 0.5, max: 1.3, step: 0.05, value: g.opacity, fmt: "x", disabled: !g.enabled })
      )
    )}
    ${section(
      "预览",
      `<div class="glass-stage">
        <div class="glass-stage-bg"></div>
        <div class="lg glass-preview">
          <div class="gp-row"><span class="gp-logo">${icon("calendar", 15, 2)}</span><span class="gp-title">第 15 周</span><span class="gp-pill">本周</span></div>
          <div class="gp-sub">液态玻璃预览 · ${GLASS_TIERS[tier].label}档 · 文字对比度自适应</div>
          <div class="gp-actions"><span class="gp-btn">${icon("refresh", 14, 2)}</span><span class="gp-btn primary">${icon("settings", 14, 2)}</span></div>
        </div>
      </div>
      <div class="card list-card">
        <button type="button" class="list-row action-row" data-action="reset-glass-tier">
          <div class="row-icon blue">${icon("refresh", 19, 2)}</div>
          <div class="row-main"><div class="row-title">重置为当前档位默认参数</div><div class="row-sub">模糊 ${def.blurDef}px · 饱和 ${def.satDef}% · 透明度 1×</div></div>
          ${icon("chevronRight", 18, 2)}
        </button>
      </div>`
    )}
    <div class="settings-foot">极致档可能增加功耗与发热，低端设备建议使用流畅档或自动档；检测到连续掉帧时自动档会自动降档并提示。</div>
  </div>`;
}

function cardPage(state) {
  const c = state.prefs.card;
  return `<div class="settings-page" data-page="card">
    ${section(
      "样式",
      card(
        `<div class="list-row column">
          <div class="row-main"><div class="row-title">填充样式</div><div class="row-sub">开启液态玻璃后卡片额外呈现半透明模糊质感；关闭时按此样式实体填充</div></div>
          ${seg("card.style", c.style, [{ v: "soft", l: "柔和填充" }, { v: "solid", l: "纯色" }, { v: "bar", l: "左侧色条" }], { block: true })}
        </div>${DIV}
        <div class="list-row column">
          <div class="row-main"><div class="row-title">卡片密度</div><div class="row-sub">每大节（2 小节）的行高与文字行数自适应</div></div>
          ${seg("card.density", c.density, [{ v: "compact", l: "紧凑" }, { v: "standard", l: "标准" }, { v: "loose", l: "宽松" }], { block: true })}
        </div>${DIV}
        ${swRow("圆角开关", "默认开启。关闭后课程卡片强制直角 0px；仅作用于课表课程卡片，不影响弹窗/设置等容器", "card.radiusEnabled", c.radiusEnabled)}${DIV}
        ${rangeRow("圆角大小", `默认 8px；当前${c.radiusEnabled ? "生效" : "已关闭（强制 0px）"}`, "card.radius", { min: 8, max: 24, step: 1, value: c.radius, unit: " px", disabled: !c.radiusEnabled })}${DIV}
        ${rangeRow("卡片透明度", "底部填充的不透明度，越低越能透出背景", "card.opacity", { min: 0.55, max: 1, step: 0.05, value: c.opacity, fmt: "pct" })}${DIV}
        ${swRow("显示卡片边框", "为每张卡片增加 1px 细描边", "card.border", c.border)}
        `
      )
    )}
    ${section("预览", `<div class="card-preview-stage"><div class="tt-card cp-card" style="--c-bar:#2F7CF6;--c-tint:rgba(47,124,246,.115);--c-solid:#E3ECFE">
      <span class="tt-card-bar"></span>
      <span class="tt-card-name">示例课程 A</span>
      <span class="tt-card-room">示例教室 A</span>
    </div></div>`)}
  </div>`;
}

function displayPage(state) {
  const d = state.prefs.display;
  return `<div class="settings-page" data-page="display">
    ${section(
      "课表范围",
      card(
        swRow("显示当前时间线", "高亮今天的当前大节（节次轴、当前行与进行中的课程）", "display.nowLine", d.nowLine) + DIV +
        swRow("悬浮“回到本周”按钮", "查看非本周课表时在右下角显示悬浮按钮", "display.fab", d.fab)
      )
    )}
    ${section(
      "非本周课程",
      card(
        `<div class="list-row column">
          <div class="row-main"><div class="row-title">其他周次的课程</div><div class="row-sub">当前查看第 X 周时，学期内其他周才上的课如何处理</div></div>
          ${seg("display.otherWeek", d.otherWeek, [{ v: "hide", l: "隐藏" }, { v: "mute", l: "弱化显示" }], { block: true })}
        </div>
        <div class="list-row"><div class="row-main"><div class="row-sub">弱化显示：以半透明“幽灵卡”出现在空白格，仅作提示、不可点击；与本周课程同格时以本周为准。</div></div></div>`
      )
    )}
  </div>`;
}

function fieldsPage(state) {
  const f = state.prefs.fields;
  return `<div class="settings-page" data-page="fields">
    ${section(
      "卡片显示内容",
      card(
        swRow("课程名称", "必填项；完整显示，最多 3 行，超出省略号", "fields.name", true, { disabled: true }) + DIV +
        swRow("教室", "不含校区前缀（校区仅在详情弹窗显示）", "fields.room", f.room) + DIV +
        swRow("教师", "在卡片底部显示教师姓名（单行）", "fields.teacher", f.teacher) + DIV +
        swRow("课时进度", "显示 当前节次/总节次，如 8/24", "fields.progress", f.progress)
      )
    )}
    ${section(
      "最大行数",
      card(
        rangeRow("课程名最多行数", "1–3 行，超出显示省略号", "fields.nameLines", { min: 1, max: 3, step: 1, value: f.nameLines, fmt: "int", disabled: !f.name }) + DIV +
        rangeRow("教室最多行数", "1–2 行，超出显示省略号", "fields.roomLines", { min: 1, max: 2, step: 1, value: f.roomLines, fmt: "int", disabled: !f.room })
      )
    )}
    <div class="settings-foot">卡片行高会随字号、行数与字段数量自动增高，避免文字截断第一行或溢出重叠。</div>
  </div>`;
}

function fontPage(state) {
  const f = state.prefs.font;
  return `<div class="settings-page" data-page="font">
    ${section(
      "字号",
      card(
        rangeRow("全局字号缩放", "影响标题、按钮、设置项与提示文字", "font.scale", { min: 0.85, max: 1.2, step: 0.05, value: f.scale, fmt: "pct" }) + DIV +
        rangeRow("课程卡片文字缩放", "只影响课表网格中的课程卡片", "font.cardScale", { min: 0.85, max: 1.25, step: 0.05, value: f.cardScale, fmt: "pct" })
      )
    )}
    ${section(
      "字重",
      card(
        `<div class="list-row column">
          <div class="row-main"><div class="row-title">课程名字重</div><div class="row-sub">教室与辅助文字使用固定较轻字重</div></div>
          ${seg("font.weight", f.weight, [{ v: 400, l: "常规" }, { v: 500, l: "中等" }, { v: 600, l: "半粗" }, { v: 700, l: "粗体" }], { block: true })}
        </div>`
      )
    )}
    ${section("预览", `<div class="card-preview-stage"><div class="tt-card cp-card tt-card-demo" style="--c-bar:#34C759;--c-tint:rgba(52,199,89,.115);--c-solid:#E4F5E8">
      <span class="tt-card-bar"></span>
      <span class="tt-card-name">示例课程 B</span>
      <span class="tt-card-room">示例教室 B</span>
    </div></div>`)}
  </div>`;
}

function animPage(state) {
  const a = state.prefs.anim;
  return `<div class="settings-page" data-page="anim">
    ${section(
      "周切换动画",
      card(
        swRow("弹簧回弹动画", "左右拖动跟手，松手按速度与距离切换或回弹；边界处橡皮筋阻尼回弹", "anim.spring", a.spring) + DIV +
        `<div class="list-row column ${a.spring ? "" : "is-muted"}">
          <div class="row-main"><div class="row-title">回弹强度</div><div class="row-sub">轻：几乎不回弹 · 标准：适中回弹 · 强：明显回弹</div></div>
          ${seg("anim.strength", a.strength, [{ v: "soft", l: "轻" }, { v: "standard", l: "标准" }, { v: "strong", l: "强" }], { block: true, disabled: !a.spring })}
        </div>`
      )
    )}
    ${section(
      "触感与反馈",
      card(
        swRow("触感反馈", "切换周、打开详情等操作时轻微振动（需设备支持）", "anim.haptics", a.haptics) + DIV +
        swRow("卡片按压反馈", "按下课程卡片时轻微缩放", "anim.press", a.press)
      )
    )}
  </div>`;
}

function remindPage(state) {
  const r = state.prefs.remind;
  return `<div class="settings-page" data-page="remind">
    ${section(
      "课前提醒",
      card(
        swRow("开启课前提醒", "在课程开始前若干分钟，于应用内顶部横幅与轻提示提醒", "remind.enabled", r.enabled) + DIV +
        `<div class="list-row column ${r.enabled ? "" : "is-muted"}">
          <div class="row-main"><div class="row-title">提前时间</div><div class="row-sub">在课程开始前多久提醒</div></div>
          ${seg("remind.ahead", r.ahead, [{ v: 5, l: "5 分钟" }, { v: 10, l: "10 分钟" }, { v: 15, l: "15 分钟" }, { v: 30, l: "30 分钟" }], { block: true, disabled: !r.enabled })}
        </div>`
      )
    )}
    ${section(
      "免打扰时段",
      card(
        `<div class="list-row time-row ${r.enabled ? "" : "is-muted"}">
          <div class="row-main"><div class="row-title">开始</div><div class="row-sub">该时段内不提醒（跨越零点自动识别）</div></div>
          <input type="time" class="time-input" id="remindDndStart" value="${esc(r.dndStart)}" ${r.enabled ? "" : "disabled"}>
        </div>${DIV}
        <div class="list-row time-row ${r.enabled ? "" : "is-muted"}">
          <div class="row-main"><div class="row-title">结束</div><div class="row-sub">到此后恢复提醒</div></div>
          <input type="time" class="time-input" id="remindDndEnd" value="${esc(r.dndEnd)}" ${r.enabled ? "" : "disabled"}>
        </div>`
      )
    )}
    <div class="settings-foot">提醒为应用内提醒（打开应用时由前台计时器触发），不申请通知权限、不常驻后台。</div>
  </div>`;
}

function gridPage(state) {
  const g = state.prefs.grid;
  return `<div class="settings-page" data-page="grid">
    ${section(
      "空课区域",
      card(
        `<div class="list-row"><div class="row-main"><div class="row-title">空课完全透明</div><div class="row-sub">无课格不填充任何灰 / 暗色块，直接与页面背景（含壁纸）融合，只保留可选网格参考线</div></div></div>${DIV}
        ${swRow("显示极淡网格线", "为每个空课格绘制极淡的圆角细线，便于对齐行列", "grid.lines", g.lines)}${DIV}
        ${rangeRow("网格线强度", "仅调整参考线透明度，不改变空课透明底色", "grid.lineOpacity", { min: 0.1, max: 1, step: 0.05, value: g.lineOpacity, fmt: "pct", disabled: !g.lines })}`
      )
    )}
    ${section("预览", `<div class="grid-preview"><div class="gp-cell"></div><div class="gp-cell has"></div><div class="gp-cell"></div><div class="gp-cell"></div></div>`)}
  </div>`;
}

export function courseList(cache) {
  const out = [];
  const seen = new Set();
  for (const c of (cache && cache.courses) || []) {
    const k = courseKey(c);
    if (seen.has(k)) continue;
    seen.add(k);
    out.push({ key: k, name: String(c.course_name || ""), teacher: String(c.teacher || ""), course: c });
  }
  out.sort((a, b) => a.name.localeCompare(b.name, "zh-CN") || a.teacher.localeCompare(b.teacher, "zh-CN"));
  return out;
}

function coursesPage(state, ctx) {
  const list = courseList(state.cache);
  const hues = buildDefaultHues(list.map((x) => x.key));
  const custom = state.courseColors || {};
  const mode = state.resolvedMode;
  const customCount = list.filter((x) => custom[x.key]).length;
  const rows = list
    .map((x) => {
      const defHex = courseHex(x.key, {}, hues);
      const curHex = courseHex(x.key, custom, hues);
      const isCustom = !!custom[x.key];
      return `<button type="button" class="list-row action-row course-row" data-action="pick-course" data-key="${esc(x.key)}">
        <span class="course-row-main">
          <span class="row-title">${esc(x.name)}</span>
          <span class="row-sub">${esc(x.teacher || "教师未填写")}${isCustom ? ' · <b class="custom-tag">已自定义</b>' : ""}</span>
        </span>
        <span class="chip-pair">
          <span class="chip-item"><span class="chip-lab">默认</span><span class="course-chip" style="background:${defHex}"></span></span>
          <span class="chip-item"><span class="chip-lab">当前</span><span class="course-chip ${isCustom ? "is-custom" : ""}" style="background:${curHex}"></span></span>
        </span>
        ${icon("chevronRight", 18, 2)}
      </button>`;
    })
    .join(DIV);
  return `<div class="settings-page" data-page="courses">
    ${section(
      "本学期全部课程",
      `${list.length ? card(rows) : `<div class="card list-card"><div class="list-row"><div class="row-main"><div class="row-sub">暂无课程。读取本地课表文件后会在此显示。</div></div></div></div>`}`
    )}
    ${customCount ? `<button type="button" class="card-btn danger-ghost" data-action="reset-all-course-colors">${icon("refresh", 16, 2)} 恢复全部默认课程色</button>` : ""}
    <div class="settings-foot">共 ${list.length} 门课程，其中 ${customCount} 门自定义了颜色。默认颜色按课程键哈希打散后均匀分配色相（相邻课程间隔 360°/课程数，最多相差最远）；修改主题色不会改变任何课程颜色。</div>
  </div>`;
}

function backupPage(state, ctx) {
  const text = ctx.backupText();
  return `<div class="settings-page" data-page="backup">
    ${section(
      "导出",
      card(
        `<div class="list-row column">
          <div class="row-main"><div class="row-title">配置备份（JSON）</div><div class="row-sub">包含主题色、课程颜色、卡片 / 字体 / 动画 / 提醒 / 网格 / 背景 / 玻璃参数，不含课表数据</div></div>
          <textarea class="backup-text mono" id="backupOut" rows="7" readonly>${esc(text)}</textarea>
          <div class="backup-actions">
            <button type="button" class="pill-btn" data-action="copy-backup">${icon("copy", 15, 2)} 复制 JSON</button>
            <button type="button" class="pill-btn ghost" data-action="download-backup">${icon("export", 15, 2)} 保存为文件</button>
          </div>
        </div>`
      )
    )}
    ${section(
      "导入",
      card(
        `<div class="list-row column">
          <div class="row-main"><div class="row-title">粘贴备份文本或选择 .json 文件</div><div class="row-sub">导入会覆盖当前主题色、课程颜色与全部个性参数</div></div>
          <textarea class="backup-text mono" id="backupIn" rows="5" placeholder="在此粘贴备份 JSON…"></textarea>
          <div class="backup-actions">
            <button type="button" class="pill-btn ghost" data-action="pick-backup-file">${icon("folder", 15, 2)} 选择文件</button>
            <button type="button" class="pill-btn" data-action="import-backup">${icon("check", 15, 2)} 导入并应用</button>
          </div>
          <input type="file" id="backupFile" accept=".json,application/json,text/plain" class="hidden-file">
        </div>`
      )
    )}
    ${section(
      "重置",
      card(
        `<button type="button" class="list-row action-row danger" data-action="reset-personalization">
          <div class="row-icon red">${icon("trash", 19, 1.9)}</div>
          <div class="row-main"><div class="row-title">恢复默认个性设置</div><div class="row-sub">清空主题色、课程自定义颜色与所有个性化参数（不影响课表缓存）</div></div>
          ${icon("chevronRight", 18, 2)}
        </button>`
      )
    )}
  </div>`;
}

function calendarPage(state, ctx) {
  const cal = ctx.calendarSourceInfo();
  const start = ctx.semesterStart();
  const now = new Date();
  const curW = ctx.computeCurrentWeek(now);
  return `<div class="settings-page" data-page="calendar">
    ${section(
      "学期信息",
      card(
        `<div class="list-row">
          <div class="row-icon purple">${icon("book", 19, 1.9)}</div>
          <div class="row-main"><div class="row-title">当前学期</div><div class="row-sub">上次读取课表：${esc(state.cache ? ctx.fmtUpdated(state.cache.fetched_at) : "尚未读取")}</div></div>
          <span class="row-value">${esc(ctx.semesterLabel())}</span>
        </div>`
      )
    )}
    ${section(
      "校历校准（一周 = 周日 → 周六）",
      card(
        `<div class="list-row">
          <div class="row-icon green">${icon("calendar", 19, 1.9)}</div>
          <div class="row-main"><div class="row-title">校历来源</div><div class="row-sub">${esc(cal.desc)}</div></div>
          <span class="status-pill ${cal.cls}">${cal.badge}</span>
        </div>${DIV}
        <div class="list-row column">
          <div class="row-line">
            <div class="row-icon orange">${icon("calendar", 19, 1.9)}</div>
            <div class="row-main"><div class="row-title">第一周第一天</div><div class="row-sub">固定为周日；今天 ${fmtMonthDay(now)} ${WEEKDAY_NAMES[now.getDay()]}，按当前校历是第 ${curW} 周</div></div>
          </div>
          <input class="date-input" type="date" id="setSemesterStart" value="${esc(start)}">
        </div>${DIV}
        <div class="list-row column">
          <div class="row-line">
            <div class="row-icon blue">${icon("sparkle", 19, 1.9)}</div>
            <div class="row-main"><div class="row-title">按“当前是第几周”反推</div><div class="row-sub">第一周第一天 = 本周周日 −（周数 − 1）× 7 天</div></div>
          </div>
          <div class="calib-row">
            <div class="calib-input-wrap"><span>第</span><input class="calib-input" id="calibWeek" type="number" inputmode="numeric" min="1" max="30" step="1" placeholder="${curW}"><span>周</span></div>
            <button type="button" class="pill-btn" data-action="calibrate-week">反推并校准</button>
          </div>
          <div class="calib-preview" id="calibPreview">输入周数后显示反推结果</div>
        </div>`
      )
    )}
  </div>`;
}

function gestureDebugBlock() {
  let on = false;
  let summary = "";
  try {
    on = localStorage.getItem("local_timetable_gesture_debug") === "1" || window.__GESTURE_DEBUG__ === true;
    summary = typeof window.__gestureSummary === "function" ? window.__gestureSummary() : "";
  } catch (e) {
    on = false;
  }
  if (!on) return "";
  return `<div class="card about-card">
    <div class="about-line"><span>手势调试</span><span>已开启</span></div>
    <div class="about-line"><span>最近手势</span><code>${esc(summary || "暂无手势记录")}</code></div>
    <div class="about-note">连续点击左上角图标 5 次可关闭调试。调试日志仅在控制台输出，不影响正常使用。</div>
  </div>`;
}

function aboutPage(state) {
  return `<div class="settings-page" data-page="about">
    <div class="card about-card">
      <div class="about-brand">
        <div class="about-logo">${icon("calendar", 22, 2)}</div>
        <div>
          <div class="about-name">本地课表</div>
          <div class="about-desc">本地数据 · 无广告 · 无统计</div>
        </div>
      </div>
      <div class="about-line"><span>课表来源</span><span>${state.cache?.source === "demo" ? "内置示例" : "本地 schedule.json"}</span></div>
      <div class="about-line"><span>数据存储</span><span>当前设备</span></div>
      <div class="about-line"><span>外部依赖</span><span>无第三方 SDK 或 CDN</span></div>
      <div class="about-note">课表缓存与个性化设置不上传；应用内提醒仅在前台生效。</div>
    </div>${gestureDebugBlock()}
  </div>`;
}

export function cardStyleLabel(v) {
  return v === "solid" ? "纯色" : v === "bar" ? "左侧色条" : "柔和填充";
}
export function densityLabel(v) {
  return v === "compact" ? "紧凑" : v === "loose" ? "宽松" : "标准";
}
export function strengthLabel(v) {
  return v === "soft" ? "轻" : v === "strong" ? "强" : "标准";
}
