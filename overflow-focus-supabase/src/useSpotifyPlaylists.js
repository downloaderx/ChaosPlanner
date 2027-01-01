import { useCallback, useEffect, useRef, useState } from "react";
import { supabase } from "./supabaseClient";

const FIELDS = "id,name,playlist_id,created_at";
const key = userId => `the-one-thing-spotify-playlists-${userId}`;
const validId = value => typeof value === "string" && /^[A-Za-z0-9]{22}$/.test(value);
export const spotifyPlaylistUrl = id => validId(id) ? `https://open.spotify.com/playlist/${id}` : "";

export function parseSpotifyPlaylist(value) {
  const text = String(value || "").trim();
  const uri = text.match(/^spotify:playlist:([A-Za-z0-9]{22})$/);
  if (uri) return uri[1];
  try {
    const url = new URL(text);
    if (url.protocol !== "https:" || url.hostname !== "open.spotify.com" || url.port || url.username || url.password) return null;
    return url.pathname.match(/^(?:\/intl-[a-z]{2}(?:-[a-z]{2})?)?(?:\/embed)?\/playlist\/([A-Za-z0-9]{22})\/?$/i)?.[1] || null;
  } catch { return null; }
}

function normalize(rows) {
  const seen = new Set();
  return (Array.isArray(rows) ? rows : []).filter(row => {
    if (!row?.id || !validId(row.playlist_id) || !String(row.name || "").trim() || seen.has(row.playlist_id)) return false;
    seen.add(row.playlist_id); return true;
  }).map(row => ({ id: String(row.id), playlist_id: row.playlist_id, name: String(row.name).trim().slice(0, 80),
    created_at: Number.isFinite(Date.parse(row.created_at)) ? row.created_at : new Date(0).toISOString(),
  })).sort((a, b) => Date.parse(b.created_at) - Date.parse(a.created_at) || b.id.localeCompare(a.id));
}
function readCache(userId) {
  try { return normalize(JSON.parse(localStorage.getItem(key(userId)))); } catch { return []; }
}
async function request(query) {
  const controller = new AbortController(), timer = setTimeout(() => controller.abort(), 12000);
  try { const result = await query.abortSignal(controller.signal); if (result.error) throw result.error; return result; }
  finally { clearTimeout(timer); }
}
async function readRemote(userId) {
  const rows = []; let offset = 0;
  while (true) {
    const { data, count } = await request(supabase.from("user_spotify_playlists").select(FIELDS, { count: "exact" })
      .eq("user_id", userId).order("created_at", { ascending: false }).order("id", { ascending: false }).range(offset, offset + 499));
    rows.push(...(data || [])); offset += data?.length || 0;
    if (!data?.length || (count != null ? offset >= count : data.length < 500)) return normalize(rows);
  }
}

export function useSpotifyPlaylists(userId, isGuest) {
  const [playlists, setPlaylists] = useState(() => readCache(userId));
  const [loading, setLoading] = useState(true), [saving, setSaving] = useState(false);
  const [status, setStatus] = useState(isGuest ? "local" : "loading"), [error, setError] = useState("");
  const current = useRef(playlists), mounted = useRef(false), generation = useRef(0), busy = useRef(false), inflight = useRef(null);
  const commit = useCallback(rows => {
    const next = normalize(rows);
    try { localStorage.setItem(key(userId), JSON.stringify(next)); }
    catch { if (isGuest) throw new Error("Could not save playlist links on this device. Free some storage and try again."); }
    current.current = next; setPlaylists(next);
  }, [userId, isGuest]);

  const refresh = useCallback(() => {
    if (!mounted.current || busy.current) return Promise.resolve();
    if (inflight.current) return inflight.current;
    const version = generation.current;
    const task = (async () => {
      try {
        const rows = isGuest ? readCache(userId) : await readRemote(userId);
        if (!mounted.current || version !== generation.current) return;
        commit(rows); setStatus(isGuest ? "local" : "synced");
      } catch {
        if (mounted.current && version === generation.current) setStatus(isGuest ? "local" : "offline");
      } finally {
        if (mounted.current && version === generation.current) setLoading(false);
      }
    })().finally(() => { if (inflight.current === task) inflight.current = null; });
    inflight.current = task; return task;
  }, [userId, isGuest, commit]);

  useEffect(() => {
    mounted.current = true; generation.current += 1; busy.current = false; inflight.current = null;
    const rows = readCache(userId); current.current = rows; setPlaylists(rows); setLoading(true); setSaving(false); setError("");
    refresh();
    const visible = () => { if (document.visibilityState === "visible") refresh(); };
    const storage = event => { if (event.key === key(userId)) refresh(); };
    const timer = isGuest ? null : setInterval(refresh, 15000);
    window.addEventListener("focus", refresh); window.addEventListener("online", refresh);
    window.addEventListener("storage", storage); document.addEventListener("visibilitychange", visible);
    return () => {
      mounted.current = false; generation.current += 1;
      if (timer) clearInterval(timer);
      window.removeEventListener("focus", refresh); window.removeEventListener("online", refresh);
      window.removeEventListener("storage", storage); document.removeEventListener("visibilitychange", visible);
    };
  }, [userId, isGuest, refresh]);

  async function mutate(action) {
    if (busy.current || loading) return false;
    const version = generation.current;
    const active = () => mounted.current && version === generation.current;
    busy.current = true; setSaving(true); setError("");
    try {
      await inflight.current;
      if (!active()) return false;
      const rows = await action(active);
      if (!active()) return false;
      commit(rows); setStatus(isGuest ? "local" : "synced"); return true;
    } catch (err) {
      if (active()) {
        setError(err instanceof Error ? err.message : "Could not save playlist links. Try again.");
        if (!isGuest) setStatus("offline");
      }
      return false;
    } finally { if (active()) { busy.current = false; setSaving(false); } }
  }
  const add = (name, value) => {
    const playlistId = parseSpotifyPlaylist(value), cleanName = String(name || "").trim();
    const message = !playlistId ? "Paste a full Spotify playlist link: https://open.spotify.com/playlist/…"
      : !cleanName || cleanName.length > 80 ? "Give this playlist a name of up to 80 characters."
      : current.current.some(row => row.playlist_id === playlistId) ? "This playlist is already saved." : "";
    if (message) { setError(message); return Promise.resolve(false); }
    return mutate(async active => {
      const row = { id: crypto.randomUUID(), name: cleanName, playlist_id: playlistId, created_at: new Date().toISOString() };
      if (isGuest) return [row, ...readCache(userId)];
      await request(supabase.from("user_spotify_playlists").upsert({ ...row, user_id: userId },
        { onConflict: "user_id,playlist_id", ignoreDuplicates: true }));
      if (!active()) return [];
      return readRemote(userId);
    });
  };
  const remove = id => mutate(async active => {
    if (isGuest) return readCache(userId).filter(row => row.id !== id);
    await request(supabase.from("user_spotify_playlists").delete().eq("id", id).eq("user_id", userId));
    if (!active()) return [];
    return readRemote(userId);
  });
  return { playlists, loading, saving, status, error, add, remove, retry: refresh };
}
