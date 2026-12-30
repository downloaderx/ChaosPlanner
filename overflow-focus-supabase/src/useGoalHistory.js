import { useEffect, useMemo, useState } from "react";
import { supabase } from "./supabaseClient";
import { dayKey, deviceTimezone } from "./goalProgress";

const read = (key, fallback) => { try { return JSON.parse(localStorage.getItem(key)) || fallback; } catch { return fallback; } };
const write = (key, value) => { try { localStorage.setItem(key, JSON.stringify(value)); return true; } catch { return false; } };
export async function goalRequest(query) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 15000);
  try { const result = await query.abortSignal(controller.signal); if (result.error) throw result.error; return result.data; }
  finally { clearTimeout(timer); }
}
function sanitize(value) {
  let timezone = value?.timezone || deviceTimezone();
  try { dayKey(new Date(), timezone); } catch { timezone = deviceTimezone(); }
  const history = (Array.isArray(value?.history) ? value.history : []).filter(row => row && typeof row === "object" && /^\d{4}-\d{2}-\d{2}$/.test(row.effective_on) && Number.isInteger(row.goal) && row.goal >= 1 && row.goal <= 20).sort((a,b) => a.effective_on.localeCompare(b.effective_on));
  return { timezone, history };
}

export function useGoalHistory(user, goal, ready) {
  const key = `daily-goal-history-${user.id}`;
  const [data, setData] = useState(() => sanitize(read(key, {})));
  const [status, setStatus] = useState("loading");
  useEffect(() => {
    let cancelled = false, running = false;
    const cached = sanitize(read(key, {}));
    setData(cached);
    if (!ready) return;
    async function refresh() {
      if (running || cancelled) return;
      running = true;
      try {
        if (user.isGuest) {
          const current = sanitize(read(key, {}));
          const today = dayKey(new Date(), current.timezone);
          if (current.history.at(-1)?.goal !== goal) {
            current.history = [...current.history.filter(row => row.effective_on !== today), { effective_on: today, goal }].sort((a,b) => a.effective_on.localeCompare(b.effective_on));
          }
          if (!cancelled) { const saved = write(key, current); setData(current); setStatus(saved ? "local" : "storage-error"); }
          return;
        }
        const settings = await goalRequest(supabase.rpc("ensure_daily_goal_history", { p_timezone: deviceTimezone() }));
        const history = [];
        for (let offset = 0; ; offset += 1000) {
          const rows = await goalRequest(supabase.from("daily_goal_history").select("effective_on,goal").eq("user_id",user.id).order("effective_on").range(offset, offset + 999));
          if (cancelled) return;
          history.push(...(rows || []));
          if (!rows || rows.length < 1000) break;
        }
        const next = sanitize({ timezone: settings.goal_timezone, history });
        if (!cancelled) { write(key,next); setData(next); setStatus("synced"); }
      } catch { if (!cancelled) setStatus("offline"); }
      finally { running = false; }
    }
    refresh();
    const timer = user.isGuest ? null : setInterval(refresh,30000);
    const visible = () => { if (document.visibilityState === "visible") refresh(); };
    window.addEventListener("focus",refresh); window.addEventListener("online",refresh); document.addEventListener("visibilitychange",visible);
    return () => { cancelled=true; clearInterval(timer); window.removeEventListener("focus",refresh); window.removeEventListener("online",refresh); document.removeEventListener("visibilitychange",visible); };
  }, [key,user.id,user.isGuest,goal,ready]);
  return { ...data,status };
}

export function useGoalCounts(user, items, timezone, from, to, enabled) {
  const key = `goal-counts-${user.id}-${timezone}-${from}-${to}`;
  const cached = useMemo(() => read(key,null), [key]);
  const [remote,setRemote] = useState(() => ({key,counts:cached,status:cached!==null?"refreshing":"loading"}));
  const local = useMemo(() => {
    const counts = {};
    for (const item of items) {
      if (item.column !== "log" || item.deletedAt || !item.finishedAt) continue;
      const day = dayKey(item.finishedAt,timezone);
      if (day && day>=from && day<=to) counts[day]=(counts[day]||0)+1;
    }
    return counts;
  }, [items,timezone,from,to]);
  // Loading task rows creates a new array even after a text/tag edit. Only
  // changes to the completed counts in this date range need a new request.
  const localRevision = JSON.stringify(Object.entries(local).sort(([a],[b])=>a.localeCompare(b)));
  useEffect(() => {
    if (user.isGuest || !enabled) return;
    let cancelled=false,running=false;
    // Keep the chart/calendar mounted during a background refresh, including
    // when a completion really changed. New ranges can reuse their own cache.
    setRemote(previous=>previous.key===key&&previous.counts!==null?previous:{key,counts:cached,status:cached!==null?"refreshing":"loading"});
    async function refresh() {
      if(cancelled||running)return; running=true;
      try {
        const rows=await goalRequest(supabase.rpc("goal_day_counts",{p_from:from,p_to:to}));
        const counts=Object.fromEntries((rows||[]).map(row=>[row.day,Number(row.completed)||0]));
        if(!cancelled){write(key,counts);setRemote({key,counts,status:"synced"});}
      }catch{if(!cancelled)setRemote(previous=>({...previous,status:"offline"}));}
      finally{running=false;}
    }
    refresh(); const timer=setInterval(refresh,30000);
    const visible=()=>{if(document.visibilityState==="visible")refresh();};
    window.addEventListener("focus",refresh);window.addEventListener("online",refresh);document.addEventListener("visibilitychange",visible);
    return()=>{cancelled=true;clearInterval(timer);window.removeEventListener("focus",refresh);window.removeEventListener("online",refresh);document.removeEventListener("visibilitychange",visible);};
  }, [key,user.id,user.isGuest,from,to,enabled,localRevision,cached]);
  if(user.isGuest)return {counts:enabled?local:null,status:enabled?"local":"loading"};
  return remote.key===key?remote:{counts:cached,status:cached!==null?"refreshing":"loading"};
}
