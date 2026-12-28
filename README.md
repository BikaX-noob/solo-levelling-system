# THE SYSTEM // Player HUD — Solo Levelling System

A Solo Leveling-inspired daily quest app for Bikash Kalita. Start at Level 1,
E-Rank, **Weakest Hunter**; complete hardcore daily/weekly/monthly/emergency
quests randomised from real goals (fitness, study mastery, flute side quest,
discipline, proper diet, mental peace, partner quality time), gain EXP and
gold, open reward boxes, fight goal-themed monsters, and evolve the interface:
Lv.10 Player → Lv.25 Necromancer → Lv.50 Shadow Lord (ARISE) → Lv.100 Shadow Monarch.

Built with Next.js (App Router, TypeScript) + Supabase. Design: dark navy/black,
cyan/electric-blue glow, scanlines, clipped angular panels, `>_` terminal emblem,
Orbitron headings + Share Tech Mono labels, 4-stage awakening onboarding
(Identity → Assessment → Goals → Confirm).

## Run locally

```bash
npm install
npm run dev
```

Without Supabase env vars the app runs in **simulation/local mode**: progress is
saved in the browser's localStorage. It works immediately on Vercel this way.

## Enable Supabase cloud sync (any device)

1. Create a project at [supabase.com](https://supabase.com).
2. In the Supabase dashboard open **SQL Editor**, paste and run
   [`supabase/schema.sql`](supabase/schema.sql). This creates the
   `player_state` table with Row Level Security (each player only accesses
   their own record).
3. In **Project Settings → API**, copy the Project URL and the `anon` public key.
4. Add them as environment variables (locally in `.env.local`, and in Vercel
   under **Project → Settings → Environment Variables**):

   ```
   NEXT_PUBLIC_SUPABASE_URL=https://your-project-ref.supabase.co
   NEXT_PUBLIC_SUPABASE_ANON_KEY=your-anon-public-key
   ```

5. Redeploy. Open the app → Home → Player Record → Register / Sign In.
   Progress then syncs to Supabase and follows you across devices.
   (In Supabase **Authentication → Providers**, email/password is on by default;
   you may disable "Confirm email" for instant sign-up during personal use.)

Never commit real keys. `.env.example` shows the variable names only; the anon
key is safe for the browser because RLS protects the data.

## Offline mode (PWA)

Open the app **once with internet** on each device (and sign in once there).
The service worker (`public/sw.js`) precaches the app shell, the hashed
Next.js assets and the HUD fonts, so afterwards the System opens and plays
fully offline — quests, stats, inventory, shop, monsters, everything.
Optionally install it: browser menu → **Install app / Add to Home Screen**.

- Every action saves instantly to `localStorage` with a `lastModified`
  timestamp and a dirty flag (`solo-levelling-state-meta`).
- The HUD shows the state: **OFFLINE MODE**, **SYNCING**, **SYNCED**, etc.
- On reconnect, the local timestamp is compared with the cloud row's
  `updated_at`; the newer record wins. Offline progress uploads, and a stale
  device downloads instead of overwriting newer progress.
- A previously signed-in device opens offline with its cached session/local
  record. A brand-new device still needs internet for its first sign-in.

## Deploy on Vercel

1. Push this repo to GitHub.
2. In Vercel: **Add New → Project → Import** the repo. Framework preset:
   Next.js (auto-detected). No build settings to change.
3. Add the two Supabase env vars above (optional — local mode works without).
4. Deploy. Every push to `main` redeploys automatically.

## Mechanics summary

- Daily quests reset at midnight Asia/Kolkata; randomised pools per stat
  (STR/AGI/INT/VIT/CHA), Jinwoo grind scaling to 100/100/100/10 km, secret quest.
- Emergency quest spawns at a random hour; complete before midnight.
- Missed days trigger a penalty quest and streak reset (Penalty Shield / Rest
  Token protect you). Partial credit via the HALF button — honesty is the game.
- Level up: +3 stat points, Random Reward Box, HP/MP restored; shadow army
  unlocks at Lv.10/25/50/100.
- Inventory with rarity items/equipment, shop with daily deals, sell monster
  drops, real-life reward shelf priced in gold.
- Monsters/bosses: animated stat-based combat, MP cost, daily fight limit,
  weekly boss cooldown, drops. Losing costs fatigue, never EXP.
- Progress: EXP/day bars, stat radar, cumulative EXP curve, completion heatmap.
- System messages scold laziness and praise consistency — stern, never abusive.
  Mental-peace quests never carry harsh penalties. Stop exercise if pain/dizziness.
