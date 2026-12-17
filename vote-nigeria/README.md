# Vote Nigeria — Render + Supabase setup

School/demo project. The frontend is a Render Static Site; the API is a separate Render Web Service; the database is Supabase. The backend talks to Supabase only through the Supabase JS client (URL + keys). No Postgres connection string (`DATABASE_URL`) is used.

## Folder layout

- `frontend/` — static HTML, CSS and browser JavaScript
- `backend/` — Node.js/Express API (uses `@supabase/supabase-js`)
- `database/schema.sql` — SQL schema and demo seed data
- `database/init.js` — optional connectivity check

The frontend API client is configured for `https://votenigeria-backend.onrender.com`.

## 1. Create the Supabase database

1. Open the Supabase project `https://vmmghqqbovlcszfqmjbv.supabase.co`.
2. Go to **SQL Editor** and run the entire contents of `database/schema.sql`.
3. In **Project Settings → API**, copy:
   - **Project URL** → `SUPABASE_URL`
   - **anon / public (publishable) key** → `SUPABASE_PUBLISHABLE_KEY`
   - **service_role key** → `SUPABASE_SERVICE_ROLE_KEY` (server only)

The Node backend uses the Supabase JavaScript SDK with the **service role key** so it can read and write tables without relying on a direct Postgres URI. Never put the service role key in frontend code.

## 2. Deploy backend on Render

Create a **Web Service** from your Git repository (or upload/push this project to a Git provider first).

- **Root Directory:** project folder that contains `package.json`
- **Runtime:** Node
- **Build Command:** `npm install`
- **Start Command:** `npm start`

Add these Environment Variables in Render:

- `NODE_ENV` = `production`
- `SUPABASE_URL` = `https://vmmghqqbovlcszfqmjbv.supabase.co`
- `SUPABASE_PUBLISHABLE_KEY` = your publishable key
- `SUPABASE_SERVICE_ROLE_KEY` = your service role key
- `ADMIN_PASSWORD` = choose a new admin password
- `ADMIN_PIN` = choose a new admin PIN

Do **not** set `DATABASE_URL`. Render sets `PORT` automatically.

After deployment, the API should be available at `https://votenigeria-backend.onrender.com`.

### Commands to run locally / in Render Shell

```bash
npm install
npm run init-db
npm start
```

**Important:** Prefer running `database/schema.sql` once in the Supabase SQL Editor. `npm run init-db` only checks connectivity and lists citizens; it does not re-run the schema.

## 3. Deploy frontend on Render

Create a **Static Site** from the same repository:

- **Root Directory:** `frontend`
- **Build Command:** leave blank (or use `echo "Static frontend"`)
- **Publish Directory:** `.`

Deploy it at `https://votenigeria-frontend.onrender.com`. The browser JavaScript is already configured to call `https://votenigeria-backend.onrender.com`.

## 4. Verify

- Visit the backend URL and hit an API route such as `/api/elections`.
- Open the frontend URL.
- If API calls fail, inspect the Render backend logs and confirm `SUPABASE_URL` and `SUPABASE_SERVICE_ROLE_KEY`.
- If the Supabase database is empty, run `database/schema.sql` in the Supabase SQL Editor.

## Security / demo warning

This is a school project, not a production election system. The included demo NIN records and the original admin credentials are not suitable for real voters. Use a strong unique admin password and PIN. Before any real use, implement robust authentication, authorization, audit logging, rate limiting, and database transaction-safe vote casting. Keep the service-role key only in backend environment variables.

## Empty-state behaviour
- Results displays `No matching elections found` until elections exist.
- Nigeria Today displays `No stories for today` until an administrator posts news.
- Election page displays `No available elections` until an administrator creates an election.
- The demo frontend fallback and database schema no longer preload sample elections, candidates, or news.

## Nigeria Today image URLs (existing Supabase database)

If this database was created before the updated news layout, run this once in the Supabase SQL Editor so long image-host URLs are accepted:

```sql
ALTER TABLE news ALTER COLUMN image_url TYPE TEXT;
ALTER TABLE candidates ALTER COLUMN logo_url TYPE TEXT;
```

The Nigeria Today feed now displays portrait-oriented news photos, bold black headlines and subtitles, and a **Full story** link that opens a separate `news-story.html` page. The admin page includes image previews for both news photos and party logos.
