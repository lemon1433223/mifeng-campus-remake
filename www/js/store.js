// 设置与课表缓存保存在当前设备，不使用账户或云端存储。

import { storage } from "./platform.js";
import { defaultSemesterStartFor, parseYMD, fmtYMD } from "./week.js";

const KEYS = {
  settings: "local_timetable_settings",
  cache: "local_timetable_cache",
  lastRefresh: "local_timetable_last_refresh",
};

export function defaultSemester(now = new Date()) {
  const y = now.getFullYear();
  const m = now.getMonth() + 1;
  if (m >= 8) return `${y}-${y + 1}-1`;
  if (m === 1) return `${y - 1}-${y}-1`;
  return `${y - 1}-${y}-2`;
}

export function defaultSemesterStart(semester) {
  return defaultSemesterStartFor(semester || defaultSemester());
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

async function setJSON(key, value) {
  await storage.set(key, JSON.stringify(value));
}

export async function loadSettings() {
  const saved = await getJSON(KEYS.settings, {});
  const s = saved && typeof saved === "object" ? saved : {};
  const semester = typeof s.semester === "string" && /^\d{4}-\d{4}-[12]$/.test(s.semester) ? s.semester : defaultSemester();
  const parsed = parseYMD(s.semester_start);
  const hasStart = parsed && fmtYMD(parsed) === s.semester_start && parsed.getDay() === 0;
  const source = hasStart && (s.start_source === "manual" || s.start_source === "semester") ? s.start_source : "default";
  return {
    semester,
    semester_start: source === "default" ? defaultSemesterStart(semester) : s.semester_start,
    start_source: source,
  };
}

export async function saveSettings(settings) {
  await setJSON(KEYS.settings, settings);
}

export async function loadCache() {
  const c = await getJSON(KEYS.cache, null);
  if (c && typeof c === "object" && Array.isArray(c.courses)) return c;
  return null;
}

export async function saveCache(cache) {
  await setJSON(KEYS.cache, cache);
}

export async function clearCache() {
  await storage.remove(KEYS.cache);
}

export async function loadLastRefresh() {
  try {
    const raw = await storage.get(KEYS.lastRefresh);
    const n = Number(raw);
    return Number.isFinite(n) ? n : 0;
  } catch (e) {
    return 0;
  }
}

export async function saveLastRefresh(ts) {
  await storage.set(KEYS.lastRefresh, String(ts));
}
