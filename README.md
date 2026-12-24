# Poly Militia

Standalone home of **POLY MILITIA**, the low-poly jetpack deathmatch game.

This is an independent public game. Players can enter a display name and play without connecting a wallet, creating an account, or using any blockchain service.

## Creator

Created by [@Paul_cryptz](https://x.com/Paul_cryptz).

## Local development

```bash
npm install
npm run dev
```

## Build

```bash
npm run build
```

Cloudflare Pages settings:
- Production branch: `main`
- Build command: `npm run build`
- Build output directory: `dist`
- Root directory: `/`

## Global leaderboard

The Pages Function is `functions/api/poly-militia-leaderboard.js`. It expects a D1 database binding named `DB`. It creates the standalone `poly_militia_public_scores` table on first request; the SQL migration is also in `migrations/0001_poly_militia_scores.sql`.

**Use a dedicated D1 database for this standalone Pages project. Do not bind the ASE-PLAY D1 database.** The standalone leaderboard is intentionally separate from ASE-PLAY and uses player-entered names, not wallet addresses.

## Game rules for ranking

- Separate Easy, Medium and Hard boards.
- Exactly 7 bots are required for leaderboard qualification.
- Only the human player's result is submitted.
- Best result per entered player name and difficulty is retained.
- Names are 2–18 characters and may contain letters, numbers, spaces, hyphens and underscores.

## Independence

No wallet connection, wallet SDK, Asentum account, or blockchain transaction is required. The original ASE-PLAY version remains independently available at [ase-play.fun](https://ase-play.fun) and is not modified by this repository.

## Rendering pipeline

The standalone game keeps its original Canvas2D simulation and uses an optional WebGL2 compositor for the final image. The compositor builds per-frame screen-space normal/roughness/metalness maps, samples a procedural equirectangular HDR environment, and applies restrained environment lighting, screen-space reflection and contact-occlusion approximations, atmospheric depth, bloom, ACES tone mapping, optical-flow motion blur and temporal accumulation. The original Canvas2D frame remains the fallback when WebGL2 is unavailable. The Canvas2D world pass also casts height-scaled contact shadows for grounded and airborne fighters against the nearest supporting platform. Because the source game is 2D, the lighting/material pass remains image-derived: these are screen-space approximations rather than true mesh-based PBR, ray-traced reflections or full geometry-backed shadow maps.
