# The One Thing - Supabase version

This is the standalone React/Vite version of the original Claude artifact. It keeps the same idea:

- live thought overflow
- automatic set-aside column after 6 live thoughts
- one active “Right now” item
- completion log
- email/password login through Supabase
- persistent storage in the Supabase `items` table

## 1. Configure environment variables

Create a file named `.env` in the application directory (`overflow-focus-supabase/`):

```env
VITE_SUPABASE_URL=https://your-project.supabase.co
VITE_SUPABASE_PUBLISHABLE_KEY=sb_publishable_your_key_here
```

Use your Project URL and **publishable key** from Supabase.
Do not use the Secret key in this frontend app.

## 2. Install and run locally

Run these commands from `overflow-focus-supabase/`:

```bash
npm install
npm run dev
```

Vite will show a local URL, usually `http://localhost:5173`.

## 3. Supabase table shape

The app expects this table:

| column name | type |
|---|---|
| id | uuid, default `gen_random_uuid()` |
| user_id | uuid |
| column | text |
| text | text |
| project_tag | text, nullable |
| image_url | text, nullable |
| image_alt | text, nullable |
| started_at | timestamptz, default `now()` |
| finished_at | timestamptz, nullable |
| deleted_at | timestamptz, nullable |

Allowed `column` values used by the app:

- `thoughts`
- `setaside`
- `focus`
- `log`

The SQL file is in `database/schema-and-policies.sql` if you need to recreate the table.

Daily goal and period focus settings sync through `public.user_settings` for signed-in users. If you already have an existing Supabase
project, run `database/add-user-settings.sql` once in the Supabase SQL editor.

Quotes and reminders sync through `public.quote_notes`; existing projects can add it with
`database/add-quote-notes.sql`. Task image columns can be added with `database/add-item-images.sql`.
Apply the relevant scripts to your existing schema; do not treat these SQL files as a backup of live user data.

Guest notes stay in browser localStorage until the user chooses to import them after signing in.
Theme, timer, and other local preferences also use browser storage and are not backed up by Git.

Project descriptions, keywords, motivation, quotes, and uploaded images use `public.project_profiles`.
Run `database/add-project-profiles.sql` once in the existing Supabase SQL editor to enable account sync.
This migration creates a new table with per-user row-level security; it does not change task records.
Until the table exists, profiles are retained in this browser and the UI explicitly reports local-only storage.
Pending local changes retry syncing when the Projects view regains focus, comes online, or refreshes in the background.
Guest profiles remain browser-local and separate from account profiles. The guest-task import does not import profile metadata.
Uploads accept JPEG, PNG, or WebP up to 10 MB and are resized to at most 640 pixels before storage.

## 4. Email confirmation note

If sign-up says to check email, confirm the account from the email Supabase sends.
For early local testing, you can also disable email confirmation in Supabase Auth settings, then turn it back on later.

## 5. Vercel configuration

Use `overflow-focus-supabase` as the Vercel Root Directory and add the same environment variables:

- `VITE_SUPABASE_URL`
- `VITE_SUPABASE_PUBLISHABLE_KEY`

After deploy, add your Vercel URL in Supabase Auth URL settings if needed.

## Custom focus audio

The timer accepts a custom audio file (up to 50 MB) through Add your own audio below the volume control.
Playable files are validated before replacing the current track. Audio loops with the timer and follows its pause, music toggle, and volume controls.
Signed-in users sync their audio through the private Supabase Storage bucket focus-audio and public.user_audio_settings. Run database/add-custom-audio-sync.sql once for an existing Supabase project. Each account can access only its own folder and selection; the bucket limits each file to 50 MB. IndexedDB retains an offline device cache. Existing account-local audio is uploaded automatically only when no cloud selection exists. Guest audio remains local and is not imported on sign-in. Use default music saves an explicit account-wide default selection and removes the previous cloud file. Replacements upload to a unique path before changing the account selection; failed saves retain the previous local audio. Other devices refresh on focus, reconnect, visibility, and every 30 seconds.
Play without a selected Live task shows an explanation and leaves the timer and audio stopped.

## Daily goal history and calendar

Run database/add-daily-goal-history.sql for an existing Supabase project. It also creates user_settings when missing. A stable account time zone is chosen on first use and is shared by all devices. The first snapshot starts on that day; earlier targets remain unknown. A target stays effective until the next change, including days when the app is closed.
Goal updates and history are written in one database transaction by a security-invoker trigger. Past history is read-only for clients. The calendar count RPC reads all matching completed, non-deleted tasks in the account time zone, independent of the planner list size. The weekly chart uses each date's recorded target. The month/year calendar separates achieved, below-target, current-day progress, unknown, and future days; clicking a date shows counts and target.
Guest history is saved separately in this browser; it is not automatically imported into an account. Account history and date-range counts are cached for offline display with an explicit stale-data notice and refresh after reconnect/focus and every 30 seconds. A failed daily goal save retains the previous value. The existing once-per-day edit lock also resets after midnight in the account time zone.
