"""Read-only checks for gallery publishing. Run with Python 3 and Pillow."""
import json
from pathlib import Path
import runpy
from tempfile import TemporaryDirectory
import unittest
from unittest.mock import patch

from PIL import Image

ROOT = Path(__file__).resolve().parents[1]
PUBLIC = ROOT / "public"
CATALOG = json.loads((PUBLIC / "assets/catalog.json").read_text())
GALLERY = runpy.run_path(str(ROOT / "tools/assets/refine-gallery.py"))


class GalleryArtTest(unittest.TestCase):
    def test_shared_previews(self):
        entries = GALLERY["unique_previews"](CATALOG)
        self.assertEqual(len(entries), len({item["thumbnail"] for item in CATALOG}))
        self.assertLess(len(entries), len(CATALOG))
        sticker = next(item for item in CATALOG if item["category"] == "sticker")
        for conflict in ({"src": "assets/other.webp"}, {"category": "paper"}):
            with self.assertRaisesRegex(ValueError, "Conflicting thumbnail"):
                GALLERY["unique_previews"]([sticker, {**sticker, **conflict}])

    def test_repeated_staging_uses_only_fresh_sprites_and_preserves_credits(self):
        main = GALLERY["main"]
        record = {"id": "frame-space", "method": "restored-original-v1.4-frame"}
        originals = json.loads(GALLERY["PROVENANCE"].read_text())
        with TemporaryDirectory() as temp:
            output = Path(temp)
            illustrated = next(item for item in CATALOG if item["id"] == "frame-2")
            stale = output / illustrated["src"]
            stale.parent.mkdir(parents=True)
            stale.write_bytes(b"obsolete")
            renders = []
            stubs = {
                "repair_sprites": lambda *args, **kwargs: [record],
                "thumbnail": lambda item, root: (item["id"], root),
                "save_webp": lambda data, *args: renders.append(data),
            }
            with patch("sys.argv", ["refine-gallery.py", "--output", temp]), patch.dict(main.__globals__, stubs):
                main()
                first_run = renders.copy()
                renders.clear()
                main()
            self.assertCountEqual(renders, first_run)
            self.assertEqual(len(renders), len({item["thumbnail"] for item in CATALOG}))
            self.assertEqual(dict(renders)["frame-2"], PUBLIC)
            self.assertEqual(dict(renders)["frame-space"], output)
            updated = json.loads((output / GALLERY["PROVENANCE"].name).read_text())
            self.assertEqual(updated, [record if item["id"] == record["id"] else item for item in originals])

    def test_illustrated_frames_keep_the_drawing_visible(self):
        for item in CATALOG:
            if item["category"] != "frame" or item["quality"] != "original-imagegen-text-only":
                continue
            with self.subTest(frame=item["id"]), Image.open(PUBLIC / item["src"]) as image:
                self.assertEqual(image.size, (item["width"], item["height"]))
                self.assertLess(GALLERY["aperture"](image), .005)
                # The engine leaves the middle of its nine-slice frame open.
                # Check that this cutout won't take a bite out of the art.
                w, h = image.size
                inset = round(min(w, h) * .28)
                alpha = image.getchannel("A")
                self.assertGreater(alpha.getextrema()[1], 200)
                self.assertLess(alpha.crop((inset, inset, w-inset, h-inset)).getextrema()[1], 32)
                if "frameRepeatY" in item:
                    start, end = item["frameRepeatY"]
                    self.assertTrue(0 < start < end < h)
                    self.assertLess(alpha.crop((inset, start, w-inset, end)).getextrema()[1], 32)
                self.assertFalse(GALLERY["repair_sprites"]([item], None, None, frames_only=True))

    def test_frames_only_refreshes_previews_without_replacing_illustrations(self):
        main = GALLERY["main"]
        previews = []
        stubs = {
            "thumbnail": lambda item, root: (item["id"], root),
            "save_webp": lambda data, *args: previews.append(data),
        }
        with TemporaryDirectory() as temp, patch.dict(main.__globals__, stubs):
            with patch("sys.argv", ["refine-gallery.py", "--frames-only", "--output", temp]):
                main()
            expected = [(item["id"], PUBLIC) for item in CATALOG if item["category"] == "frame"]
            self.assertCountEqual(previews, expected)
            self.assertEqual(json.loads((Path(temp) / "catalog.json").read_text()), CATALOG)
            credits = GALLERY["PROVENANCE"]
            self.assertEqual(json.loads((Path(temp) / credits.name).read_text()), json.loads(credits.read_text()))

    def test_sticker_silhouettes_have_clear_margins_and_match_catalog_sizes(self):
        for item in CATALOG:
            if item["category"] != "sticker" or item["quality"] != "original-imagegen-text-only":
                continue
            with self.subTest(sticker=item["id"]), Image.open(PUBLIC / item["src"]) as image:
                w, h = image.size
                self.assertEqual((w, h), (item["width"], item["height"]))
                bounds = image.getchannel("A").point(lambda a: 255 if a > 12 else 0).getbbox()
                self.assertIsNotNone(bounds)
                left, top, right, bottom = bounds
                self.assertGreaterEqual(min(left, top, w-right, h-bottom), 4)
                self.assertGreater(max((right-left)/w, (bottom-top)/h), .75)

    def test_static_stamp_cells_have_visible_art_and_clear_edges(self):
        for item in CATALOG:
            if item.get("fairyMode") != "static":
                continue
            for group in item["fairyGroups"]:
                for file in group["frames"]:
                    with self.subTest(frame=file), Image.open(PUBLIC / file) as image:
                        w, h = image.size
                        self.assertEqual((w, h), (group["width"], group["height"]))
                        # Ignore faint antialiasing while detecting clipped neighbours.
                        bounds = image.getchannel("A").point(lambda a: 255 if a > 35 else 0).getbbox()
                        self.assertIsNotNone(bounds)
                        left, top, right, bottom = bounds
                        self.assertGreater(min(left, top, w-right, h-bottom), 0)


if __name__ == "__main__":
    unittest.main()
