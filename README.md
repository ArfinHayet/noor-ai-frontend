# Noor AI — Islamic Chatbot

![Noor AI preview](public/favicon-social.png)

Noor AI is a bilingual Islamic AI assistant built to help Muslims ask questions, explore daily duas, check prayer-time information, and learn from Quran- and Hadith-oriented guidance in English and Bangla.

The app is designed as a focused Islamic knowledge companion: fast to open, mobile-friendly, installable as a PWA, and organized around common daily needs like Salah, duas, reminders, and general Islamic questions.

> Noor AI provides educational Islamic information. For personal religious rulings, always consult a qualified scholar, mufti, or local imam.

## Live App

Production URL: [https://www.noorai.online](https://www.noorai.online)

## Features

- **AI Islamic chat**: Ask questions about Quran, Hadith, Salah, Ramadan, Zakat, duas, Islamic manners, and daily practice.
- **Streaming responses**: Assistant answers stream into the chat interface for a faster, more natural experience.
- **Markdown rendering**: AI responses support structured Markdown with headings, lists, quotes, tables, and code-style formatting.
- **English and Bangla support**: Switch the UI language between English and Bangla.
- **Daily duas**: Browse and search duas by category, with Arabic text, transliteration, source, and English/Bangla meanings.
- **Prayer times**: View daily prayer-time information with a live clock, countdown, and madhab selector.
- **Responsive app shell**: Desktop sidebar, mobile drawer, mobile header, and centered chat layout.
- **Dark mode**: Theme support with persisted user preference.
- **PWA-ready**: Includes manifest and service worker registration.
- **SEO-friendly public files**: Includes sitemap, robots.txt, and llms.txt for crawlers and AI agents.

## App Sections

| Route | Purpose |
| --- | --- |
| `/` | Redirects users into the app experience |
| `/chat` | Main AI chat interface |
| `/prayer` | Prayer times, clock, countdown, and Hijri date display |
| `/dua` | Searchable daily dua collection |
| `/about` | App and developer information |
| `/settings` | Language and display preferences |

## How It Works

Noor AI is a Next.js frontend that talks to a backend chat API. When a user sends a question, the app creates a user message, starts an assistant placeholder message, and reads the response stream from the API. Incoming chunks are parsed and displayed progressively in the chat.

The chat UI then normalizes and renders the assistant response as Markdown, so long answers can be shown with readable sections, lists, Hadith quotes, and references.

The dua section uses local structured JSON data from `lib/dua-data.json`, making the dua browser fast and available without extra API calls.

## Tech Stack

- **Framework**: Next.js 15
- **UI**: React 19
- **Styling**: Inline component styles with shared app-shell CSS
- **Icons**: PrimeIcons and local icon components
- **Markdown**: `react-markdown` with `remark-gfm`
- **PWA assets**: Manifest, service worker, favicons
- **SEO assets**: Sitemap, robots.txt, llms.txt, Open Graph metadata

## Project Structure

```txt
app/
  chat/        Main AI chat route
  dua/         Daily duas route
  prayer/      Prayer times route
  about/       About route
  settings/    Settings route
components/
  AppShell.jsx Shared app layout, sidebar, headers, footer
  ui/          Reusable UI pieces
context/
  ChatContext.jsx
  LocaleContext.jsx
  ThemeContext.jsx
  UiContext.jsx
lib/
  dua-data.json
  translations.js
public/
  sitemap.xml
  robots.txt
  llms.txt
  manifest.json
```

## Getting Started

Install dependencies:

```bash
npm install
```

Run the development server:

```bash
npm run dev
```

Open:

```txt
http://localhost:3000
```

Build for production:

```bash
npm run build
```

Start the production server:

```bash
npm run start
```

## Deployment

This project is intended to deploy as a **Next.js** app on Vercel.

Recommended Vercel settings:

```txt
Framework Preset: Next.js
Build Command: npm run build
Output Directory: Next.js default
Install Command: npm install
Root Directory: repository root
```

Do not configure the output directory as `dist`; Next.js builds to `.next`.

## SEO and Crawlability

The app includes:

- `public/sitemap.xml`
- `public/robots.txt`
- `public/llms.txt`
- absolute Open Graph image URLs
- route-level metadata for major pages
- Google site verification file

After deployment, submit the sitemap in Google Search Console:

```txt
https://www.noorai.online/sitemap.xml
```

## Notes

Noor AI is an educational assistant. Islamic answers can include generated content and should be verified against qualified scholarship for personal rulings, fatwas, or sensitive religious matters.

## NoorAI Live — Khutbah Translator

Set `NEXT_PUBLIC_KHUTBAH_ENABLED=true` and use the existing
`NEXT_PUBLIC_TURNSTILE_SITE_KEY`. Start the enabled backend first. To develop
locally, set `NEXT_PUBLIC_KHUTBAH_API_BASE_URL=http://localhost:3000/api/v1` and
run the frontend on another port, for example `npm run dev -- --port 3001`.
Open `/khutbah` on localhost or HTTPS. Rebuild when changing a public
environment variable. The backend README describes migration and quota setup.

The translation picker uses the app-wide language catalog and shows languages
advertised by the Khutbah backend. It defaults to the app language when
available and keeps the selection fixed for each recording.

The translator stores a random browser token in `localStorage` on first use
so the daily 30-minute allowance still applies after a network switch. A
recording can last up to 30 minutes within the available allowance.

The page keeps microphone audio in a bounded memory queue. Offline recovery
works while the page remains open. Pause freezes the listening timer and
holds buffered audio until Resume or Stop and finish. Background recording
depends on browser and device behavior. A detected interruption marks the missing time and the page
provides an explicit Resume control. Optional transcript retention is available
only when enabled by the server and chosen before recording. Access to an
opted-in transcript stays in the same browser tab.

### QA checklist

- Trigger microphone permission approval, denial, and revocation. Verify that
  Start, Pause, Resume, Stop and Cancel release the microphone as expected.
- Compare the Arabic and all three target languages with human-reviewed
  transcripts of authorized Arabic sermons. Include Classical Arabic, Quran
  recitation, fast speech, quiet speech, echo, background crowd and silence.
- Check intentional repetitions, sentence continuation, Arabic and Urdu RTL,
  scrolling up during incoming subtitles, Arabic visibility, clipboard, and
  Clear confirmation.
- On Android Chrome and mobile Safari, try network throttling, disconnection,
  network switching, calls or device changes, screen lock, and backgrounding.
  Verify recovery, visible gaps, and a 30–45 minute session, including stop and
  drain. Use program or system audio fixtures only when authorized.
- Record first-subtitle and steady-state latency, backlog and recovery, any gaps,
  and sample translation accuracy. An API success alone cannot establish accuracy.

Use `npm run test:khutbah` for deterministic audio and queue checks and
`npm run lint` and `npm run build` for repository verification.

### Automated Chromium flow

Start the Nest/Postgres browser fixture described in the backend README. Run
`npx playwright install chromium` once, then start the local frontend with:

```bash
NEXT_PUBLIC_KHUTBAH_ENABLED=true \
NEXT_PUBLIC_KHUTBAH_API_BASE_URL=http://127.0.0.1:3148/api/v1 \
NEXT_PUBLIC_TURNSTILE_SITE_KEY=1x00000000000000000000AA \
NEXT_PUBLIC_SUPABASE_URL=http://127.0.0.1:3148 \
NEXT_PUBLIC_SUPABASE_ANON_KEY=fixture-public-key \
npm run dev -- --hostname 127.0.0.1 --port 3147
```

Run `npm run test:khutbah:browser` in another terminal. Restart the backend
fixture between runs to reset its responses. The test uses a synthetic browser
audio stream and exercises the real worklet, HTTP uploads, and transcript UI.
It also opens the Khutba admin page with fixture authentication and checks a
saved transcript and the session filters.
Use `npm run test:khutbah:browser -- --admin-only` to verify the admin flow
with a seeded session and without the synthetic microphone flow.
Use `PLAYWRIGHT_EXECUTABLE_PATH` to select an installed Chromium executable.
