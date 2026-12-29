import { useEffect, useRef, useState } from "react";

const MAX_AUDIO_BYTES = 50 * 1024 * 1024;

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

export function useCustomAudio(userId) {
  const [track, setTrack] = useState(null);
  const [url, setUrl] = useState("");
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");
  const generation = useRef(0);
  const busy = useRef(false);

  useEffect(() => {
    let cancelled = false;
    generation.current += 1;
    busy.current = false;
    setTrack(null); setLoading(true); setSaving(false); setError("");
    audioStore(userId, "get").then(value => {
      if (!cancelled && value?.file instanceof Blob) setTrack(value);
    }).catch(() => {
      if (!cancelled) setError("Saved audio could not be loaded. You can try uploading it again.");
    }).finally(() => { if (!cancelled) setLoading(false); });
    return () => { cancelled = true; generation.current += 1; };
  }, [userId]);

  useEffect(() => {
    if (!track) { setUrl(""); return; }
    const objectUrl = URL.createObjectURL(track.file);
    setUrl(objectUrl);
    return () => URL.revokeObjectURL(objectUrl);
  }, [track]);

  async function change(file) {
    if (busy.current || loading) return;
    const currentGeneration = generation.current;
    busy.current = true; setSaving(true); setError("");
    try {
      if (file) await validateAudio(file);
      if (currentGeneration !== generation.current) return;
      const next = file ? { file, name: file.name } : null;
      await audioStore(userId, file ? "put" : "delete", next);
      if (currentGeneration === generation.current) setTrack(next);
    } catch (err) {
      if (currentGeneration === generation.current) setError(err.message || "Could not save your audio. Try a smaller file or free some browser storage.");
    } finally {
      if (currentGeneration === generation.current) { busy.current = false; setSaving(false); }
    }
  }

  return { url, name: track?.name || "", loading: loading || Boolean(track && !url), saving, error, upload: change, remove: () => change(null) };
}
