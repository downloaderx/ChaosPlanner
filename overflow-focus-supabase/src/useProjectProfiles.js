import { useCallback, useEffect, useRef, useState } from "react";
import { supabase } from "./supabaseClient";

export function normalizeProjectProfile(value = {}) {
  value = value && typeof value === "object" ? value : {};
  const keywords = Array.isArray(value.keywords) ? value.keywords : [];
  const image = String(value.image_url || "");
  return {
    description: String(value.description || "").trim().slice(0, 320),
    keywords: [...new Set(keywords.map(word => String(word).trim().slice(0, 30)).filter(Boolean))].slice(0, 12),
    motivation: String(value.motivation || "").trim().slice(0, 500),
    quote: String(value.quote || "").trim().slice(0, 300),
    image_url: /^data:image\/(jpeg|png|webp);base64,/.test(image) && image.length <= 600000 ? image : "",
  };
}

function readCache(key) {
  try {
    const stored = JSON.parse(localStorage.getItem(key));
    const source = stored?.profiles && typeof stored.profiles === "object" && !Array.isArray(stored.profiles) ? stored.profiles : {};
    const entries = Object.entries(source).filter(([tag]) => tag && tag.length <= 40);
    const profiles = Object.fromEntries(entries.map(([tag, value]) => [tag, normalizeProjectProfile(value)]));
    const pending = Array.isArray(stored?.pending) ? stored.pending.filter(tag => Object.hasOwn(profiles, tag)) : [];
    return { profiles, pending };
  } catch { return { profiles: {}, pending: [] }; }
}

async function request(query) {
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), 12000);
  try { return await query.abortSignal(controller.signal); }
  catch (error) { return { data: null, error }; }
  finally { clearTimeout(timeout); }
}

export function useProjectProfiles(user) {
  const key = `the-one-thing-project-profiles-${user.id}`;
  const [cache, setCache] = useState(() => readCache(key));
  const cacheRef = useRef(cache);
  const [status, setStatus] = useState(user.isGuest ? "local" : "loading");
  const [saving, setSaving] = useState(false);
  const savingRef = useRef(false);
  const refreshRef = useRef(null);
  const mountedRef = useRef(true);

  const commit = useCallback((next) => {
    let persisted = true;
    try { localStorage.setItem(key, JSON.stringify(next)); } catch { persisted = false; }
    cacheRef.current = next;
    if (mountedRef.current) setCache(next);
    return persisted;
  }, [key]);

  const rowFor = useCallback((tag, profile) => ({
    user_id: user.id, project_tag: tag, ...normalizeProjectProfile(profile), updated_at: new Date().toISOString(),
  }), [user.id]);

  useEffect(() => {
    mountedRef.current = true;
    let cancelled = false;
    async function refreshRemote() {
      try {
        const { data, error } = await request(supabase.from("project_profiles").select("project_tag,description,keywords,motivation,quote,image_url").eq("user_id", user.id));
        if (cancelled) return;
        if (error) {
          setStatus(["PGRST205", "42P01"].includes(error.code) ? "setup" : "offline");
          return;
        }
        const local = cacheRef.current;
        const profiles = Object.fromEntries((data || []).map(row => [row.project_tag, normalizeProjectProfile(row)]));
        for (const tag of local.pending) profiles[tag] = local.profiles[tag];
        let pending = local.pending;
        if (pending.length) {
          const upload = await request(supabase.from("project_profiles").upsert(pending.map(tag => rowFor(tag, profiles[tag])), { onConflict: "user_id,project_tag" }));
          if (!upload.error) pending = [];
        }
        if (cancelled) return;
        commit({ profiles, pending });
        setStatus(pending.length ? "offline" : "synced");
      } catch { if (!cancelled) setStatus("offline"); }
    }
    function refresh() {
      if (user.isGuest || savingRef.current || refreshRef.current) return;
      const task = refreshRemote().finally(() => { if (refreshRef.current === task) refreshRef.current = null; });
      refreshRef.current = task;
    }
    function onVisible() { if (document.visibilityState === "visible") refresh(); }
    refresh();
    const timer = user.isGuest ? null : setInterval(refresh, 120000);
    window.addEventListener("focus", refresh);
    window.addEventListener("online", refresh);
    document.addEventListener("visibilitychange", onVisible);
    return () => {
      cancelled = true;
      mountedRef.current = false;
      refreshRef.current = null;
      if (timer) clearInterval(timer);
      window.removeEventListener("focus", refresh);
      window.removeEventListener("online", refresh);
      document.removeEventListener("visibilitychange", onVisible);
    };
  }, [user.id, user.isGuest, commit, rowFor]);

  async function saveProfile(tag, value) {
    if (!tag || tag.length > 40 || savingRef.current) throw new Error("Project details cannot be saved right now.");
    savingRef.current = true;
    setSaving(true);
    try {
      await refreshRef.current;
      const previous = cacheRef.current;
      const next = { profiles: { ...previous.profiles, [tag]: normalizeProjectProfile(value) }, pending: [...new Set([...previous.pending, tag])] };
      const localSaved = commit(next);
      if (user.isGuest) {
        if (!localSaved) { commit(previous); throw new Error("Browser storage is full. Remove the image or free storage, then try again."); }
        setStatus("local");
        return;
      }
      const { error } = await request(supabase.from("project_profiles").upsert(rowFor(tag, value), { onConflict: "user_id,project_tag" }));
      if (error) {
        setStatus(["PGRST205", "42P01"].includes(error.code) ? "setup" : "offline");
        if (!localSaved) { commit(previous); throw new Error("Could not save project details locally or to the cloud. Try again."); }
        return;
      }
      const pending = next.pending.filter(key => key !== tag);
      commit({ ...next, pending });
      setStatus(pending.length ? "offline" : "synced");
    } finally {
      savingRef.current = false;
      if (mountedRef.current) setSaving(false);
    }
  }

  return { profiles: cache.profiles, status, saving, saveProfile };
}
