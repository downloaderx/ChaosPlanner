# Audio playlist

The player shows its built-in default track and all uploaded audio in a compact scrollable list. Choosing a row changes the source; it does not start a paused timer or bypass the Live task requirement. Playback keeps the existing timer state. The selected track repeats, as before; this is a manual track picker, not an automatic queue.

Music gently fades to silence during the last three seconds of either the focus or break timer, before pausing and playing the completion chime. The fade uses a Web Audio gain ramp, with native volume steps as a fallback. It never changes the saved volume or slider. Pause, reset, task completion, and unmount cancel the fade; the next session starts at the user's chosen volume. Switching tracks during the final seconds follows the same remaining fade.

`user_audio_tracks` stores each account's private uploaded-file metadata. `user_audio_settings` still stores the current selection so existing audio restoration remains compatible. Uploads append instead of replacing files. Choosing Default music keeps all uploads. Only the selected audio is downloaded; unchanged sync reuses its Blob URL. The playlist and selection refresh on focus, online, visibility, and every 30 seconds. Per-account IndexedDB caches the selected file and playlist metadata for offline use. Selecting an uncached account track needs a connection.

Guests keep the entire playlist and selection in their device's IndexedDB. Legacy single-track caches are normalized into a playlist without losing the recording. Guest playlists stay separate from account data. Each file remains limited to 50 MiB, with browser playback validation before upload.

Apply `database/add-audio-playlist.sql` after `database/add-custom-audio-sync.sql`. It backfills existing selections without downloading or moving audio. RLS allows owners to read/add their own tracks, with no anonymous access. A trigger also remembers uploads from older open tabs; a restrictive Storage DELETE policy prevents those tabs' old replacement code from deleting tracks now saved in a playlist. Existing owner-folder Storage access remains in force. There is no track deletion control in this version.
