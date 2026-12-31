# Bolo — Design System (v0.9)

Modern, mobile-first voice app. Soft surfaces, generous radius, one warm accent.

## Palette
- Background `--bg`: #F5F5F2 (light) / #0C0C0E (dark)
- Surface `--surface`: #FFFFFF / #151518, subtle #F0EFEB / #1C1C20
- Ink `--ink`: #111113 / #F4F4F1, muted #5F5E5A / #A6A5A0
- Accent `--accent` → `--accent-2`: #F0442C → #FF7A45 (brand, mic button, recording, waveform)
- Offline/ready `--ok`: #1F9D61 / #3CCB85

## Typography (self-hosted in /fonts, works under COEP)
- Display: Instrument Serif (page titles, stats, journal prompt)
- UI: Geist variable
- Timers, counts, citations: Geist Mono

## Components
- Hero recorder: 96px gradient mic button with pulse rings; live waveform either side while recording; timer + hint below; live transcript well.
- Pills: horizontally scrollable, fade-out mask at the edge (never overflow the viewport).
- Entry cards: title, clamped body, chip actions (Play, Rewrite, Copy, .md, Delete as icons).
- Mobile: frosted top bar (brand + theme), floating frosted tab bar with safe-area insets.
- Radii: 12 / 18 / 26px; pill buttons 999px. Shadows soft and layered, stronger only for modal, toast and tab bar.
- Motion: 120–300ms, cubic-bezier(.2,.8,.2,1); all animation off under prefers-reduced-motion.
