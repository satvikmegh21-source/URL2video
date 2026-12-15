# Product

<!-- impeccable:product-schema 1 -->

## Platform

web

## Users

**Primary:** Solo makers, vibe coders, and small startup founders building in public who need polished demo videos to sell their product but lack video editing skills or budget for professional production.

**Situation:** They've shipped or are shipping a web app/website and need a 30-second demo video for launch posts, Product Hunt, investor updates, or landing pages.

**Job:** Turn their live URL into a professional demo video in minutes, not hours — without learning video editing, writing scripts, or recording voiceovers.

## Product Purpose

URL2video transforms any public website into a polished 30-second product demo video (1920×1080, 60fps, H.264/AAC MP4) through an automated 5-step pipeline: verify ownership → discover pages → generate script → record with Screen Studio-style motion → add voiceover and captions → export.

**Success means:** A solo maker pastes their URL, verifies ownership in <5s, selects 5–7 key pages in <15s, and downloads a share-ready MP4 without touching a timeline editor.

## Positioning

The only tool that goes from live URL to finished demo video in one automated flow — no screen recording, no script writing, no voice recording, no editing. Neighboring products (Loom, Screen Studio, Descript) require manual recording; URL2video records *for* you using the live site as the source of truth.

## Operating Context

- **Input:** Public HTTPS URL of a shipped web app or marketing site
- **Verification:** DNS TXT record, meta tag, or file upload to prove ownership
- **Discovery:** Automated crawl finds main pages/features; presents as screenshot cards
- **Selection:** User picks ~5–7 pages for a 30s video; sees preview of the plan
- **Script:** AI writes ~70-word script mapped to pages with timestamps; user edits
- **Recording:** Headless browser captures each page with smooth scroll, zoom, click ripples
- **Voiceover:** ElevenLabs (English v1) generates narration synced to script
- **Captions:** Auto-generated, synced to voiceover
- **Output:** Single 1920×1080 MP4, downloaded directly
- **Safety:** Never submits forms, clicks payments, or accesses private IPs; allowlist-only actions

## Capabilities and Constraints

**MVP (Steps 1–2):**
- URL input with ownership verification (DNS/meta/file)
- Private IP blocking (10.x, 172.16–31.x, 192.168.x, localhost)
- Public HTTPS only
- Page discovery crawl with screenshots
- Page selection UI with preview

**Full Flow (Steps 3–5):**
- AI script generation (~70 words, 30s at ~140 wpm)
- User-editable script with page-timestamp mapping
- Headless browser recording (1920×1080, 60fps)
- Screen Studio motion: smooth scroll, zoom, click ripples
- ElevenLabs voiceover (English only v1)
- Auto-captions synced to audio
- MP4 export

**Constraints:**
- Modular architecture: each step a separate service/module
- Each step testable in isolation
- Hard spending caps per session; exponential backoff
- Secrets in env vars only; never logged; rotate on leak
- Free tier: 1 watermarked preview lifetime
- Paid tier: monthly subscription (TBD)

## Brand Commitments

**Name:** URL2video (working title)
**Voice:** Direct, builder-to-builder, confident but not arrogant. "We handle the boring parts so you can ship."
**Visual World:** Bold modern marketing feel (Stripe/Arc: strong typography, vibrant accents, purposeful motion) blended with warm approachable maker vibe (Notion/Raycast: soft colors, rounded corners, human touches). Persuasive on landing page; precise and calm in the app dashboard.
**Personality:** The tool a maker recommends to another maker — "just works, looks great, doesn't waste your time."

## Evidence on Hand

- PRD.md with detailed workflow, safety rules, monetization, success metrics
- No existing codebase, design system, or brand assets
- No testimonials, case studies, or press (pre-launch)

## Product Principles

1. **Source of truth is the live site** — Never invent features, prices, or claims. Record only what exists.
2. **Automation over configuration** — Sensible defaults; user only decides *what* to show, not *how* to show it.
3. **Safety by default** — Allowlist actions, block private networks, cap spending, hide secrets.
4. **Builder empathy** — Every friction point is a chance to lose them. <5s verification, <15s discovery, one-click export.
5. **Polish is the product** — The output video quality *is* the value prop. Screen Studio motion, crisp captions, natural voiceover.

## Accessibility & Inclusion

- WCAG 2.1 AA for web surfaces (landing + dashboard)
- Captions on by default in output videos
- Reduced-motion respect in UI animations
- English only for v1 (voiceover + UI); i18n planned post-v1