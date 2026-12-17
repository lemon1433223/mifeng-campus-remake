// 课时进度与课前提醒（纯函数，可单测）
// 课时口径：按“小节”累计。每周节数 = end_period - start_period + 1（如 3-4 节 = 2 节）
// 总节次 = 排课周数 × 每周节数；当前节次 = 按学期时间顺序累计到当前周、当前节的第几节

import { rawWeekNoOf, colOfWeekday } from "./week.js";

// 示例作息：小节编号对应 [起始分钟, 结束分钟]，分钟从当天 00:00 起算。
export const DEFAULT_PERIOD_TIMES = {
  1: [480, 525], 2: [535, 580], 3: [600, 645], 4: [655, 700],
  5: [840, 885], 6: [895, 940], 7: [960, 1005], 8: [1015, 1060],
  9: [1140, 1185], 10: [1195, 1240],
};

/** 当前“有效小节”：正在上的小节，或今天最近已开始的小节；8:00 前为 0 */
export function effectivePeriod(now = new Date(), times = DEFAULT_PERIOD_TIMES) {
  const mins = now.getHours() * 60 + now.getMinutes();
  let eff = 0;
  for (const key of Object.keys(times).map(Number).sort((a, b) => a - b)) {
    if (mins >= times[key][0]) eff = key;
    else break;
  }
  return eff;
}

export function courseProgress(course, semesterStart, now = new Date(), times = DEFAULT_PERIOD_TIMES) {
  const wl = Array.isArray(course && course.weeks_list) ? course.weeks_list.slice().sort((a, b) => a - b) : [];
  const sp = Number(course && course.start_period) || 0;
  const ep = Number(course && course.end_period) || sp;
  const span = Math.max(1, ep - sp + 1);
  const total = wl.length * span;
  const rawWeek = rawWeekNoOf(semesterStart, now);
  const eff = effectivePeriod(now, times);
  if (!wl.length || !sp) {
    return { current: 0, total, weeks: wl.length, span, week: rawWeek, period: eff, hasPlan: false };
  }
  const todayCol = now.getDay();
  const cCol = colOfWeekday(course.weekday);
  let current = 0;
  for (const w of wl) {
    if (w < rawWeek) {
      current += span;
      continue;
    }
    if (w === rawWeek) {
      if (todayCol > cCol) current += span;
      else if (todayCol === cCol) current += Math.max(0, Math.min(span, eff - sp + 1));
    }
    break;
  }
  current = Math.max(0, Math.min(current, total));
  return { current, total, weeks: wl.length, span, week: rawWeek, period: eff, hasPlan: true };
}

export function inDnd(mins, startStr, endStr) {
  const parse = (s) => {
    const m = /^(\d{1,2}):(\d{2})$/.exec(String(s || ""));
    if (!m) return NaN;
    return Number(m[1]) * 60 + Number(m[2]);
  };
  const a = parse(startStr);
  const b = parse(endStr);
  if (!Number.isFinite(a) || !Number.isFinite(b) || a === b) return false;
  if (a < b) return mins >= a && mins < b;
  return mins >= a || mins < b;
}

/** 今天即将开始的最近一门课（在 ahead 分钟内、且不在免打扰时段） */
export function dueReminder(courses, { week, date = new Date(), ahead = 15, dndStart = "23:00", dndEnd = "07:00", times = DEFAULT_PERIOD_TIMES } = {}) {
  const mins = date.getHours() * 60 + date.getMinutes();
  if (inDnd(mins, dndStart, dndEnd)) return null;
  const todayCol = date.getDay();
  let best = null;
  for (const c of courses || []) {
    if (colOfWeekday(c.weekday) !== todayCol) continue;
    const wl = Array.isArray(c.weeks_list) ? c.weeks_list : [];
    if (wl.length && week && !wl.includes(week)) continue;
    const t = times[c.start_period];
    if (!t) continue;
    const diff = t[0] - mins;
    if (diff > 0 && diff <= ahead) {
      if (!best || t[0] < best.startMins) best = { course: c, diff, startMins: t[0] };
    }
  }
  return best;
}
