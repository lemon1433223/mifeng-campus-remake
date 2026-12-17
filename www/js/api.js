// 同源读取静态课表；Android 版由内置 WebView 资源提供同一文件。
import { defaultSemester } from "./store.js";
import { fmtYMD, parseYMD, sundayOf } from "./week.js";

const SCHEDULE_URL = new URL("../schedule.json", import.meta.url);
const intBetween = (n, min, max) => Number.isInteger(n) && n >= min && n <= max;

function optionalText(value, field) {
  if (value == null || value === "") return null;
  if (typeof value !== "string" || value.length > 160) throw new Error(`${field}必须是长度不超过 160 的文本`);
  return value.trim() || null;
}

function normalizeCourse(course, index) {
  const n = index + 1;
  if (!course || typeof course !== "object" || Array.isArray(course)) throw new Error(`第 ${n} 条课程必须是对象`);
  const name = optionalText(course.course_name, `第 ${n} 条课程名称`);
  if (!name) throw new Error(`第 ${n} 条课程缺少名称`);
  const { weekday, start_period, end_period = start_period, weeks_list } = course;
  if (!intBetween(weekday, 1, 7)) throw new Error(`第 ${n} 条课程的星期必须在 1–7 之间`);
  if (!intBetween(start_period, 1, 16) || !intBetween(end_period, start_period, 16)) {
    throw new Error(`第 ${n} 条课程的节次必须在 1–16 之间，且结束节不早于起始节`);
  }
  if (!Array.isArray(weeks_list) || !weeks_list.length || weeks_list.length > 30 || !weeks_list.every((w) => intBetween(w, 1, 30))) {
    throw new Error(`第 ${n} 条课程需要填写 1–30 之间的周次列表`);
  }
  const weeks = [...new Set(weeks_list)].sort((a, b) => a - b);
  return {
    course_name: name,
    weekday, start_period, end_period,
    periods: start_period === end_period ? `第 ${start_period} 节` : `${start_period}–${end_period} 节`,
    weeks_list: weeks,
    weeks: `${weeks.join("、")} 周`,
    classroom: optionalText(course.classroom, `第 ${n} 条课程教室`),
    teacher: optionalText(course.teacher, `第 ${n} 条课程教师`),
  };
}

export function normalizeSchedule(data, now = new Date()) {
  if (!data || !Array.isArray(data.courses) || data.courses.length > 1000) {
    throw new Error("课表需包含 courses 数组，最多 1000 条课程");
  }
  const semester = data.semester ?? defaultSemester(now);
  const match = typeof semester === "string" && /^(\d{4})-(\d{4})-[12]$/.exec(semester);
  if (!match || Number(match[2]) !== Number(match[1]) + 1) throw new Error("学期应为 YYYY-YYYY-1 或 YYYY-YYYY-2，两个年份须相邻");
  let startDate = data.semester_start ?? null;
  if (startDate !== null) {
    const parsed = typeof startDate === "string" ? parseYMD(startDate) : null;
    if (!parsed || fmtYMD(parsed) !== startDate || parsed.getDay() !== 0) throw new Error("semester_start 须为周日，格式为 YYYY-MM-DD");
  } else if (data.demo === true) {
    startDate = fmtYMD(sundayOf(now));
  }
  return {
    courses: data.courses.map(normalizeCourse),
    semester,
    fetched_at: Math.floor(now.getTime() / 1000),
    source: data.demo === true ? "demo" : "local",
    calibration: startDate ? { startDate } : null,
  };
}

export async function fetchSchedule() {
  let response;
  try {
    response = await fetch(SCHEDULE_URL, { mode: "same-origin", credentials: "omit", redirect: "error", cache: "no-store" });
  } catch {
    throw new Error("无法读取本地课表文件；浏览器预览请通过本地 HTTP 服务打开");
  }
  if (!response.ok) throw new Error("找不到可读取的本地课表文件");
  let data;
  try {
    data = await response.json();
  } catch {
    throw new Error("课表文件不是有效的 JSON");
  }
  return normalizeSchedule(data);
}
