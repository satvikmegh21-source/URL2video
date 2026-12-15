# PRD: Demo Video Generator for Apps & Websites

## Vision
A tool that lets solo makers, vibe coders, and small startups create polished 30-second demo videos of their app/website to help them sell.

---

## Target Customers
- **Solo makers** building in public
- **Vibe coders** shipping fast
- **Small startups** needing marketing assets without video editing skills

---

## Core Workflow (MVP: Steps 1–2 Only)

### Step 1: URL Input & Ownership Verification
- User pastes their website/app URL
- Tool verifies ownership (DNS check, meta tag, or file upload)
- Block local/private network addresses (10.x, 172.16–31.x, 192.168.x, localhost)
- Only public HTTPS URLs allowed

### Step 2: Page Discovery & Selection
- Crawl the site to find main pages & features
- Present discovered pages as selectable cards with screenshots
- User picks which pages/features to include in the 30s video
- Max ~5–7 pages for a 30s video

---

## Future Steps (Post-MVP)

### Step 3: AI Script Generation
- AI writes a ~70-word script (30s at ~140 wpm)
- User can edit/regenerate script
- Script maps to selected pages with timestamps

### Step 4: Automated Recording
- Headless browser records each selected page
- Smooth scrolling, zooms, click ripples
- Screen Studio style: 1920×1080, 60fps, H.264/AAC MP4

### Step 5: Voiceover & Captions
- AI voiceover (ElevenLabs or similar) — English only for v1
- Auto-generated captions synced to voiceover
- User downloads final MP4

### Login-Protected Pages
- User uploads a screen recording of the authenticated flow
- Tool stitches it in at the right timestamp

---

## Safety Rules (Non-Negotiable)
| Rule | Enforcement |
|------|-------------|
| Never buy, delete, send, sign up while recording | Allowlist of safe actions; block forms/payments |
| Don't invent features, reviews, prices, claims | Record only what's on the page; no hallucination |
| Only open public websites | DNS resolve → reject private IPs, localhost |
| Keep secret keys hidden | Env vars only; never log; rotate on leak |
| Limit spending & retries | Hard caps per session; exponential backoff |

---

## Monetization (Build Last)
- **Free tier**: 1 watermarked preview per person (lifetime)
- **Paid tier**: Monthly subscription with N videos/month (TBD)

---

## Technical Constraints
- **Output**: Single 30s landscape MP4 (1920×1080)
- **Language**: English only (v1)
- **Architecture**: Modular — each step is a separate service/module
- **Testing**: Each step must be testable in isolation before moving on

---

## Success Metrics (MVP)
- [ ] Step 1: URL → verified ownership in <5s
- [ ] Step 2: URL → discovered pages with screenshots in <15s
- [ ] User can select pages and see a preview of the plan
- [ ] No false positives on private URL blocking
- [ ] Zero secret leaks in logs

---

## Out of Scope (v1)
- Portrait/square aspect ratios
- Multi-language voiceovers
- Team collaboration
- Brand customization (fonts, colors, logo)
- Analytics/dashboard
- API access

---

## Build Order
1. **Step 1** — URL input + ownership verification + private IP blocking
2. **Step 2** — Page discovery + screenshot + selection UI
3. **Test with real users** ← **STOP HERE FOR FEEDBACK**
4. Step 3 — Script generation
5. Step 4 — Recording engine
6. Step 5 — Voiceover + captions + export
7. Monetization