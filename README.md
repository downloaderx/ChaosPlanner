# Chaos Planner / The One Thing

The React/Vite application lives in `overflow-focus-supabase/`. Run app commands there, not in this repository root:

```sh
cd overflow-focus-supabase
npm ci
npm run dev
```

For a production build, run `npm run build` in the same directory. The generated `dist/` directory can be recreated and is not a source backup.

See [the application README](overflow-focus-supabase/README.md) for environment variables and database setup. Existing local `.env` and `.env.local` files are private, ignored by Git, and must be preserved when moving or restoring the project.

## Repository Layout

- `overflow-focus-supabase/src/`: app components and styles.
- `overflow-focus-supabase/public/`: images and audio used by the app.
- `overflow-focus-supabase/database/`: SQL schema and incremental setup scripts.
- `.github/workflows/security-review.yml`: the repository's pull-request security review workflow; it uses the `CLAUDE_API_KEY` GitHub secret.

For Vercel, the application root directory is `overflow-focus-supabase`.

## Backups

Git history preserves committed source files. A Git bundle preserves history and refs, but does not include ignored local settings. Keep local settings separately when backing up.

The SQL scripts define the database structure; they are not exports of live Supabase records. Guest notes and some preferences are stored in the browser's localStorage and are not part of this repository.
