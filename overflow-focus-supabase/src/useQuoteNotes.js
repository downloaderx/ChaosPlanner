import { useCallback, useEffect, useRef, useState } from "react";
import { supabase } from "./supabaseClient";

export const QUOTE_ROTATION_MINUTES = [1, 3, 5, 10, 15, 30];
const ROTATION_FIELDS = "rotation_minutes,rotation_started_at,rotation_offset";
const cacheKey = userId => `the-one-thing-quote-sync-${userId}`;
const legacyKey = userId => `the-one-thing-quote-notes-${userId}`;
const intervalKey = userId => `the-one-thing-quote-rotation-${userId}`;
const read = (key, fallback) => { try { return JSON.parse(localStorage.getItem(key)) ?? fallback; } catch { return fallback; } };
const date = value => Number.isFinite(Date.parse(value)) ? new Date(value).toISOString() : new Date(0).toISOString();
const normalize = rows => (Array.isArray(rows) ? rows : []).filter(row => row && row.id && String(row.text || "").trim()).map(row => ({
  id: String(row.id), text: String(row.text).trim().slice(0, 220), createdAt: date(row.created_at || row.createdAt),
})).sort((a,b) => Date.parse(b.createdAt)-Date.parse(a.createdAt) || b.id.localeCompare(a.id));
function rotation(row = {}) {
  return {
    rotation_minutes: QUOTE_ROTATION_MINUTES.includes(Number(row.rotation_minutes)) ? Number(row.rotation_minutes) : 5,
    rotation_started_at: Number.isFinite(Date.parse(row.rotation_started_at)) ? row.rotation_started_at : new Date().toISOString(),
    rotation_offset: Number.isSafeInteger(row.rotation_offset) && row.rotation_offset >= 0 ? row.rotation_offset : 0,
  };
}
function readCache(userId) {
  const cached = read(cacheKey(userId), null);
  return {
    notes: normalize(cached?.notes || read(legacyKey(userId), [])),
    rotation: rotation(cached?.rotation || { rotation_minutes: read(intervalKey(userId), 5) }),
    imported: cached?.imported === true,
    importIds: cached?.importIds && typeof cached.importIds === "object" ? cached.importIds : {},
  };
}
export function quotePosition(settings, count, now = Date.now()) {
  if (!count) return { index: 0, remainingSeconds: 0 };
  const duration = settings.rotation_minutes * 60000;
  const elapsed = Math.max(0, now - Date.parse(settings.rotation_started_at));
  return { index: (settings.rotation_offset + Math.floor(elapsed / duration)) % count,
    remainingSeconds: count < 2 ? 0 : Math.ceil((duration - elapsed % duration) / 1000) };
}
async function request(query) {
  const controller = new AbortController(), timer = setTimeout(() => controller.abort(), 12000);
  try { const result = await query.abortSignal(controller.signal); if (result.error) throw result.error; return result; }
  finally { clearTimeout(timer); }
}
async function readNotes(userId) {
  const notes = []; let offset = 0;
  while (true) {
    const { data, count } = await request(supabase.from("quote_notes").select("id,text,created_at", { count: "exact" })
      .eq("user_id", userId).order("created_at", { ascending: false }).order("id", { ascending: false }).range(offset, offset + 999));
    notes.push(...(data || [])); offset += data?.length || 0;
    if (!data?.length || (count != null ? offset >= count : data.length < 1000)) return normalize(notes);
  }
}

export function useQuoteNotes(userId, isGuest) {
  const [cache, setCache] = useState(() => readCache(userId));
  const cacheRef = useRef(cache), generation = useRef(0), mounted = useRef(false), inflight = useRef(null), busy = useRef(false);
  const [loading, setLoading] = useState(true), [saving, setSaving] = useState(false);
  const [status, setStatus] = useState(isGuest ? "local" : "loading"), [error, setError] = useState("");
  const [now, setNow] = useState(Date.now);
  const commit = useCallback(next => {
    try {
      localStorage.setItem(cacheKey(userId), JSON.stringify(next));
      localStorage.setItem(legacyKey(userId), JSON.stringify(next.notes));
      localStorage.setItem(intervalKey(userId), String(next.rotation.rotation_minutes));
    } catch {
      if (isGuest) throw new Error("Could not save quotes on this device. Free some storage and try again.");
    }
    cacheRef.current = next;
    if (mounted.current) setCache(next);
  }, [userId, isGuest]);

  const refresh = useCallback(() => {
    if (!mounted.current || busy.current) return Promise.resolve();
    if (inflight.current) return inflight.current;
    const version = generation.current;
    const active = () => mounted.current && generation.current === version;
    const task = (async () => {
      try {
        if (isGuest) {
          commit({ ...readCache(userId), imported: true }); setStatus("local"); return;
        }
        let notes = await readNotes(userId);
        let { data: settings } = await request(supabase.from("quote_rotation_settings").select(ROTATION_FIELDS).eq("user_id", userId).maybeSingle());
        if (!active()) return;
        if (!settings) {
          await request(supabase.from("quote_rotation_settings").upsert({ user_id: userId, ...cacheRef.current.rotation }, { onConflict: "user_id", ignoreDuplicates: true }));
          ({ data: settings } = await request(supabase.from("quote_rotation_settings").select(ROTATION_FIELDS).eq("user_id", userId).single()));
        }
        if (!active()) return;
        const local = cacheRef.current;
        // Only old local-only quote IDs are pending imports. Never resurrect
        // server UUIDs from an out-of-date device after a remote deletion.
        const known = new Set(notes.map(note => note.text.toLocaleLowerCase()));
        const pending = local.imported ? [] : local.notes.filter(note => note.id.startsWith("quote-") && !known.has(note.text.toLocaleLowerCase()));
        if (pending.length) {
          const ids = { ...local.importIds };
          const rows = pending.map(note => {
            const id = ids[note.id] || crypto.randomUUID(); ids[note.id] = id;
            return { id, user_id: userId, text: note.text, created_at: note.createdAt };
          });
          commit({ ...local, importIds: ids });
          await request(supabase.from("quote_notes").upsert(rows, { onConflict: "id", ignoreDuplicates: true }));
          notes = await readNotes(userId);
        }
        if (active()) {
          commit({ notes, rotation: rotation(settings), imported: true, importIds: {} });
          setStatus("synced"); setError("");
        }
      } catch {
        if (active()) setStatus(isGuest ? "storage-error" : "offline");
      } finally {
        if (active()) { setLoading(false); setNow(Date.now()); }
      }
    })();
    inflight.current = task;
    task.finally(() => { if (inflight.current === task) inflight.current = null; });
    return task;
  }, [userId, isGuest, commit]);

  useEffect(() => {
    mounted.current = true; generation.current += 1;
    refresh();
    const timer = isGuest ? null : setInterval(refresh, 15000);
    const visible = () => { if (document.visibilityState === "visible") { setNow(Date.now()); refresh(); } };
    const focus = () => { setNow(Date.now()); refresh(); };
    const storage = event => { if (event.key === cacheKey(userId)) refresh(); };
    window.addEventListener("focus", focus); window.addEventListener("online", focus);
    document.addEventListener("visibilitychange", visible); window.addEventListener("storage", storage);
    return () => {
      mounted.current = false; generation.current += 1; inflight.current = null;
      clearInterval(timer); window.removeEventListener("focus", focus); window.removeEventListener("online", focus);
      document.removeEventListener("visibilitychange", visible); window.removeEventListener("storage", storage);
    };
  }, [refresh, isGuest, userId]);

  useEffect(() => {
    setNow(Date.now());
    if (cache.notes.length < 2) return;
    const timer = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(timer);
  }, [cache.notes.length, cache.rotation.rotation_minutes, cache.rotation.rotation_started_at, cache.rotation.rotation_offset]);

  const mutate = useCallback(async action => {
    if (busy.current || loading) return false;
    busy.current = true; setSaving(true); setError("");
    const version = generation.current;
    try {
      await inflight.current;
      if (!mounted.current || version !== generation.current) return false;
      const result = await action();
      if (mounted.current && version === generation.current) {
        setStatus(result?.warning ? "offline" : isGuest ? "local" : "synced");
        if (result?.warning) setError(result.warning);
        setNow(Date.now());
      }
      return true;
    } catch (err) {
      if (mounted.current && version === generation.current) {
        setStatus(isGuest ? "local" : "offline");
        setError(err?.message || "Could not save your quotes. Check your connection and try again.");
      }
      return false;
    } finally { busy.current = false; if (mounted.current && version === generation.current) setSaving(false); }
  }, [isGuest, loading]);

  const saveRotation = useCallback(async (offset, minutes) => {
    const started = new Date().toISOString();
    const patch = { rotation_started_at: started, rotation_offset: offset, ...(minutes ? { rotation_minutes: minutes } : {}) };
    if (isGuest) return rotation({ ...cacheRef.current.rotation, ...patch });
    const { data } = await request(supabase.from("quote_rotation_settings").update({ ...patch, updated_at: started }).eq("user_id", userId).select(ROTATION_FIELDS).single());
    return rotation(data);
  }, [isGuest, userId]);

  const add = useCallback(textValue => mutate(async () => {
    const text = String(textValue || "").trim().replace(/\s+/g, " ").slice(0, 220);
    if (!text) throw new Error("Write a quote first.");
    const note = { id: crypto.randomUUID(), text, createdAt: new Date().toISOString() };
    let notes = normalize([note, ...cacheRef.current.notes]);
    if (!isGuest) {
      await request(supabase.from("quote_notes").insert({ id: note.id, user_id: userId, text, created_at: note.createdAt }));
    }
    commit({ ...cacheRef.current, notes });
    try {
      if (!isGuest) notes = await readNotes(userId);
      const settings = await saveRotation(Math.max(0, notes.findIndex(row => row.id === note.id)));
      commit({ ...cacheRef.current, notes, rotation: settings });
    } catch (err) {
      if (isGuest) throw err;
      return { warning: "Your quote was saved. The rotation timer could not be refreshed yet; reconnect to sync it." };
    }
  }), [mutate, isGuest, userId, commit, saveRotation]);

  const update = useCallback((id, textValue, expectedText) => mutate(async () => {
    const text = String(textValue || "").trim().replace(/\s+/g, " ").slice(0, 220);
    if (!text) throw new Error("Write a quote first.");
    const current = cacheRef.current.notes.find(note => note.id === id);
    if (!current) throw new Error("This quote was deleted on another device. Your draft has been kept.");
    const original = expectedText ?? current.text;
    const changed = "This quote changed on another device. Your draft has been kept; cancel and reopen the quote to edit its latest version.";
    if (current.text !== original) throw new Error(changed);
    if (text === current.text) return;
    let updated = { ...current, text };
    if (!isGuest) {
      const { data } = await request(supabase.from("quote_notes").update({ text }).eq("id", id).eq("user_id", userId)
        .eq("text", original).select("id,text,created_at").maybeSingle());
      if (!data) throw new Error(changed);
      updated = normalize([data])[0];
    }
    commit({ ...cacheRef.current, notes: cacheRef.current.notes.map(note => note.id === id ? updated : note) });
  }), [mutate, isGuest, userId, commit]);

  const remove = useCallback((id, expectedText) => mutate(async () => {
    if (expectedText !== undefined && cacheRef.current.notes.find(note => note.id === id)?.text !== expectedText) {
      throw new Error("This quote changed or was deleted on another device. Cancel and check the latest list before deleting it.");
    }
    if (!isGuest) {
      let query = supabase.from("quote_notes").delete().eq("id", id).eq("user_id", userId);
      if (expectedText !== undefined) query = query.eq("text", expectedText).select("id").maybeSingle();
      const { data } = await request(query);
      if (expectedText !== undefined && !data) throw new Error("This quote changed or was deleted on another device. Cancel and check the latest list before deleting it.");
    }
    const notes = isGuest ? cacheRef.current.notes.filter(note => note.id !== id) : await readNotes(userId);
    commit({ ...cacheRef.current, notes });
  }), [mutate, isGuest, userId, commit]);

  const next = useCallback(() => mutate(async () => {
    const current = cacheRef.current;
    if (current.notes.length < 2) return;
    const { index } = quotePosition(current.rotation, current.notes.length);
    const settings = await saveRotation((index + 1) % current.notes.length);
    commit({ ...cacheRef.current, rotation: settings });
  }), [mutate, saveRotation, commit]);

  const setMinutes = useCallback(minutes => mutate(async () => {
    if (!QUOTE_ROTATION_MINUTES.includes(minutes)) throw new Error("Choose a supported quote interval.");
    const current = cacheRef.current;
    const { index } = quotePosition(current.rotation, current.notes.length);
    const settings = await saveRotation(index, minutes);
    commit({ ...cacheRef.current, rotation: settings });
  }), [mutate, saveRotation, commit]);

  const position = quotePosition(cache.rotation, cache.notes.length, now);
  return { notes: cache.notes, current: cache.notes[position.index] || null, remainingSeconds: position.remainingSeconds,
    rotationMinutes: cache.rotation.rotation_minutes, loading, saving, status, error, add, update, remove, next, setMinutes, refresh };
}
