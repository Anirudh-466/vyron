# VYRON

**Tagline:** *Where Every Connection Comes Alive.*

VYRON is organized into two standalone deployable folders:

- [`frontend/`](./frontend) — React 19 + Vite + Tailwind CSS client (**deploy to Vercel**)
- [`backend/`](./backend) — Express + Socket.IO + SQLite API & WebRTC signaling server (**deploy to Render / Railway / Fly.io / Docker**)
- [`supabase/`](./supabase) — Optional PostgreSQL + RLS + Storage migration SQL if deploying `frontend/` directly with Supabase instead of the Node backend.

---

## Local Development

Install dependencies for both `frontend/` and `backend/`:

```bash
npm install
npm run install:all
```

Run both frontend (`http://localhost:5173`) and backend (`http://localhost:3001`) together:

```bash
npm run dev
```

Or run them separately:

```bash
cd backend && npm run dev
cd frontend && npm run dev
```

---

## Deploying Frontend (Vercel) + Backend (Render / Railway)

### 1. Deploy `backend/` to Render (or Railway / Docker)

1. Connect the repo (or upload the `backend/` folder) to **Render** / **Railway**.
2. Set **Root Directory** to `backend` (if deploying from the same Git repo).
3. Settings:
   - **Build Command:** `npm ci && npm run build`
   - **Start Command:** `npm start`
   - **Health Check Path:** `/api/health`
   - **Node Version:** `>=22.13.0` (uses built-in `node:sqlite`)
4. Environment Variables on the backend host:
   - `NODE_ENV=production`
   - `JWT_SECRET=<your-long-random-secret>`
   - `CLIENT_ORIGIN=https://your-frontend.vercel.app` (your Vercel URL, no trailing slash)
5. Deploy and verify `https://your-backend-url/api/health` returns `{"status":"ok",...}`.

### 2. Deploy `frontend/` to Vercel

1. Import the repo (or upload the `frontend/` folder) in **Vercel**.
2. Set **Root Directory** to `frontend` (if deploying from the same Git repo).
3. Vercel automatically uses `frontend/vercel.json` (`npm run build`, output `dist`).
4. Add **Environment Variables** in Vercel Project Settings:
   - `VITE_API_URL=https://your-backend-url`
   - `VITE_SOCKET_URL=https://your-backend-url`
   - `VITE_USE_SUPABASE=false`
5. Redeploy Vercel so Vite embeds the environment variables into the build.

### Optional: Vercel + Supabase (No Separate Backend Server)

1. Create a [Supabase](https://supabase.com) project and run `supabase/migrations/001_initial_schema.sql` in the SQL Editor.
2. In Vercel (`frontend/`), set:
   - `VITE_SUPABASE_URL=https://your-project.supabase.co`
   - `VITE_SUPABASE_ANON_KEY=your-anon-key`
   - `VITE_USE_SUPABASE=true`
3. Redeploy Vercel.
