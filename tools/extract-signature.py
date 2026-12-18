# /// script
# requires-python = ">=3.10"
# dependencies = ["pillow>=10"]
# ///
"""Cut a signature out of a rendered page and recolour it.

Takes a PNG of a page with a dark signature on a white background, finds the
ink, crops to it with a small margin and writes a PNG with a transparent
background in the chosen ink colour. Ink darkness becomes opacity, so the
anti-aliased edges stay smooth.

Usage: uv run tools/extract-signature.py page.png out.png [#hexcolour]
"""

import sys

from PIL import Image

src, dst = sys.argv[1], sys.argv[2]
colour = sys.argv[3] if len(sys.argv) > 3 else "#1f3a93"  # document-ink blue
r, g, b = (int(colour.lstrip("#")[i : i + 2], 16) for i in (0, 2, 4))

page = Image.open(src).convert("L")
# Ink strength: 0 for white paper, 255 for black ink. Ignore faint noise.
ink = page.point(lambda v: 0 if v > 235 else min(255, int((255 - v) * 1.15)))
box = ink.getbbox()
if not box:
    sys.exit("No signature found on the page.")

margin = int(0.02 * max(page.size))
box = (
    max(0, box[0] - margin),
    max(0, box[1] - margin),
    min(page.width, box[2] + margin),
    min(page.height, box[3] + margin),
)
alpha = ink.crop(box)
out = Image.new("RGBA", alpha.size, (r, g, b, 0))
out.putalpha(alpha)
out.save(dst, optimize=True)
print(f"Saved {dst}: {out.width}x{out.height}px, colour {colour}")
