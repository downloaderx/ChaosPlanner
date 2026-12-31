import { useEffect, useId, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { Check, ChevronLeft, ChevronRight, Clock, X } from "lucide-react";
import { calendarDate, formatDay, progressDay, stateLabel } from "./goalProgress";
import { useGoalCounts } from "./useGoalHistory";

const Mark=({state})=>state==="met"?<Check size={13}/>:state==="missed"?<X size={13}/>:state==="progress"?<Clock size={13}/>:state==="unknown"?null:<span>·</span>;

export default function GoalCalendar({user,items,history,timezone,today,ready,onClose}) {
  const [month,setMonth]=useState(today.slice(0,7));
  const [selected,setSelected]=useState(today);
  const [year,number]=month.split("-").map(Number);
  const lastDay=new Date(Date.UTC(year,number,0)).getUTCDate();
  const first=`${month}-01`,last=`${month}-${String(lastDay).padStart(2,"0")}`;
  const data=useGoalCounts(user,items,timezone,first,last,ready);
  const dialogRef=useRef(null),titleId=useId();
  useEffect(()=>{
    const previous=document.activeElement,overflow=document.body.style.overflow;
    document.body.style.overflow="hidden";
    dialogRef.current?.querySelector("button")?.focus();
    function keydown(event){
      if(event.key==="Escape"){event.preventDefault();event.stopPropagation();onClose();return;}
      if(event.key!=="Tab")return;
      const controls=[...dialogRef.current.querySelectorAll('button:not(:disabled), select:not(:disabled), input:not(:disabled), [tabindex="0"]')].filter(el=>el.getClientRects().length);
      const first=controls[0],last=controls.at(-1);
      if(event.shiftKey&&document.activeElement===first){event.preventDefault();last?.focus();}
      else if(!event.shiftKey&&document.activeElement===last){event.preventDefault();first?.focus();}
    }
    document.addEventListener("keydown",keydown,true);
    return()=>{document.body.style.overflow=overflow;document.removeEventListener("keydown",keydown,true);if(previous?.isConnected)previous.focus({preventScroll:true});};
  },[onClose]);
  const offset=(calendarDate(first).getUTCDay()+6)%7;
  const cells=Array.from({length:Math.ceil((offset+lastDay)/7)*7},(_,index)=>{
    const day=index-offset+1;
    return day<1||day>lastDay?null:progressDay(`${month}-${String(day).padStart(2,"0")}`,history,data.counts,today);
  });
  const detail=selected.startsWith(month)?progressDay(selected,history,data.counts,today):null;
  const changeMonth=(value)=>{setMonth(value);setSelected("");};
  const move=(delta)=>{const date=calendarDate(first);date.setUTCMonth(date.getUTCMonth()+delta);changeMonth(date.toISOString().slice(0,7));};
  const years=Array.from({length:Number(today.slice(0,4))+11-1900},(_,i)=>1900+i);
  return createPortal(
    <div className="goal-calendar-backdrop" onPointerDown={event=>{if(event.target===event.currentTarget)onClose();}}>
      <section ref={dialogRef} className="goal-calendar-dialog" role="dialog" aria-modal="true" aria-labelledby={titleId}>
        <header className="goal-calendar-header"><div><h2 id={titleId}>Goal calendar</h2><p>Daily targets and completed tasks · {timezone}</p></div><button type="button" onClick={onClose} aria-label="Close goal calendar"><X size={18}/></button></header>
        <div className="goal-calendar-body">
          <div className="goal-calendar-navigation">
            <button type="button" onClick={()=>move(-1)} disabled={year<=1900&&number===1} aria-label="Previous month"><ChevronLeft size={18}/></button>
            <label><span className="sr-only">Calendar month</span><select aria-label="Calendar month" value={number} onChange={event=>changeMonth(`${year}-${String(event.target.value).padStart(2,"0")}`)}>{Array.from({length:12},(_,i)=><option key={i} value={i+1}>{formatDay(`2024-${String(i+1).padStart(2,"0")}-01`,{month:"long"})}</option>)}</select></label>
            <label><span className="sr-only">Calendar year</span><select aria-label="Calendar year" value={year} onChange={event=>changeMonth(`${event.target.value}-${String(number).padStart(2,"0")}`)}>{years.map(value=><option key={value} value={value}>{value}</option>)}</select></label>
            <button type="button" onClick={()=>move(1)} disabled={year>=years.at(-1)&&number===12} aria-label="Next month"><ChevronRight size={18}/></button>
          </div>
          <button className="goal-calendar-this-month" type="button" onClick={()=>{setMonth(today.slice(0,7));setSelected(today);}}>This month</button>
          {data.status==="loading"&&<p className="weekly-goal-note" role="status">Loading month…</p>}
          <table className="goal-calendar-table" aria-label={formatDay(first,{month:"long",year:"numeric"})}>
            <thead><tr>{Array.from({length:7},(_,i)=><th key={i} scope="col">{formatDay(`2024-01-0${i+1}`,{weekday:"short"})}</th>)}</tr></thead>
            <tbody>{Array.from({length:cells.length/7},(_,row)=><tr key={row}>{cells.slice(row*7,row*7+7).map((day,index)=><td key={day?.day||`empty-${index}`}>{day&&<button type="button" className={`goal-calendar-day is-${day.state}${day.day===today?" is-today":""}`} aria-pressed={selected===day.day} disabled={day.state==="future"} onClick={()=>setSelected(day.day)} aria-label={`${formatDay(day.day,{year:"numeric",month:"long",day:"numeric"})}: ${stateLabel(day.state)}, ${data.counts?day.count:"unknown"} completed, ${day.goal===null?"target not recorded":`goal ${day.goal}`}`}>
              <span>{Number(day.day.slice(-2))}</span><span className="goal-calendar-symbol" aria-hidden="true">{day.state==="future"?<Mark state={day.state}/>:day.goal!==null?`${data.counts?day.count:"—"}/${day.goal}`:data.counts?day.count:"—"}</span>
            </button>}</td>)}</tr>)}</tbody>
          </table>
          <div className="goal-calendar-legend">{["met","missed","progress","unknown"].map(state=><span key={state} className={`is-${state}`}><Mark state={state}/>{state==="unknown"?"No saved target: counts only":stateLabel(state)}</span>)}</div>
          <div className="goal-calendar-detail" role="status">{detail?<><strong>{formatDay(detail.day,{weekday:"long",day:"numeric",month:"long",year:"numeric"})}</strong><p>{data.counts?`${detail.count} completed tasks`:"Progress unavailable"}{detail.goal!==null?` · Goal: ${detail.goal}`:""}</p>{detail.goal!==null&&data.counts&&<p>{stateLabel(detail.state)}</p>}</>:"Select a day to see its target and completed tasks."}</div>
          <p className="weekly-goal-note">A saved target applies until the next change, including days when the app was closed. Days without a saved target show completed-task counts only. Future days are not marked as missed.</p>
          {data.status==="offline"&&<p className="weekly-goal-note" role="alert">Sync unavailable — cached counts may be out of date.</p>}
        </div>
      </section>
    </div>,document.body
  );
}
