<div align="center">

<img src="public/icon.svg" alt="Web-Aonime Logo" width="88" />

# Web-Aonime

**A modern, dark-themed anime streaming and catalog web application.**

Built with Next.js 15 App Router, Tailwind CSS, shadcn/ui, Firebase, and a custom Artplayer + HLS.js streaming engine.

[![Next.js](https://img.shields.io/badge/Next.js_15-000000?style=for-the-badge&logo=nextdotjs&logoColor=white)](https://nextjs.org/)
[![React](https://img.shields.io/badge/React_18-20232A?style=for-the-badge&logo=react&logoColor=61DAFB)](https://react.dev/)
[![TypeScript](https://img.shields.io/badge/TypeScript-3178C6?style=for-the-badge&logo=typescript&logoColor=white)](https://www.typescriptlang.org/)
[![Tailwind CSS](https://img.shields.io/badge/Tailwind_CSS-06B6D4?style=for-the-badge&logo=tailwindcss&logoColor=white)](https://tailwindcss.com/)
[![Firebase](https://img.shields.io/badge/Firebase-FFCA28?style=for-the-badge&logo=firebase&logoColor=black)](https://firebase.google.com/)
[![Cloudflare Workers](https://img.shields.io/badge/Cloudflare_Workers-F38020?style=for-the-badge&logo=cloudflareworkers&logoColor=white)](https://workers.cloudflare.com/)

[Features](#-features) • [Tech Stack](#-tech-stack) • [Project Structure](#-project-structure) • [Getting Started](#-getting-started) • [Environment Variables](#-environment-variables) • [Proxy Setup](#-cloudflare-worker-proxy) • [Scripts](#-available-scripts)

</div>

---

## ✨ Features

### 🎬 Streaming & Video Player
- **Custom Artplayer + HLS.js Engine** — Smooth adaptive HLS streaming with custom controls, quality selection, and header-safe proxy fallback.
- **Intro & Outro Skipping** — Built-in skip markers for uninterrupted binge-watching.
- **Subtitle Sync** — WebVTT subtitle support with real-time timing offset adjustment.
- **Seamless Episode Flow** — Episode autoplay, quick episode switcher, and direct download support.

### 🔍 Discovery & Catalog
- **Spotlight & Curated Shelves** — Hero spotlight carousel, latest updates, recommendations, and related anime sections.
- **Advanced Browse & Search** — Filter, sort, and search across the catalog powered by the [Anikoto API](https://github.com/Teramoto669/anikoto-API) wrapper.
- **Hover Preview Tooltips** — Rich metadata popovers on card hover backed by a two-tier memory + `localStorage` cache with prefetching.
- **Airing Schedule** — Interactive release calendar with timezone awareness.
- **Content Filters** — Global exclusion controls to hide specific genres or content ratings.

### 👤 User Accounts, Library & Social
- **Firebase Authentication & Sync** — Cloud-synced watchlist (`Watching`, `Completed`, `On Hold`, `Dropped`), watch history, and custom accent theme colors.
- **Real-Time Comment Section** — Firestore-backed discussions with rich text formatting (bold, italic, underline, strikethrough), Discord-style `||spoiler||` masks, KLIPY GIF integration, cooldown enforcement, and optional Google reCAPTCHA v2 verification.
- **Automated Episode Tracking** — Scheduled Vercel Cron job (`/api/cron/check-episodes`) to monitor newly released episodes.

---

## 🛠 Tech Stack

| Layer | Technologies |
| :--- | :--- |
| **Framework** | [Next.js 15](https://nextjs.org/) (App Router + Turbopack), [React 18](https://react.dev/), [TypeScript](https://www.typescriptlang.org/) |
| **UI & Styling** | [Tailwind CSS](https://tailwindcss.com/), [shadcn/ui](https://ui.shadcn.com/) (Radix UI), [Lucide Icons](https://lucide.dev/), [Embla Carousel](https://www.embla-carousel.com/) |
| **Video Playback** | [Artplayer](https://artplayer.org/), [HLS.js](https://github.com/video-dev/hls.js/), `artplayer-plugin-hls-control` |
| **Backend & Data** | [Firebase](https://firebase.google.com/) (Auth & Firestore), Firebase Admin SDK, Next.js Route Handlers, [Zod](https://zod.dev/) |
| **Integrations** | [Anikoto API](https://github.com/Teramoto669/anikoto-API), [KLIPY GIF API](https://klipy.com/), Google reCAPTCHA v2, Vercel Speed Insights |
| **Proxy & Deployment** | [Cloudflare Workers](https://workers.cloudflare.com/) (`wrangler`), [Vercel](https://vercel.com/) (with Cron Jobs) |

---

## 📁 Project Structure

```text
Web-Aonime/
├── cloudflare-worker/          # Standalone Cloudflare Worker proxy for HLS streams
│   ├── proxy.js                # M3U8, TS segment, and subtitle header proxy
│   └── wrangler.toml           # Wrangler deployment config
├── public/                     # Static assets (icon.svg, robots.txt)
├── src/
│   ├── app/
│   │   ├── (main)/             # Main app layout routes
│   │   │   ├── anime/[id]/     # Anime detail pages
│   │   │   ├── browse/         # Catalog filtering & sorting
│   │   │   ├── library/        # User watchlist & watch history
│   │   │   └── search/         # Search results & sorting
│   │   ├── api/                # Internal Next.js Route Handlers
│   │   │   ├── anime/          # Anime metadata & tooltip endpoints
│   │   │   ├── auth/           # Registration validation
│   │   │   ├── cron/           # Scheduled episode checker
│   │   │   ├── proxy/          # Built-in stream proxy fallback
│   │   │   ├── watch/          # Episode stream & subtitle resolver
│   │   │   └── ...             # home, filter, search, schedule, latest, download
│   │   └── watch/[id]/         # Video player & watch experience
│   ├── components/
│   │   ├── anime/              # Cards, carousels, tooltips, comments
│   │   ├── auth/               # Login/Register modals & reCAPTCHA
│   │   ├── browse/             # Browse filter & sort UI
│   │   ├── schedule/           # Airing calendar & timezone picker
│   │   └── ui/                 # shadcn/ui primitives
│   ├── hooks/                  # Custom React hooks (router, toast, mobile, debounce)
│   └── lib/                    # API client, Firebase clients, contexts, caching, types
├── firestore.rules             # Firestore security rules
├── vercel.json                 # Vercel Cron configuration
└── .env.example                # Environment variable template
```

---

## 🚀 Getting Started

### Prerequisites

- **Node.js** 20 or higher
- **npm** (or your preferred package manager)
- A **Firebase** project (Authentication + Firestore enabled)
- A running [**Anikoto API**](https://github.com/Teramoto669/anikoto-API) instance (`API_BASE_URL`)

### Installation

1. **Clone the repository**
   ```bash
   git clone https://github.com/your-username/Web-Aonime.git
   cd Web-Aonime
   ```

2. **Install dependencies**
   ```bash
   npm install
   ```

3. **Configure environment variables**
   ```bash
   cp .env.example .env.local
   ```
   Fill in the required values in `.env.local` (see [Environment Variables](#-environment-variables) below).

4. **Start the development server**
   ```bash
   npm run dev
   ```
   > **Note:** The dev server runs with Turbopack on port **9002**.

5. **Open the app** at [http://localhost:9002](http://localhost:9002).

---

## 🔐 Environment Variables

Create a `.env.local` file based on [`.env.example`](.env.example):

| Variable | Required | Description |
| :--- | :---: | :--- |
| `API_BASE_URL` | Yes | Base URL of your [Anikoto API](https://github.com/Teramoto669/anikoto-API) instance (e.g., `https://your-api.example.com/api`). |
| `NEXT_PUBLIC_FIREBASE_API_KEY` | Yes | Firebase Web SDK API key. |
| `NEXT_PUBLIC_FIREBASE_AUTH_DOMAIN` | Yes | Firebase Auth domain (`<project-id>.firebaseapp.com`). |
| `NEXT_PUBLIC_FIREBASE_PROJECT_ID` | Yes | Firebase project ID. |
| `NEXT_PUBLIC_FIREBASE_STORAGE_BUCKET` | Yes | Firebase storage bucket. |
| `NEXT_PUBLIC_FIREBASE_MESSAGING_SENDER_ID` | Yes | Firebase messaging sender ID. |
| `NEXT_PUBLIC_FIREBASE_APP_ID` | Yes | Firebase app ID. |
| `FIREBASE_CLIENT_EMAIL` | Yes | Firebase Admin SDK service account email (server-side). |
| `FIREBASE_PRIVATE_KEY` | Yes | Firebase Admin SDK private key (server-side, escape newlines as `\n`). |
| `CF_PROXY_URL` / `NEXT_PUBLIC_CF_PROXY_URL` | Optional | Deployed Cloudflare Worker URL for proxying CORS-restricted HLS streams. |
| `CRON_SECRET` | Optional | Secret token securing the `/api/cron/check-episodes` Vercel Cron endpoint. |
| `NEXT_PUBLIC_RECAPTCHA_SITE_KEY` | Optional | Google reCAPTCHA v2 site key (leave empty to disable CAPTCHA). |
| `RECAPTCHA_SECRET_KEY` | Optional | Google reCAPTCHA v2 server secret key. |
| `NEXT_PUBLIC_KLIPY_API_KEY` | Optional | API key for KLIPY GIF picker in the comment section. |

---

## 🌐 Cloudflare Worker Proxy

Many HLS (`.m3u8`) streams enforce strict `Origin` or `Referer` headers and block direct browser playback via CORS. Web-Aonime includes a lightweight Cloudflare Worker proxy in [`cloudflare-worker/`](cloudflare-worker/) that securely proxies manifests, `.ts` video segments, and subtitles.

> Cloudflare Workers' free tier includes **100,000 requests/day** with unlimited bandwidth.

### Deploy Your Own Proxy

1. Navigate to the worker directory:
   ```bash
   cd cloudflare-worker
   ```
2. Deploy with Wrangler:
   ```bash
   npx wrangler deploy
   ```
3. Add your deployed worker URL to `.env.local`:
   ```env
   CF_PROXY_URL=https://your-worker-url.workers.dev
   NEXT_PUBLIC_CF_PROXY_URL=https://your-worker-url.workers.dev
   ```

---

## 📜 Available Scripts

| Command | Description |
| :--- | :--- |
| `npm run dev` | Starts the Next.js development server with Turbopack on port `9002`. |
| `npm run build` | Creates an optimized production build. |
| `npm run start` | Runs the production server. |
| `npm run lint` | Runs ESLint via `next lint`. |
| `npm run typecheck` | Runs TypeScript type checking (`tsc --noEmit`). |

---

## ☁️ Deployment

Web-Aonime is ready to deploy on **Vercel**:

1. Import the repository in Vercel and configure all [Environment Variables](#-environment-variables).
2. Deploy your `firestore.rules` to Firebase Firestore.
3. [`vercel.json`](vercel.json) automatically registers a daily cron job (`0 0 * * *`) hitting `/api/cron/check-episodes`—ensure `CRON_SECRET` is configured in your Vercel project settings.
