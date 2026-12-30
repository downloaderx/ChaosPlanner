export const deviceTimezone = () => Intl.DateTimeFormat().resolvedOptions().timeZone || "UTC";
const dayFormatters = new Map();
export function dayKey(value = new Date(), timezone = deviceTimezone()) {
  const date = new Date(value);
  if (!Number.isFinite(date.getTime())) return "";
  if (!dayFormatters.has(timezone)) dayFormatters.set(timezone, new Intl.DateTimeFormat("en-US", { timeZone: timezone, year: "numeric", month: "2-digit", day: "2-digit" }));
  const parts = dayFormatters.get(timezone).formatToParts(date);
  const part = type => parts.find(item => item.type === type).value;
  return `${part("year")}-${part("month")}-${part("day")}`;
}
export const calendarDate = key => new Date(`${key}T12:00:00Z`);
export function shiftDay(key, offset) {
  const date = calendarDate(key);
  date.setUTCDate(date.getUTCDate() + offset);
  return date.toISOString().slice(0, 10);
}
export function goalForDay(history, day) {
  let goal = null;
  for (const row of history) { if (row.effective_on > day) break; goal = row.goal; }
  return goal;
}
export function progressDay(day, history, counts, today) {
  const goal = goalForDay(history, day);
  const count = counts?.[day] || 0;
  const state = day > today ? "future" : goal === null || !counts ? "unknown" : count >= goal ? "met" : day === today ? "progress" : "missed";
  return { day, goal, count, state };
}
export const stateLabel = state => ({ met: "Goal reached", missed: "Below goal", progress: "In progress", unknown: "No recorded goal or progress unavailable", future: "Future day" }[state]);
export const formatDay = (key, options = {}) => calendarDate(key).toLocaleDateString(undefined, { timeZone: "UTC", ...options });
