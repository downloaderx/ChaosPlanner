import { useEffect, useRef, useState } from "react";
import { supabase } from "./supabaseClient";

const MAX_AUDIO_BYTES = 50 * 1024 * 1024;
const AUDIO_BUCKET = "focus-audio";
const AUDIO_FIELDS = "user_id,file_path,original_name,file_size,mime_type,updated_at";

async function readLibrary(userId) {
  const tracks = [];
  for (let offset = 0; ; ) {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 12000);
    try {
      const { data, error, count } = await supabase.from("user_audio_tracks")
        .select("file_path,original_name,file_size,mime_type,created_at,album_id,album_name,track_number", { count: "exact" })
        .eq("user_id", userId).order("created_at", { ascending: false }).order("file_path")
        .range(offset, offset + 499).abortSignal(controller.signal);
      if (error) throw error;
      tracks.push(...(data || []).map(row => ({ ...row, id: row.file_path, name: row.original_name })));
      offset += data?.length || 0;
      if (!data?.length || (count != null ? offset >= count : data.length < 500)) return tracks;
    } finally { clearTimeout(timer); }
  }
}

function localLibrary(value) {
  if (Array.isArray(value?.library)) return value.library;
  if (!(value?.file instanceof Blob)) return [];
  return [{ id: value.cloudPath || `local:${value.name}:${value.file.size}:${value.file.lastModified || 0}`, name: value.name, file: value.file }];
}

function sameLibrary(previous, next) {
  return previous.length === next.length && previous.every((item, index) => {
    const other = next[index];
    return item.id === other.id && item.name === other.name && item.file === other.file
      && item.file_size === other.file_size && item.mime_type === other.mime_type && item.created_at === other.created_at
      && item.album_id === other.album_id && item.album_name === other.album_name && item.track_number === other.track_number;
  });
}

async function readRemote(userId) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 12000);
  try {
    const { data, error } = await supabase.from("user_audio_settings").select(AUDIO_FIELDS).eq("user_id", userId).maybeSingle().abortSignal(controller.signal);
    if (error) throw error;
    return data;
  } finally { clearTimeout(timer); }
}

async function downloadAudio(path) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 120000);
  try {
    const { data, error } = await supabase.storage.from(AUDIO_BUCKET).download(path, {}, { signal: controller.signal, cache: "no-store" });
    if (error) throw error;
    if (!(data instanceof Blob) || !data.size || data.size > MAX_AUDIO_BYTES) throw new Error("Invalid saved audio.");
    return data;
  } finally { clearTimeout(timer); }
}

function audioStore(userId, action, value) {
  return new Promise((resolve, reject) => {
    const opening = indexedDB.open("the-one-thing-custom-audio", 1);
    let finished = false;
    const fail = () => { finished = true; reject(new Error("Could not access audio storage in this browser.")); };
    opening.onerror = fail;
    opening.onblocked = fail;
    opening.onupgradeneeded = () => opening.result.createObjectStore("tracks");
    opening.onsuccess = () => {
      const db = opening.result;
      if (finished) { db.close(); return; }
      let transaction;
      try {
        transaction = db.transaction("tracks", action === "get" ? "readonly" : "readwrite");
        const store = transaction.objectStore("tracks");
        const operation = action === "get" ? store.get(userId) : action === "delete" ? store.delete(userId) : store.put(value, userId);
        transaction.oncomplete = () => { db.close(); resolve(operation.result); };
        transaction.onabort = transaction.onerror = () => { db.close(); fail(); };
      } catch { db.close(); fail(); }
    };
  });
}

async function validateAudio(file) {
  if (!file || file.size === 0 || (!file.type.startsWith("audio/") && !/\.(mp3|wav|ogg|m4a|aac|flac|webm|opus)$/i.test(file.name))) {
    throw new Error("Choose an audio file such as MP3, M4A or WAV.");
  }
  if (file.size > MAX_AUDIO_BYTES) throw new Error("Choose an audio file smaller than 50 MB.");
  const url = URL.createObjectURL(file);
  const probe = new Audio();
  try {
    await new Promise((resolve, reject) => {
      const timer = setTimeout(() => reject(new Error("Could not read this audio file. Try another file.")), 12000);
      probe.onloadedmetadata = () => { clearTimeout(timer); resolve(); };
      probe.onerror = () => { clearTimeout(timer); reject(new Error("This browser cannot play this audio file. Try MP3, M4A or WAV.")); };
      probe.preload = "metadata";
      probe.src = url;
    });
  } finally {
    probe.onloadedmetadata = probe.onerror = null;
    probe.removeAttribute("src");
    probe.load();
    URL.revokeObjectURL(url);
  }
}

export function useCustomAudio(userId, isGuest = userId === "guest") {
  const [track, setTrack] = useState(null);
  const [tracks, setTracks] = useState([]);
  const [url, setUrl] = useState("");
  const [sourceKey, setSourceKey] = useState("default");
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [importProgress, setImportProgress] = useState(null);
  const [error, setError] = useState("");
  const [status, setStatus] = useState(isGuest ? "local" : "loading");
  const generation = useRef(0);
  const busy = useRef(false);
  const cache = useRef(null);
  const syncing = useRef(null);

  async function cacheTrack(next, persist = true) {
    const previous = cache.current;
    if (previous?.file === next.file && previous?.cloudPath === next.cloudPath
      && previous?.id === next.id && previous?.name === next.name
      && sameLibrary(previous?.library || [], next.library || [])) return;
    cache.current = next;
    setTracks(previous => sameLibrary(previous, next?.library || []) ? previous : next?.library || []);
    setTrack(previous => {
      if (!(next?.file instanceof Blob)) return null;
      return previous?.file === next.file && previous?.cloudPath === next.cloudPath
        && previous?.id === next.id && previous?.name === next.name ? previous : next;
    });
    // Account audio is safely stored in Supabase even if the device cache is full.
    if (persist) await audioStore(userId, "put", next).catch(() => {});
  }

  async function selectRemote(row, currentGeneration, library) {
    if (currentGeneration !== generation.current) return;
    if (!row?.file_path) {
      await cacheTrack({ file: null, name: "", synced: true, cloudPath: null, library });
      return;
    }
    // Include a selection written by an older client even before its next library refresh.
    if (!library.some(item => item.id === row.file_path)) {
      library = [{ ...row, id: row.file_path, name: row.original_name }, ...library];
    }
    const file = cache.current?.cloudPath === row.file_path && cache.current.file instanceof Blob
      ? cache.current.file : await downloadAudio(row.file_path);
    if (currentGeneration !== generation.current) return;
    await cacheTrack({ file, name: row.original_name, cloudPath: row.file_path, synced: true, library });
  }

  async function saveRemote(file, name, currentGeneration, onlyIfMissing = false) {
    let path = null;
    if (file) {
      const extension = name.split(".").pop().toLowerCase();
      path = `${userId}/${crypto.randomUUID()}.${/^[a-z0-9]{1,8}$/.test(extension) ? extension : "audio"}`;
      const { error: uploadError } = await supabase.storage.from(AUDIO_BUCKET).upload(path, file, {
        upsert: false, contentType: file.type || "application/octet-stream", cacheControl: "3600",
      });
      if (uploadError) throw new Error("Could not upload audio to your account. Check your connection and try again.");
    }
    if (currentGeneration !== generation.current) return;
    const row = { user_id: userId, file_path: path, original_name: file ? name.slice(0, 255) : "", file_size: file?.size || null, mime_type: file?.type?.slice(0, 120) || "", updated_at: new Date().toISOString() };
    if (path) {
      const { error: libraryError } = await supabase.from("user_audio_tracks").insert({
        user_id: userId, file_path: path, original_name: row.original_name,
        file_size: row.file_size, mime_type: row.mime_type,
      });
      if (libraryError) throw new Error("Could not save this track to your playlist. Your previous audio is unchanged. Try again.");
    }
    if (currentGeneration !== generation.current) return;
    const table = supabase.from("user_audio_settings");
    const { error: saveError } = await (onlyIfMissing ? table.insert(row) : table.upsert(row, { onConflict: "user_id" }));
    if (saveError) {
      if (onlyIfMissing && saveError.code === "23505") {
        // Another device already chose audio. Its selection takes precedence over a legacy device cache.
        await selectRemote(await readRemote(userId), currentGeneration, await readLibrary(userId));
        return;
      }
      // Do not delete the new object on an ambiguous network error: the metadata write may have succeeded.
      throw new Error("Could not save your account audio selection. Your previous audio is unchanged on this device. Try again.");
    }
    if (currentGeneration !== generation.current) return;
    const library = await readLibrary(userId);
    if (currentGeneration !== generation.current) return;
    await cacheTrack({ file, name: row.original_name, cloudPath: path, synced: true, library });
  }

  useEffect(() => {
    let cancelled = false;
    const currentGeneration = ++generation.current;
    busy.current = false;
    syncing.current = null;
    cache.current = null;
    setTrack(null); setTracks([]); setLoading(true); setSaving(false); setImportProgress(null); setError("");
    setStatus(isGuest ? "local" : "loading");

    async function syncRemote() {
      try {
        const row = await readRemote(userId);
        const library = await readLibrary(userId);
        if (cancelled) return;
        if (!row && cache.current?.file instanceof Blob && !cache.current.synced) {
          setStatus("syncing");
          await saveRemote(cache.current.file, cache.current.name, currentGeneration, true);
        } else {
          await selectRemote(row, currentGeneration, library);
        }
        if (!cancelled) setStatus("synced");
      } catch {
        if (!cancelled) setStatus("offline");
      }
    }
    function refresh() {
      if (isGuest || cancelled || busy.current || syncing.current) return syncing.current;
      const task = syncRemote().finally(() => { if (syncing.current === task) syncing.current = null; });
      syncing.current = task;
      return task;
    }
    const initial = (async () => {
      try {
        const local = await audioStore(userId, "get");
        if (cancelled) return;
        if (local) {
          const library = localLibrary(local);
          const selected = local.file instanceof Blob ? library.find(item => item.file === local.file || item.id === local.cloudPath) : null;
          cache.current = { ...local, id: local.id || selected?.id, library };
          setTracks(library);
          if (local.file instanceof Blob) setTrack(cache.current);
        }
      } catch {
        if (!cancelled && isGuest) setError("Saved audio could not be loaded. You can try uploading it again.");
      }
      if (!cancelled && !isGuest) await syncRemote();
    })().finally(() => {
      if (!cancelled) setLoading(false);
      if (syncing.current === initial) syncing.current = null;
    });
    syncing.current = initial;
    function onVisible() { if (document.visibilityState === "visible") refresh(); }
    const timer = isGuest ? null : setInterval(refresh, 30000);
    window.addEventListener("focus", refresh);
    window.addEventListener("online", refresh);
    document.addEventListener("visibilitychange", onVisible);
    return () => {
      cancelled = true; generation.current += 1;
      if (timer) clearInterval(timer);
      window.removeEventListener("focus", refresh);
      window.removeEventListener("online", refresh);
      document.removeEventListener("visibilitychange", onVisible);
    };
  }, [userId, isGuest]);

  useEffect(() => {
    if (!track) { setUrl(""); setSourceKey("default"); return; }
    const objectUrl = URL.createObjectURL(track.file);
    setUrl(objectUrl);
    setSourceKey(track.cloudPath || track.id || `local:${track.name}:${track.file.size}:${track.file.lastModified || 0}`);
    return () => URL.revokeObjectURL(objectUrl);
  }, [track]);

  async function change(file) {
    if (busy.current || loading) return;
    const currentGeneration = generation.current;
    let accountChangeStarted = false;
    busy.current = true; setSaving(true); setError("");
    try {
      if (file) await validateAudio(file);
      await syncing.current;
      if (currentGeneration !== generation.current) return;
      if (isGuest) {
        const library = localLibrary(cache.current);
        const added = file ? { id: `local:${crypto.randomUUID()}`, file, name: file.name } : null;
        const next = { ...(added || { file: null, name: "" }), library: added ? [added, ...library] : library };
        await audioStore(userId, "put", next);
        if (currentGeneration === generation.current) await cacheTrack(next, false);
      } else {
        accountChangeStarted = true;
        setStatus("syncing");
        await saveRemote(file, file?.name || "", currentGeneration);
        if (currentGeneration === generation.current) setStatus("synced");
      }
    } catch (err) {
      if (currentGeneration === generation.current) {
        setError(err instanceof Error ? err.message : "Could not sync audio. Check your connection and try again.");
        if (accountChangeStarted) setStatus("offline");
      }
    } finally {
      if (currentGeneration === generation.current) { busy.current = false; setSaving(false); }
    }
  }

  async function select(id) {
    if (busy.current || loading) return;
    const currentGeneration = generation.current;
    busy.current = true; setSaving(true); setError("");
    try {
      await syncing.current;
      if (currentGeneration !== generation.current) return;
      if (isGuest) {
        const library = localLibrary(cache.current);
        const selected = id === "default" ? null : library.find(item => item.id === id);
        if (id !== "default" && !(selected?.file instanceof Blob)) throw new Error("This track is unavailable on this device.");
        const next = { ...(selected || { file: null, name: "" }), library };
        await audioStore(userId, "put", next);
        if (currentGeneration === generation.current) await cacheTrack(next, false);
      } else {
        const library = await readLibrary(userId);
        const selected = id === "default" ? null : library.find(item => item.id === id);
        if (id !== "default" && !selected) throw new Error("This track is no longer available. Refresh your playlist.");
        const file = selected ? (cache.current?.cloudPath === id && cache.current.file instanceof Blob
          ? cache.current.file : await downloadAudio(id)) : null;
        if (currentGeneration !== generation.current) return;
        const row = { user_id: userId, file_path: selected?.id || null, original_name: selected?.name || "",
          file_size: selected?.file_size || null, mime_type: selected?.mime_type || "", updated_at: new Date().toISOString() };
        const { error: saveError } = await supabase.from("user_audio_settings").upsert(row, { onConflict: "user_id" });
        if (saveError) throw new Error("Could not change your audio selection. Your previous track is still selected. Try again.");
        if (currentGeneration !== generation.current) return;
        await cacheTrack({ file, name: row.original_name, cloudPath: row.file_path, synced: true, library });
        setStatus("synced");
      }
    } catch (err) {
      if (currentGeneration === generation.current) {
        setError(err instanceof Error ? err.message : "Could not switch tracks. Try again.");
        if (!isGuest) setStatus("offline");
      }
    } finally {
      if (currentGeneration === generation.current) { busy.current = false; setSaving(false); }
    }
  }

  async function uploadAlbum(entries, albumName, albumId) {
    if (busy.current || loading) return null;
    const name = String(albumName || "").trim();
    if (!name || name.length > 120 || !entries.length || !/^[a-f0-9-]{36}$/i.test(albumId)) {
      setError("Choose audio files and an album name of up to 120 characters."); return null;
    }
    const currentGeneration = generation.current;
    const active = () => currentGeneration === generation.current;
    busy.current = true; setSaving(true); setError("");
    const failed = [], added = [];
    let accountWriteFailed = false;
    try {
      await syncing.current;
      if (!active()) return null;
      for (let index = 0; index < entries.length; index += 1) {
        const entry = entries[index], file = entry.file;
        let accountWriteStarted = false;
        setImportProgress({ completed: index, total: entries.length, name: file.name });
        try {
          await validateAudio(file);
          if (!active()) return null;
          const meta = { album_id: albumId, album_name: name, track_number: entry.number };
          let saved;
          if (isGuest) {
            saved = { id: `local:${entry.id}`, name: file.name, file, ...meta };
            const library = [saved, ...localLibrary(cache.current).filter(item => item.id !== saved.id)];
            const next = { ...(cache.current || { file: null, name: "" }), library };
            await audioStore(userId, "put", next);
            if (!active()) return null;
            await cacheTrack(next, false);
          } else {
            accountWriteStarted = true;
            const extension = file.name.split(".").pop().toLowerCase();
            const path = `${userId}/${entry.id}.${/^[a-z0-9]{1,8}$/.test(extension) ? extension : "audio"}`;
            const row = { user_id: userId, file_path: path, original_name: file.name.slice(0, 255),
              file_size: file.size, mime_type: file.type.slice(0, 120), ...meta };
            // Stable per-file paths make a retry safe even when the previous
            // upload or metadata write succeeded but its response was lost.
            const { error: uploadError } = await supabase.storage.from(AUDIO_BUCKET).upload(path, file, {
              upsert: false, contentType: file.type || "application/octet-stream", cacheControl: "3600",
            });
            if (uploadError && Number(uploadError.statusCode) !== 409) throw new Error("Upload failed. Check your connection and retry this file.");
            if (!active()) return null;
            const { error: metadataError } = await supabase.from("user_audio_tracks").upsert(row,
              { onConflict: "file_path", ignoreDuplicates: true });
            if (metadataError) throw new Error("Could not save this track to the album. Retry this file.");
            if (!active()) return null;
            saved = { ...row, id: path, name: row.original_name, created_at: new Date().toISOString() };
          }
          added.push(saved);
        } catch (err) {
          if (!active()) return null;
          if (accountWriteStarted) accountWriteFailed = true;
          failed.push({ ...entry, message: err instanceof Error ? err.message : "Could not add this file. Try again." });
        }
      }
      if (!active()) return null;
      if (!isGuest && added.length) {
        const ids = new Set(added.map(item => item.id));
        await cacheTrack({ ...(cache.current || { file: null, name: "", synced: true }),
          library: [...added, ...localLibrary(cache.current).filter(item => !ids.has(item.id))] });
      }
      if (!active()) return null;
      if (!isGuest) setStatus(accountWriteFailed ? "offline" : "synced");
      return { added: added.length, failed };
    } finally {
      if (active()) { busy.current = false; setSaving(false); setImportProgress(null); }
    }
  }

  const selectedId = track?.cloudPath || track?.id || "default";
  const selected = tracks.find(item => item.id === selectedId);
  const album = selected?.album_id ? tracks.filter(item => item.album_id === selected.album_id)
    .sort((a, b) => a.track_number - b.track_number || a.name.localeCompare(b.name, undefined, { numeric: true })) : [];
  const albumIndex = album.findIndex(item => item.id === selectedId);
  const nextId = album.length > 1 && albumIndex >= 0 ? album[(albumIndex + 1) % album.length].id : null;

  const storageLabel = isGuest
    ? "Playlist saved in this browser on this device. Up to 50 MB per file."
    : status === "synced" ? "Playlist synced to your account. Available on PC and mobile. Up to 50 MB per file."
    : status === "offline" ? "Account sync unavailable. Using audio saved on this device; reconnect to sync."
    : status === "syncing" ? "Syncing audio to your account…" : "Loading your account audio…";
  return { url, sourceKey, tracks, selectedId, nextId, name: track?.name || "",
    loading: loading || Boolean(track && !url), saving, error, status, storageLabel, importProgress,
    upload: change, uploadAlbum, select, remove: () => select("default") };
}
