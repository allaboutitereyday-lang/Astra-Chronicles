# Astra Chronicles

An AI-driven visual novel and RPG. You create a character, pick a world, and play
turn by turn: a language model writes each scene, while the game's own rules keep
track of stats, loot, quests, companions and combat. Six worlds ship with the game
(Astra Chronicles, Ash & Velvet, Starfall Labyrinth, Port Solaris, Sovereign Spire and
Neon Eclipse), and you can create your own.

Built with Next.js 16, React 19 and Tailwind 4. It runs in the browser or as a Windows
desktop app.

## Quick start

Needs Node.js 20.9 or newer (developed on 24) and npm.

```bash
npm install
cp .env.example .env.local   # then fill it in (see below)
npm run dev
```

Open http://localhost:3000. The game asks for an **access key** on first visit; it must
be one of the keys you configure below.

### Settings (`.env.local`)

| Variable | Needed | What it does |
| --- | --- | --- |
| `OPENROUTER_API_KEY` | Yes | Your [OpenRouter](https://openrouter.ai/keys) key. All story, choice and image calls go through it. |
| `ALLOWED_USERS` | Yes, unless you use the file | Access keys players type in, e.g. `{"MY-KEY":{"name":"Sam","maxTurns":0,"role":"tester"}}` (`maxTurns` 0 = unlimited). Or put the same JSON in `data/allowed_users.json`. |
| `NEXT_PUBLIC_SUPABASE_URL`, `NEXT_PUBLIC_SUPABASE_ANON_KEY` | No | Supabase cross-device saves. Without them, saves sync through the built-in `/api/cloud-sync`. Run `supabase/schema.sql` first. |
| `COMFYUI_URL` | No | A local ComfyUI server for character art (default `http://127.0.0.1:8188`). |

The server also has code for a local [Ollama](https://ollama.com) server
(`http://127.0.0.1:11434`), but the game's model settings currently always choose the
cloud, so an OpenRouter key is needed to play.

## How a turn works

1. The play page sends the player's action to `POST /api/turn`.
2. **Pass 1** streams the scene's prose (Claude Sonnet by default; adult scenes go to
   uncensored models). The page shows it as it arrives.
3. **Pass 2** turns the prose into game state and new choices (Gemini Flash Lite by
   default), as JSON.
4. The server checks that JSON with a schema (`lib/turnStateSchema.ts`), then the game's
   own rules decide what actually happens: loot and equipment (`lib/lootRules.ts`),
   stat limits, quests and combat.
5. Older story events are folded into a running summary (`/api/summarize-history`,
   `lib/storySummary.ts`) so long games keep their history without huge prompts.

World-specific prompt text and rules live in `lib/worlds/` (one module per world).
Model choices and retired-model replacements are in `lib/modelCatalog.ts`.

## Scripts

| Command | What it does |
| --- | --- |
| `npm run dev` | Development server |
| `npm run build` / `npm start` | Production build and server |
| `npm test` | Unit tests plus recorded turns for every world (no network, no cost) |
| `npm run test:record` | Re-record the turn fixtures against the real models (needs `OPENROUTER_API_KEY`, costs a little) |
| `npm run lint` | ESLint |
| `npm run electron:dev` | Desktop app against the dev server |
| `npm run electron:build` | Windows installer in `dist/` |
| `npm run electron:build:dir` | Unpacked desktop build in `dist/win-unpacked` (faster, for testing) |

**Recorded turns:** `tests/replay` replays real model answers from `tests/replay/fixtures`.
Each recording stores a hash of the prompt that produced it, so a prompt change makes the
test fail until you either re-record (`npm run test:record`) or, when the change is
intended and you don't want to re-record, accept the new hashes with
`UPDATE_PROMPT_HASHES=1 npm test`.

## Saves

Saves are kept in the browser's IndexedDB, mirrored to localStorage, and optionally synced
to the cloud. Every save carries a format version. To change the save format, follow the
recipe at the top of `lib/saveFormat.ts`: bump the version, add a migration, add a test.
A build that finds a save from a newer build keeps a backup before overwriting it.

## Desktop app

The desktop app runs the game's own server on the player's computer
(`http://127.0.0.1:47831`, local only) and shows it in a window.

- Build: `npm run electron:build`. This makes a self-contained Next.js server, removes
  anything that must not ship (access keys, usage records, `.env` files), and packages it.
- First launch creates, in the app's data folder (`%APPDATA%\astra-chronicles`):
  - `astra.env`: where the player puts their `OPENROUTER_API_KEY` (the app explains this
    on launch while it is missing),
  - `local-access.json`: a random access key the app gives the game automatically,
  - `data/`: usage records and synced saves,
  - `server.log`: the server's output, for troubleshooting.
- The port is fixed because saves belong to that address. If another program uses port
  47831, the app says so and quits.

## Deploy checklist

Before putting the game on a public server:

- [ ] **Secrets in the host's settings, never in git:** `OPENROUTER_API_KEY` and
      `ALLOWED_USERS` as environment variables. Keep `.env*` files and
      `data/allowed_users.json` out of git.
- [ ] **Your own access keys:** give each player their own key with a `maxTurns` budget,
      so one leaked key can't drain your OpenRouter credit.
- [ ] **A spending cap on the OpenRouter key** in the OpenRouter dashboard. This is the
      only hard stop on cost.
- [ ] **Rate limits:** the API routes limit requests per access key, and sign-in per IP
      (`lib/rateLimit.ts`). The counts are kept in memory: exact on one server, but on
      serverless hosts (Vercel) each instance counts separately, so also turn on the
      host's own rate limiting or firewall rules.
- [ ] **A trusted proxy in front:** per-IP limits read `X-Forwarded-For`, which only a
      proxy you control (or the host) sets reliably.
- [ ] **Writable data folder:** usage records and built-in cloud saves are written to
      `data/` (or `ASTRA_DATA_DIR`). On read-only or serverless hosts they fall back to
      memory and are lost on restart; use Supabase for saves there.
- [ ] **`CLOUD_SYNC_SECRET`** (added with the security fixes) set to a long random
      string, so cloud-sync sign-ins survive restarts and match on every instance.
- [ ] `npm test`, `npm run lint` and `npm run build` pass.
- [ ] Play one turn on the deployed site, and check that a wrong access key is refused.
