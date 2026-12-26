# Autumn Wanderer, with assets

An experiment: [Autumn Wanderer](https://github.com/zsombornagy/autumn-wanderer) makes every model, texture and sound with code. This is the same valley and the same renderer, but with **scanned materials, rocks and ferns, photographed leaves and recorded footsteps** where they help. The question: how much closer to real does it get?

- **With assets:** https://zsombornagy.github.io/autumn-wanderer-assets/
- **Made by code only:** https://zsombornagy.github.io/autumn-wanderer/

It started from commit `59f1ee9` of the original; how the renderer works is explained [there](https://github.com/zsombornagy/autumn-wanderer/blob/main/docs/HOW_IT_WORKS.md).

![The original, made by code alone, on the left; with scanned materials, leaves, ferns and rocks on the right](docs/compare.jpg)

The original on the left, this version on the right, from the same cameras. The assets add about 18 MB to the download.

## Rules for assets

- Only CC0 (public domain) or CC BY (free with credit) assets, since the files are in a public repo. Each one is listed in [CREDITS.md](CREDITS.md) with its source.
- The originals are not in the repo: a tool downloads them and packs what the page needs into `assets/`.

## Running it

```
npm ci
npm run build
python3 tools/serve.py     # http://localhost:8765
```

Checks: `npm run check`, `npm test`, `npm run format:check`.
