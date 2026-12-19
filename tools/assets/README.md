# Asset tools

- `asset-distribution.mjs`: load the common release catalog and generate the browser index.
- `runtime-assets.mjs` copies the indexed artwork and two brush grains directly, skipping unreferenced files and failing if a required image is missing
- `publish-store-art.mjs`: publish local generated masters into category-specific sprite and thumbnail directories.
- `audit-store-art.mjs`: inspect generated sprite sheets for transparent margins, empty cells and distinct animation frames.
- `manifests/`: prompts, expected grouping contracts and generation provenance.

Run publishing and auditing from the repository root:

```sh
node tools/assets/audit-store-art.mjs
node tools/assets/publish-store-art.mjs
```

Publishing requires the original masters under `local-only/store-art/masters/` and Sharp (set `LUOYE_SHARP` if necessary). Normal application builds only need the checked-in runtime assets and catalogs.

Build entrypoints remain in `tools/` so existing npm, Android and CI commands keep their paths. Older one-off art generators remain in their existing locations; this directory owns the current store/community material workflow.

The gallery quality pass regenerates thumbnail framing for the common
catalog and repairs damaged frames and the blue-smoke sprite sheet.
Build the staged output with Pillow installed:

```sh
python3 tools/assets/refine-gallery.py --output build/art-quality/staged
```

The optional `--masters` path defaults to `local-only/gallery-quality/masters/`.
Only sprites regenerated in this run are read from staging. Other previews
always use the originals in `public/`. Use a fresh directory when copying a
whole output tree for publication. Stickers and magic stamps can share a thumbnail
when the source and preview style match. Conflicting writes fail before rendering

The full gallery pass uses two restored frames and the blue-smoke sheet.
`--frames-only` refreshes all frame previews from the checked-in sprites.
All 41 numbered slots now contain original illustrations, so the historical
procedural renderer skips them. Keep the original ID, size and image paths
when replacing artwork. The current frame and sticker credits, prompts and
SHA-256 hashes live in `manifests/gallery-quality-provenance.json`.
An `aliases` entry records each linked stamp, including separately sized files

For portrait paper, `frameRepeatY` optionally marks the start and end rows of
a repeatable strip on both sides, in source pixels. Choose boundaries that
avoid cutting through objects and leave the middle transparent. Omit the
field for illustrations with no safe repeating segment

For a replacement stamp, record its group, frame and source in the catalog's
`repairs`. The four nature stamps use the 2×2 sheet in `manifests/rights-redraw.json`,
indexed from zero in row order. The older store publisher skips sheets with
replacement masters or source commits, since it would overwrite all cells and the cover

Run `python3 tests/gallery_art_test.py` with Pillow to check shared previews,
transparent frame openings and the edges of every static stamp without any local masters

`compact-still-art.py` stages smaller WebP originals for colored backgrounds and
static stickers. It requires Pillow, NumPy and a `cwebp` build that accepts WebP
input. Use freshly published originals as the source to avoid another lossy pass
over files that have already been compressed.

```sh
python3 tools/assets/compact-still-art.py --source public --output build/still-art
```

The staging directory contains only candidates that pass the size, alpha and
pixel-similarity checks, plus `report.json`. Review the report and copy the
accepted `assets/` files into `public/assets/`. The regular application build
uses the checked-in files directly.
