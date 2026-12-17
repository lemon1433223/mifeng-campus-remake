// 校历周次与日期计算：一周固定为【周日 → 周六】，全部使用本地时区（不使用 UTC / toISOString）

export const WEEKDAY_NAMES = ["周日", "周一", "周二", "周三", "周四", "周五", "周六"];
export const WEEKDAY_SHORT = ["日", "一", "二", "三", "四", "五", "六"];

// 文件数据的 weekday：1=周一 … 7=周日；界面列：0=周日 … 6=周六。
export function colOfWeekday(weekday) {
  const n = Number(weekday);
  if (!Number.isFinite(n)) return 0;
  const w = ((Math.trunc(n) % 7) + 7) % 7; // 1→1 2→2 … 6→6 7→0
  return w;
}

export function weekdayOfDate(d) {
  return new Date(d.getFullYear(), d.getMonth(), d.getDate()).getDay(); // 0=周日 … 6=周六
}

function pad2(n) {
  return String(n).padStart(2, "0");
}

/** 本地时区的 YYYY-MM-DD（禁止 toISOString，避免 UTC 导致差一天） */
export function fmtYMD(d) {
  return `${d.getFullYear()}-${pad2(d.getMonth() + 1)}-${pad2(d.getDate())}`;
}

/** 解析 YYYY-MM-DD 为本地时区零点 */
export function parseYMD(str) {
  const m = /^(\d{4})-(\d{1,2})-(\d{1,2})/.exec(String(str || ""));
  if (!m) return null;
  const d = new Date(Number(m[1]), Number(m[2]) - 1, Number(m[3]));
  return Number.isNaN(d.getTime()) ? null : d;
}

export function startOfDay(d) {
  return new Date(d.getFullYear(), d.getMonth(), d.getDate());
}

export function addDays(d, n) {
  const x = new Date(d.getFullYear(), d.getMonth(), d.getDate());
  x.setDate(x.getDate() + n);
  return x;
}

/** 所在周的周日（周日=0 → 当天；周一=1 → 前一天 … 周六=6 → 前六天） */
export function sundayOf(d) {
  return addDays(d, -weekdayOfDate(d));
}

export function fmtMonthDay(d) {
  return `${d.getMonth() + 1}月${d.getDate()}日`;
}

export function fmtDotDate(d) {
  return `${d.getMonth() + 1}.${d.getDate()}`;
}

/** 未指定起始日时使用通用估算：秋季取 9 月 1 日起的首个周日，春季取 2 月 20 日所在周的周日。 */
export function defaultSemesterStartFor(semester, now = new Date()) {
  const m = /^(\d{4})-(\d{4})-([12])$/.exec(String(semester || ""));
  if (m && m[3] === "1") {
    const y = Number(m[1]);
    let d = new Date(y, 8, 1); // 9 月 1 日
    while (d.getDay() !== 0) d = addDays(d, 1);
    return fmtYMD(d);
  }
  if (m && m[3] === "2") {
    const y = Number(m[2]);
    let d = new Date(y, 1, 20);
    d = addDays(d, -d.getDay());
    return fmtYMD(d);
  }
  const y = now.getFullYear();
  let d;
  if (now.getMonth() + 1 >= 8) {
    d = new Date(y, 8, 1);
    while (d.getDay() !== 0) d = addDays(d, 1);
  } else if (now.getMonth() === 0) {
    d = new Date(y - 1, 8, 1);
    while (d.getDay() !== 0) d = addDays(d, 1);
  } else {
    d = new Date(y, 1, 20);
    d = addDays(d, -d.getDay());
  }
  return fmtYMD(d);
}

export const DEFAULT_SEMESTER_START = defaultSemesterStartFor();

/** week_start = semester_start + (week-1)*7 天；week_end = week_start + 6 天 */
export function weekStartOf(semesterStart, week) {
  const base = (typeof semesterStart === "string" ? parseYMD(semesterStart) : semesterStart) || parseYMD(DEFAULT_SEMESTER_START);
  return addDays(base, (Math.max(1, Number(week) || 1) - 1) * 7);
}

export function weekRangeOf(semesterStart, week) {
  const start = weekStartOf(semesterStart, week);
  const end = addDays(start, 6);
  const dates = [];
  for (let i = 0; i < 7; i++) dates.push(addDays(start, i));
  return {
    start,
    end,
    dates,
    start_text: fmtMonthDay(start),
    end_text: fmtMonthDay(end),
    text: `${fmtMonthDay(start)} - ${fmtMonthDay(end)}`,
    start_iso: fmtYMD(start),
    end_iso: fmtYMD(end),
  };
}

/** 今天属于第几周（周日起算），未开学/已放假时夹在 [1, maxWeek] */
export function weekNoOf(semesterStart, date = new Date(), maxWeek = 20) {
  const base = (typeof semesterStart === "string" ? parseYMD(semesterStart) : semesterStart) || parseYMD(DEFAULT_SEMESTER_START);
  const today = startOfDay(date);
  const days = Math.round((today - base) / 86400000);
  const w = Math.floor(days / 7) + 1;
  return Math.max(1, Math.min(w, Math.max(1, Number(maxWeek) || 20)));
}

/** 未夹取的原始周数（用于判断“尚未开学”等） */
export function rawWeekNoOf(semesterStart, date = new Date()) {
  const base = (typeof semesterStart === "string" ? parseYMD(semesterStart) : semesterStart) || parseYMD(DEFAULT_SEMESTER_START);
  const today = startOfDay(date);
  const days = Math.round((today - base) / 86400000);
  return Math.floor(days / 7) + 1;
}

/**
 * 由“当前是第 N 周”反推第一周第一天：
 *   week_start = today - today.getDay()（本周周日）
 *   semester_start = week_start - (N-1)*7
 */
export function inferSemesterStart(currentWeek, date = new Date()) {
  const wk = Math.trunc(Number(currentWeek));
  if (!Number.isFinite(wk) || wk < 1 || wk > 30) return null;
  return fmtYMD(addDays(sundayOf(date), -(wk - 1) * 7));
}

/** 大节（第几大节）映射：小节课次 1,2 → 1；3,4 → 2 … */
export function bigPeriodOf(period) {
  const p = Number(period);
  if (!Number.isFinite(p) || p < 1) return 1;
  return Math.floor((Math.trunc(p) - 1) / 2) + 1;
}

export const BIG_PERIOD_CN = ["一", "二", "三", "四", "五", "六", "七", "八"];
export const BIG_PERIOD_RANGE = ["1-2", "3-4", "5-6", "7-8", "9-10", "11-12", "13-14", "15-16"];

/** 某周的“今天”列索引（0=周日）；今天不在该周返回 -1 */
export function todayColInWeek(semesterStart, week, date = new Date()) {
  const r = weekRangeOf(semesterStart, week);
  const today = fmtYMD(date);
  for (let i = 0; i < 7; i++) {
    if (fmtYMD(r.dates[i]) === today) return i;
  }
  return -1;
}

/** 封面日期：如 “12月17日” / “12.17” */
export function courseDateOf(semesterStart, week, weekday) {
  const r = weekRangeOf(semesterStart, week);
  const col = colOfWeekday(weekday);
  const d = r.dates[col];
  return { date: d, weekdayName: WEEKDAY_NAMES[col], text: `${WEEKDAY_NAMES[col]} ${fmtMonthDay(d)}`, dot: fmtDotDate(d) };
}
