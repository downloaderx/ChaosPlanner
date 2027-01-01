import { useEffect, useId, useMemo, useRef, useState } from "react";
import { Check, FolderOpen, Music2, Upload } from "lucide-react";

const isAudio = file => file.type.startsWith("audio/") || /\.(mp3|wav|ogg|m4a|aac|flac|webm|opus)$/i.test(file.name);

export default function AudioLibrary({ audio, resetToken }) {
  const singleInput = useRef(null), folderInput = useRef(null), filesInput = useRef(null);
  const libraryRef = useRef(null);
  const [importOpen, setImportOpen] = useState(false), [albumName, setAlbumName] = useState("");
  const [entries, setEntries] = useState([]), [albumId, setAlbumId] = useState(null);
  const [skipped, setSkipped] = useState(0), [notice, setNotice] = useState("");
  const [savedCount, setSavedCount] = useState(0), [locked, setLocked] = useState(false);
  const importId = useId();
  const disabled = audio.loading || audio.saving;
  useEffect(() => {
    setImportOpen(false);
    libraryRef.current?.querySelectorAll(".audio-album[open]").forEach(album => { album.open = false; });
  }, [resetToken]);
  const groups = useMemo(() => {
    const result = [], albums = new Map();
    for (const track of audio.tracks) {
      if (!track.album_id) { result.push({ track }); continue; }
      if (!albums.has(track.album_id)) {
        const group = { id: track.album_id, name: track.album_name, tracks: [] };
        albums.set(track.album_id, group); result.push(group);
      }
      albums.get(track.album_id).tracks.push(track);
    }
    for (const group of albums.values()) group.tracks.sort((a, b) => a.track_number - b.track_number || a.name.localeCompare(b.name, undefined, { numeric: true }));
    return result;
  }, [audio.tracks]);
  function chooseFiles(event) {
    const files = Array.from(event.target.files || []); event.target.value = "";
    if (!files.length) return;
    const selected = files.filter(isAudio).sort((a, b) => (a.webkitRelativePath || a.name).localeCompare(b.webkitRelativePath || b.name, undefined, { numeric: true, sensitivity: "base" }));
    const folder = files.find(file => file.webkitRelativePath)?.webkitRelativePath.split("/")[0];
    if (folder && (!albumName.trim() || locked)) setAlbumName(folder.slice(0, 120));
    setEntries(selected.map((file, index) => ({ file, number: index + 1, id: crypto.randomUUID() })));
    setAlbumId(crypto.randomUUID()); setSavedCount(0); setLocked(false); setSkipped(files.length - selected.length);
    setNotice(selected.length ? "" : "No supported audio files found. Choose MP3, M4A, WAV or another audio format.");
  }
  async function saveAlbum(event) {
    event.preventDefault(); setNotice("");
    try {
      const result = await audio.uploadAlbum(entries, albumName, albumId);
      if (!result) return;
      const total = savedCount + result.added; setSavedCount(total); setEntries(result.failed);
      setNotice(`${total} ${total === 1 ? "track" : "tracks"} added to “${albumName.trim()}”.${result.failed.length ? ` ${result.failed.length} could not be added. Retry only the files listed below.` : ""}`);
      if (result.failed.length) setLocked(locked || result.added > 0);
      else { setAlbumName(""); setAlbumId(null); setLocked(false); }
    } catch { setNotice("The album import was interrupted. Your selected files are kept; try again."); }
  }
  const trackButton = track => <button type="button" className="pomodoro-track"
    aria-pressed={audio.selectedId === track.id} disabled={disabled} onClick={() => audio.select(track.id)}>
    <Music2 size={13} aria-hidden="true" /><span>{track.name}</span>
    {audio.selectedId === track.id && <Check size={14} aria-hidden="true" />}
  </button>;
  return <div className="pomodoro-custom-audio" ref={libraryRef}>
    <div className={`pomodoro-playlist${groups.some(group => group.tracks) ? " has-albums" : ""}`} role="group" aria-label="Music playlist">
      <span className="pomodoro-playlist-title">Playlist &amp; albums</span>
      <ul>
        <li>{trackButton({ id: "default", name: "Default music" })}</li>
        {groups.map(group => group.track ? <li key={group.track.id}>{trackButton(group.track)}</li> : <li key={group.id}>
          <details className="audio-album">
            <summary><FolderOpen size={14} aria-hidden="true" /><span>{group.name}</span><small>{group.tracks.length} {group.tracks.length === 1 ? "track" : "tracks"}</small></summary>
            <ol aria-label={`Album: ${group.name}`}>{group.tracks.map(track => <li key={track.id}>{trackButton(track)}</li>)}</ol>
          </details>
        </li>)}
      </ul>
    </div>
    <input ref={singleInput} type="file" accept="audio/*,.mp3,.m4a,.wav,.ogg,.aac,.flac,.webm,.opus" aria-label="Upload your own audio" hidden onChange={event => {
      const file = event.target.files?.[0]; event.target.value = ""; if (file) audio.upload(file);
    }} />
    <div className="pomodoro-audio-actions">
      <button type="button" className="pomodoro-audio-upload" disabled={disabled} onClick={() => singleInput.current?.click()}><Upload size={13} aria-hidden="true" />{audio.saving ? "Saving audio…" : "Add your own audio"}</button>
      <button type="button" className="pomodoro-audio-upload" disabled={disabled} aria-expanded={importOpen} aria-controls={importId} onClick={() => setImportOpen(open => !open)}><FolderOpen size={13} aria-hidden="true" />Add album</button>
    </div>
    <div id={importId} hidden={!importOpen} className="audio-album-import">
      <form onSubmit={saveAlbum}>
        <label>Album name<input value={albumName} onChange={event => setAlbumName(event.target.value)} maxLength={120} required disabled={disabled || locked} placeholder="My focus album" /></label>
        <input ref={folderInput} type="file" webkitdirectory="" directory="" multiple aria-label="Choose an album folder" hidden disabled={disabled} onChange={chooseFiles} />
        <input ref={filesInput} type="file" multiple accept="audio/*,.mp3,.m4a,.wav,.ogg,.aac,.flac,.webm,.opus" aria-label="Choose multiple album audio files" hidden disabled={disabled} onChange={chooseFiles} />
        <div className="pomodoro-audio-actions">
          <button type="button" className="pomodoro-audio-upload" disabled={disabled} onClick={() => folderInput.current?.click()}>Choose folder</button>
          <button type="button" className="pomodoro-audio-upload" disabled={disabled} onClick={() => filesInput.current?.click()}>Choose multiple files</button>
        </div>
        <p className="audio-album-note">Choose a folder or select several audio files. Folder names are suggested automatically. Up to 50 MB per file.</p>
        {entries.length > 0 && <p className="audio-album-note">{entries.length} audio {entries.length === 1 ? "file" : "files"} selected, in filename order.</p>}
        {skipped > 0 && <p className="audio-album-note">{skipped} non-audio {skipped === 1 ? "file" : "files"} skipped.</p>}
        {entries.length > 0 && <ol className="audio-album-preview">{entries.map(entry => <li key={entry.id}><span>{entry.file.name}</span>{entry.message && <span className="audio-album-error">{entry.message}</span>}</li>)}</ol>}
        <button type="submit" className="pomodoro-audio-upload" disabled={disabled || !entries.length || !albumName.trim()}>{audio.saving ? "Saving album…" : savedCount && entries.length ? "Retry remaining files" : "Save album"}</button>
      </form>
      {notice && <p className="audio-album-note" role="status">{notice}</p>}
    </div>
    {audio.importProgress && <p className="audio-album-note" role="status">Adding {audio.importProgress.completed + 1}/{audio.importProgress.total}: {audio.importProgress.name}</p>}
    {audio.name && <span className="pomodoro-audio-filename" title={audio.name}>{audio.name}</span>}
    <p className="pomodoro-audio-storage" role="status">{audio.storageLabel}</p>
    {audio.error && <p className="pomodoro-audio-notice" role="alert">{audio.error}</p>}
    {groups.some(group => group.tracks) && <p className="audio-album-note">Open an album to choose a track. Album tracks play in order and repeat while the timer runs.</p>}
  </div>;
}
