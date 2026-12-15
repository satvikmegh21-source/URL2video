# Surface Brief: Landing Page

## Scope
**Route:** `/` (root)
**Mode:** Persuade
**Audience:** Solo makers, vibe coders, small startup founders arriving cold (Product Hunt, Twitter/X, search, direct link)
**Job:** Understand the offer in seconds → believe it works → start the 5-step flow (URL input)

## Constraints
- Must work without JS for core message (progressive enhancement)
- First viewport must prove the mechanism, not just claim it
- Single primary CTA: "Paste your URL"
- Real proof: playable 30s output video from a real URL, shown inline
- No invented testimonials, pricing, or benchmarks

## Direction Contract

**THESIS:** One saturated colour owns the entire viewport; the interface floats as detached white capsules — objects on a lawn, not boxes in a grid. The green ground *is* the brand, not a background. This refuses the category default of white/light hero + centered copy + device mockup.

**OWN-WORLD:** Ground #82CC5C (saturated green) carries 60%+ of the surface. Ink #2F3130 (never black) for all text. White #FFFFFF capsules/pills with 999px radius for nav, CTAs, chips. Cream #F2EFE3 panels with 48px top radius for content sections. Accent discs: tomato #F0574C, cobalt #1B8FF5, yellow #F5D42B living inside white pills, never as label colour. One grotesque (Inter/Poppins-like) at two weights: 500 for UI, 600 for display at 88px/0.95 leading with -2% tracking. Body 22px/1.45. Flush-left always, no centring.

**STORY:** Visitor lands → sees saturated green world → reads flush-left headline "Turn any URL into a polished demo video in minutes" → sees real 30s video playing inline in a white capsule device frame → understands: *this records my live site for me* → pastes URL in floating nav pill CTA → enters the 5-step flow. The green never stops; it's the constant. Content panels rise as cream slabs with 48px top corners. Scroll swells green lobes. Chip crosses capsule on hover. 0.4s overshoot on all motion.

**FIRST VIEWPORT:** 1440×900 desktop. Floating capsule nav bar at 24px inset (top + sides), 999px radius, split: left = "URL2video" mark, right = detached "Paste your URL" CTA pill. Flush-left oversized display headline (88px) "Turn any URL into a polished demo video in minutes" at ~120px from top. Subcopy (22px) one line below: "Paste your link. We verify ownership. You pick pages. We record, script, voice, caption, export. 30 seconds. 1920×1080. Done." Below that, centered horizontally: a white capsule device frame (16:9, ~720px wide) playing a real 30s output video on loop, muted, with a white 40px green-disc play/pause chevron overlay. No browser chrome, no desk, no hands. The video *is* the proof.

**FORM:** Assigned direction: Seedbed Lobes (sd-seedbed-lobes). Seed reference: seed:33aad05b0034c4ab. Index 5 of grounded list. Re-roll 1 from key 3cf5ae7a4d6e3b34a0018379f23b97c8. Challenger verdicts: Depot Destination Blind (competitive), Film Cutting Bench (competitive), Alphabet Storm (declined - kept letter-as-matter), Brick Build Instructions (declined - kept stud-grid alignment), Zoo Gardens Guide Map (declined - kept single-path geometry), Category Standard (competitive). Build path: comp-led. Approved comp: .impeccable/mocks/comp-1.html (summary-led).

**FINISH:** "unreviewed and undocumented is unfinished; this build ends with the finish review, the verdict, DESIGN.md, and every shipping raster carrying its provenance"

## Open Decisions
- Real video asset for first viewport (need a sample output URL2video.mp4)
- Exact mark/logotype for "URL2video" in nav
- Whether nav stays floating or docks on scroll
- Footer content (minimal: privacy, terms, GitHub, Twitter)