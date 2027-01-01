# Saved Spotify playlist links

The player has an expandable **Spotify playlists** section. Users enter a name and a full Spotify playlist URL, save several links, open them in Spotify in a new tab/app, and remove a saved link with confirmation. Removing a link never edits or deletes a playlist in Spotify. The logo closes this panel, retaining an unsaved name and URL.

This feature stores links only: there is no Spotify embed, SDK, OAuth, metadata lookup, audio download, or external script. URLs are validated against `https://open.spotify.com/playlist/<22-character ID>`; localized URLs, embed URL input and Spotify playlist URIs are normalized to that canonical external link. Query strings and tracking parameters are discarded. Shortened links are not resolved. External links use `noopener noreferrer`.

Opening a link mutes the planner's local music without stopping its timer. Playback takes place in Spotify. The planner's pause, volume and end-of-timer fade control only its built-in/uploaded audio; it does not remotely control Spotify playback. The UI states this beside the links.

`user_spotify_playlists` stores owner, custom name, playlist ID and creation date. It contains no music or Spotify account tokens. Owner RLS and authenticated SELECT/INSERT/DELETE grants protect the records; `(user_id, playlist_id)` is unique. The frontend polls every 15 seconds and refreshes on focus, visibility, online and storage events. It reads all pages using exact counts and stable ordering, caches rows per user, preserves drafts on failure, and never uploads a stale cache over server deletions. Guests keep links in localStorage on that device. Apply `database/add-spotify-playlist-links.sql` to set up the table.
