# Poly Militia

Standalone home of **POLY MILITIA**, the low-poly jetpack deathmatch game originally featured on ASE-PLAY.

This repository is a **clone**. The original game and its leaderboard integration inside `testimonypaul/ASE-PLAY_home_of_gaming_on_asentum` remain in place and are not modified by this project.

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

The Pages Function is `functions/api/poly-militia-leaderboard.js`. It expects a D1 database binding named `DB`. It creates the `poly_militia_scores` table on first request; the SQL migration is also in `migrations/0001_poly_militia_scores.sql`.

To keep one shared global leaderboard between this standalone website and ASE-PLAY, bind **the same D1 database** to `DB` in both Pages projects. A new, separate D1 database will create a separate leaderboard.

## Game rules for ranking

- Separate Easy, Medium and Hard boards.
- Exactly 7 bots are required for leaderboard qualification.
- Only the human player's result is submitted.
- Best result per wallet and difficulty is retained.
- Asentum registered primary names are shown where available; otherwise the wallet is shortened.

## Wallets

Asentum Wallet and AseVault connection are supported. The game itself remains playable without a connected wallet; a wallet is needed to submit a ranked score.

## Original ASE-PLAY listing

The existing ASE-PLAY copy remains independently available at `https://ase-play.fun`.
