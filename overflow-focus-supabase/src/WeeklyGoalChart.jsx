import { useCallback, useEffect, useState } from "react";
import { CalendarDays, Check, Minus } from "lucide-react";
import { dayKey, formatDay, progressDay, shiftDay, stateLabel } from "./goalProgress";
import { useGoalCounts, useGoalHistory } from "./useGoalHistory";
import GoalCalendar from "./GoalCalendar";
import "./weekly-goal.css";

export default function WeeklyGoalChart({ user, items, goal, loaded, resetToken = 0 }) {
  const [now,setNow]=useState(()=>new Date());
  const [calendarOpen,setCalendarOpen]=useState(false);
  useEffect(()=>{setCalendarOpen(false);},[resetToken]);
  const closeCalendar=useCallback(()=>setCalendarOpen(false),[]);
  const history=useGoalHistory(user,goal,loaded);
  const today=dayKey(now,history.timezone);
  const first=shiftDay(today,-7),last=shiftDay(today,-1);
  const progress=useGoalCounts(user,items,history.timezone,first,last,loaded&&history.status!=="loading");
  useEffect(()=>{
    const refresh=()=>setNow(new Date());
    const timer=setInterval(refresh,60000);window.addEventListener("focus",refresh);
    return()=>{clearInterval(timer);window.removeEventListener("focus",refresh);};
  },[]);
  const days=Array.from({length:7},(_,i)=>progressDay(shiftDay(first,i),history.history,progress.counts,today));
  const known=days.filter(day=>day.goal!==null&&progress.counts);
  const reached=days.filter(day=>day.state==="met").length;
  const maximum=Math.max(1,...days.map(day=>Math.max(day.count,day.goal||0)));
  const total=days.reduce((sum,day)=>sum+day.count,0);
  const ready=loaded&&history.status!=="loading"&&progress.status!=="loading";
  return (
    <figure className="weekly-goal" aria-label="Previous 7 days completion chart">
      <figcaption className="weekly-goal-caption"><h4>Previous 7 days</h4><span>{formatDay(first,{month:"short",day:"numeric"})} – {formatDay(last,{month:"short",day:"numeric"})}</span></figcaption>
      {!ready?<p className="weekly-goal-note" role="status">Loading weekly progress…</p>:<>
        <p className="weekly-goal-summary">{known.length>0&&<><strong>{reached}/{known.length}</strong> recorded days reached their goal · </>}<span>{progress.counts?`${total} completed ${total===1?"task":"tasks"}`:"Progress unavailable"}</span></p>
        <ol className="weekly-goal-bars">{days.map(day=>{
          const label=`${formatDay(day.day,{weekday:"long",month:"short",day:"numeric",year:"numeric"})}: ${progress.counts?day.count:"unknown"} completed, ${day.goal===null?"target not recorded":`goal ${day.goal}`}, ${stateLabel(day.state)}`;
          return <li key={day.day} className={`weekly-goal-day ${day.state==="met"?"is-met":""}`} aria-label={label} title={label}>
            <span className="weekly-goal-value" aria-hidden="true">{progress.counts?day.count:"—"}</span>
            <span className="weekly-goal-track" aria-hidden="true"><span className="weekly-goal-bar" style={{height:`${day.count/maximum*100}%`}}/>{day.goal!==null&&<span className="weekly-goal-target" style={{bottom:`min(${day.goal/maximum*100}%, calc(100% - 1px))`}}/>}</span>
            <span className="weekly-goal-weekday" aria-hidden="true">{formatDay(day.day,{weekday:"short"})}</span>
            <span className="weekly-goal-mark" aria-hidden="true">{day.state==="unknown"?null:day.state==="met"?<Check size={13}/>:<Minus size={13}/>}</span>
          </li>;
        })}</ol>
        <div className="weekly-goal-legend" aria-hidden="true"><span><Check size={12}/> Goal reached</span><span><i/> Goal saved for that day</span></div>
        <p className="weekly-goal-note">Uses each day’s recorded goal. Days without a saved target show completed-task counts only.</p>
      </>}
      <button type="button" className="goal-calendar-open" disabled={!ready} onClick={()=>setCalendarOpen(true)} aria-haspopup="dialog" aria-expanded={calendarOpen}><CalendarDays size={15}/> Open goal calendar</button>
      <p className="weekly-goal-note">{history.status==="loading"?"Loading goal history…":history.status==="storage-error"?"History could not be saved in this browser. Free some storage and try again.":history.status==="offline"||progress.status==="offline"?"Sync unavailable — cached data may be out of date.":user.isGuest?"History saved in this browser.":"History synced to your account."} · {history.timezone}</p>
      {calendarOpen&&<GoalCalendar user={user} items={items} history={history.history} timezone={history.timezone} today={today} ready={loaded&&history.status!=="loading"} onClose={closeCalendar}/>}
    </figure>
  );
}
