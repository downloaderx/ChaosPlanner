import { useEffect, useRef, useState } from "react";
import { supabase } from "./supabaseClient";

const MAX_AUDIO_BYTES = 50 * 1024 * 1024;
const AUDIO_BUCKET = "focus-audio";
const AUDIO_FIELDS = "user_id,file_path,original_name,file_size,mime_type,updated_at";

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
  const [url, setUrl] = useState("");
  const [sourceKey, setSourceKey] = useState("default");
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");
  const [status, setStatus] = useState(isGuest ? "local" : "loading");
  const generation = useRef(0);
  const busy = useRef(false);
  const cache = useRef(null);
  const syncing = useRef(null);

  async function cacheTrack(next) {
    cache.current = next;
    setTrack(next?.file instanceof Blob ? next : null);
    // Account audio is safely stored in Supabase even if the device cache is full.
    await audioStore(userId, "put", next).catch(() => {});
  }

  async function selectRemote(row, currentGeneration) {
    if (currentGeneration !== generation.current) return;
    if (!row?.file_path) {
      await cacheTrack({ file: null, name: "", synced: true, cloudPath: null });
      return;
    }
    if (cache.current?.cloudPath === row.file_path && cache.current.file instanceof Blob) return;
    const file = await downloadAudio(row.file_path);
    if (currentGeneration !== generation.current) return;
    await cacheTrack({ file, name: row.original_name, cloudPath: row.file_path, synced: true });
  }

  async function saveRemote(file, name, previous, currentGeneration, onlyIfMissing = false) {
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
    const table = supabase.from("user_audio_settings");
    const { error: saveError } = await (onlyIfMissing ? table.insert(row) : table.upsert(row, { onConflict: "user_id" }));
    if (saveError) {
      if (onlyIfMissing && saveError.code === "23505") {
        // Another device already chose audio. Its selection takes precedence over a legacy device cache.
        if (path) await supabase.storage.from(AUDIO_BUCKET).remove([path]).catch(() => {});
        await selectRemote(await readRemote(userId), currentGeneration);
        return;
      }
      // Do not delete the new object on an ambiguous network error: the metadata write may have succeeded.
      throw new Error("Could not save your account audio selection. Your previous audio is unchanged on this device. Try again.");
    }
    if (currentGeneration !== generation.current) return;
    await cacheTrack({ file, name: row.original_name, cloudPath: path, synced: true });
    if (previous?.file_path && previous.file_path !== path) {
      await supabase.storage.from(AUDIO_BUCKET).remove([previous.file_path]).catch(() => {});
    }
  }

  useEffect(() => {
    let cancelled = false;
    const currentGeneration = ++generation.current;
    busy.current = false;
    syncing.current = null;
    cache.current = null;
    setTrack(null); setLoading(true); setSaving(false); setError("");
    setStatus(isGuest ? "local" : "loading");

    async function syncRemote() {
      try {
        const row = await readRemote(userId);
        if (cancelled) return;
        if (!row && cache.current?.file instanceof Blob && !cache.current.synced) {
          setStatus("syncing");
          await saveRemote(cache.current.file, cache.current.name, null, currentGeneration, true);
        } else {
          await selectRemote(row, currentGeneration);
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
        cache.current = local || null;
        if (local?.file instanceof Blob) setTrack(local);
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
    setSourceKey(track.cloudPath || `local:${track.name}:${track.file.size}:${track.file.lastModified || 0}`);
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
        const next = file ? { file, name: file.name } : null;
        await audioStore(userId, file ? "put" : "delete", next);
        if (currentGeneration === generation.current) { cache.current = next; setTrack(next); }
      } else {
        accountChangeStarted = true;
        const previous = await readRemote(userId);
        if (currentGeneration !== generation.current) return;
        setStatus("syncing");
        await saveRemote(file, file?.name || "", previous, currentGeneration);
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

  const storageLabel = isGuest
    ? (track ? "Saved in this browser on this device." : "Audio files up to 50 MB. Saved on this device.")
    : status === "synced" ? (track ? "Synced to your account. Available on PC and mobile." : "Default music synced to your account. Audio files up to 50 MB.")
    : status === "offline" ? "Account sync unavailable. Using audio saved on this device; reconnect to sync."
    : status === "syncing" ? "Syncing audio to your account…" : "Loading your account audio…";
  return { url, sourceKey, name: track?.name || "", loading: loading || Boolean(track && !url), saving, error, status, storageLabel, upload: change, remove: () => change(null) };
}
