import { memo, useEffect, useRef, useState } from "react";
import { ExternalLink, Link2, Trash2 } from "lucide-react";
import { spotifyPlaylistUrl, useSpotifyPlaylists } from "./useSpotifyPlaylists";

export default memo(function SpotifyPlaylists({ userId, isGuest, resetToken, onOpen }) {
  const library = useSpotifyPlaylists(userId, isGuest);
  const [name, setName] = useState(""), [url, setUrl] = useState("");
  const [confirmId, setConfirmId] = useState(null);
  const panel = useRef(null);
  useEffect(() => { if (panel.current) panel.current.open = false; setConfirmId(null); }, [resetToken]);
  const disabled = library.loading || library.saving;
  async function add(event) {
    event.preventDefault();
    if (await library.add(name, url)) { setName(""); setUrl(""); }
  }
  return <details className="spotify-playlists" ref={panel}>
    <summary><Link2 size={14} aria-hidden="true" />Spotify playlists <span>({library.playlists.length})</span></summary>
    <div className="spotify-playlists-body">
      <p className="spotify-playlists-note">Save a focus playlist link and open it in Spotify. Playback stays in Spotify; the timer can run alongside it.</p>
      <form onSubmit={add} className="spotify-playlists-form">
        <label>Playlist name<input value={name} onChange={event => setName(event.target.value)} maxLength={80} placeholder="Focus, energy, a little lift…" required disabled={disabled} /></label>
        <label>Spotify playlist URL<input type="text" inputMode="url" autoCapitalize="none" autoCorrect="off" spellCheck={false} value={url} onChange={event => setUrl(event.target.value)} maxLength={2048} placeholder="https://open.spotify.com/playlist/…" required disabled={disabled} /></label>
        <button type="submit" className="pomodoro-audio-upload" disabled={disabled || !name.trim() || !url.trim()}>{library.saving ? "Saving…" : "Save Spotify playlist"}</button>
      </form>
      {library.error && <p className="pomodoro-audio-notice" role="alert">{library.error}</p>}
      <ul className="spotify-playlists-list" aria-label="Saved Spotify playlists">
        {library.playlists.map(row => <li key={row.id}>
          <div className="spotify-playlist-row">
            <a href={spotifyPlaylistUrl(row.playlist_id)} target="_blank" rel="noopener noreferrer" onClick={onOpen}>
              <span>{row.name}</span><ExternalLink size={14} aria-hidden="true" /><span className="spotify-open-label">Open in Spotify</span>
            </a>
            <button type="button" className="pomodoro-audio-upload" disabled={disabled} onClick={() => setConfirmId(row.id)} aria-label={`Remove Spotify link: ${row.name}`}><Trash2 size={13} aria-hidden="true" /></button>
          </div>
          {confirmId === row.id && <div className="spotify-playlist-confirm">
            <span>Remove this saved link? Your Spotify playlist stays unchanged.</span>
            <button type="button" className="pomodoro-audio-upload" disabled={disabled} onClick={async () => { if (await library.remove(row.id)) setConfirmId(null); }}>Remove link</button>
            <button type="button" className="pomodoro-audio-upload" disabled={disabled} onClick={() => setConfirmId(null)}>Cancel</button>
          </div>}
        </li>)}
      </ul>
      {!library.loading && !library.playlists.length && <p className="spotify-playlists-note">No Spotify playlist links saved yet.</p>}
      <p className="pomodoro-audio-storage" role="status">{library.loading ? "Loading playlist links…" : isGuest ? "Links saved on this device." : library.status === "offline" ? "Sync unavailable. Showing links saved on this device." : "Playlist links synced to your account."}</p>
      {library.status === "offline" && <button type="button" className="pomodoro-audio-upload" onClick={library.retry} disabled={disabled}>Retry Spotify link sync</button>}
      <p className="spotify-playlists-note">Opening Spotify mutes this app's music. Volume, fade-out and pause here control only default music and uploaded audio.</p>
    </div>
  </details>;
});
