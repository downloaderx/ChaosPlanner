import { useEffect, useState } from "react";
import { Check, Minus } from "lucide-react";
import "./weekly-goal.css";

function localDay(date) {
  return `${date.getFullYear()}-${date.getMonth() + 1}-${date.getDate()}`;
}

export default function WeeklyGoalChart({ items, goal, loaded }) {
  const [now, setNow] = useState(() => new Date());
  const today = localDay(now);

  useEffect(() => {
    const refresh = () => setNow(new Date());
    const midnight = new Date();
    midnight.setHours(24, 0, 1, 0);
    const timer = setTimeout(refresh, midnight.getTime() - Date.now());
    window.addEventListener("focus", refresh);
    return () => { clearTimeout(timer); window.removeEventListener("focus", refresh); };
  }, [today]);

  const target = Math.max(1, Number(goal) || 1);
  const counts = new Map();
  for (const item of items) {
    if (item.column !== "log" || item.deletedAt || !item.finishedAt) continue;
    const date = new Date(item.finishedAt);
    if (!Number.isFinite(date.getTime())) continue;
    const key = localDay(date);
    counts.set(key, (counts.get(key) || 0) + 1);
  }
  const days = Array.from({ length: 7 }, (_, index) => {
    const date = new Date(now);
    date.setHours(12, 0, 0, 0);
    date.setDate(date.getDate() - 7 + index);
    const key = localDay(date);
    return { key, date, count: counts.get(key) || 0 };
  });
  const maximum = Math.max(target, ...days.map(day => day.count));
  const reached = days.filter(day => day.count >= target).length;
  const total = days.reduce((sum, day) => sum + day.count, 0);
  const shortDate = date => date.toLocaleDateString(undefined, { month: "short", day: "numeric" });

  return (
    <figure className="weekly-goal" aria-label="Previous 7 days completion chart">
      <figcaption className="weekly-goal-caption">
        <h4>Previous 7 days</h4>
        <span>{shortDate(days[0].date)} – {shortDate(days[6].date)}</span>
      </figcaption>
      {!loaded ? <p className="weekly-goal-note" role="status">Loading weekly progress…</p> : <>
        <p className="weekly-goal-summary"><strong>{reached}/7</strong> days reached this target <span>· {total} {total === 1 ? "task" : "tasks"}</span></p>
        <ol className="weekly-goal-bars">
          {days.map(day => {
            const met = day.count >= target;
            const label = `${day.date.toLocaleDateString(undefined, { weekday: "long", month: "short", day: "numeric", year: "numeric" })}: ${day.count} completed, current goal ${target}, ${met ? "goal reached" : "below goal"}`;
            return (
              <li key={day.key} className={met ? "weekly-goal-day is-met" : "weekly-goal-day"} aria-label={label} title={label}>
                <span className="weekly-goal-value" aria-hidden="true">{day.count}</span>
                <span className="weekly-goal-track" aria-hidden="true">
                  <span className="weekly-goal-bar" style={{ height: `${day.count / maximum * 100}%` }} />
                  <span className="weekly-goal-target" style={{ bottom: `min(${target / maximum * 100}%, calc(100% - 1px))` }} />
                </span>
                <span className="weekly-goal-weekday" aria-hidden="true">{day.date.toLocaleDateString(undefined, { weekday: "short" })}</span>
                <span className="weekly-goal-mark" aria-hidden="true">{met ? <Check size={13} /> : <Minus size={13} />}</span>
              </li>
            );
          })}
        </ol>
        <div className="weekly-goal-legend" aria-hidden="true"><span><Check size={12} /> Target reached</span><span><i /> Current target: {target}/day</span></div>
        <p className="weekly-goal-note">Compared with your current goal. Past goal changes are not recorded.</p>
      </>}
    </figure>
  );
}
