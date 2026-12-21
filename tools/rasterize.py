#!/usr/bin/env python3
"""Offline backend for Ember Cirrus Flight's display list.

Reads {"width":1280,"height":800,"ops":[...]} JSON on stdin and writes a
JPEG to the path in argv[1]. The ops come from game/src/scene.js — the exact
list the browser paints on Canvas2D — so screenshots are real renders of
the game's own code, supersampled 2x for clean edges.
"""
import json
import sys

from PIL import Image, ImageDraw, ImageFilter, ImageFont

SS = 2  # supersample factor
FONT_CANDIDATES = [
    "/usr/share/fonts/truetype/dejavu/DejaVuSans-Bold.ttf",
    "/usr/share/fonts/truetype/dejavu/DejaVuSans.ttf",
]
_font_cache = {}


def font(size, weight):
    key = (int(size), weight)
    if key not in _font_cache:
        path = FONT_CANDIDATES[0] if weight >= 700 else FONT_CANDIDATES[-1]
        try:
            _font_cache[key] = ImageFont.truetype(path, int(size))
        except OSError:
            _font_cache[key] = ImageFont.load_default()
    return _font_cache[key]


def hex_rgba(color, alpha):
    if color is None:
        return None
    c = color.lstrip("#")
    r, g, b = (int(c[i:i + 2], 16) for i in (0, 2, 4))
    return (r, g, b, int(max(0.0, min(1.0, alpha)) * 255))


def lerp_color(a, b, t):
    return tuple(int(a[i] + (b[i] - a[i]) * t) for i in range(3))


def main():
    out_path = sys.argv[1]
    payload = json.load(sys.stdin)
    w, h = payload["width"], payload["height"]
    W, H = w * SS, h * SS
    img = Image.new("RGBA", (W, H), (29, 42, 94, 255))

    def overlay():
        layer = Image.new("RGBA", (W, H), (0, 0, 0, 0))
        return layer, ImageDraw.Draw(layer)

    for op in payload["ops"]:
        t = op["t"]
        alpha = op.get("alpha", 1)
        if t == "vgrad":
            x, y = op["x"] * SS, op["y"] * SS
            gw, gh = op["w"] * SS, op["h"] * SS
            stops = [(at, hex_rgba(c, 1)[:3]) for at, c in op["stops"]]
            strip = Image.new("RGBA", (1, max(1, int(gh))))
            px = strip.load()
            for row in range(strip.height):
                f = row / max(1, strip.height - 1)
                for i in range(len(stops) - 1):
                    if stops[i][0] <= f <= stops[i + 1][0]:
                        span = max(1e-6, stops[i + 1][0] - stops[i][0])
                        col = lerp_color(stops[i][1], stops[i + 1][1], (f - stops[i][0]) / span)
                        break
                else:
                    col = stops[-1][1]
                px[0, row] = col + (int(alpha * 255),)
            img.alpha_composite(strip.resize((max(1, int(gw)), max(1, int(gh)))), (int(x), int(y)))
        elif t == "glow":
            r = op["r"] * SS
            size = max(2, int(r * 2))
            glow = Image.new("RGBA", (size, size), (0, 0, 0, 0))
            gd = ImageDraw.Draw(glow)
            col = hex_rgba(op["color"], 1)
            steps = 26
            for i in range(steps, 0, -1):
                rr = r * i / steps
                a = int(alpha * 255 * (1 - i / steps) ** 1.6)
                gd.ellipse([r - rr, r - rr, r + rr, r + rr], fill=col[:3] + (a,))
            glow = glow.filter(ImageFilter.GaussianBlur(radius=max(1, r * 0.06)))
            img.alpha_composite(glow, (int(op["x"] * SS - r), int(op["y"] * SS - r)))
        elif t == "rect":
            if not op.get("fill"):
                continue
            layer, d = overlay()
            box = [op["x"] * SS, op["y"] * SS, (op["x"] + op["w"]) * SS, (op["y"] + op["h"]) * SS]
            d.rounded_rectangle(box, radius=(op.get("r") or 0) * SS, fill=hex_rgba(op["fill"], alpha))
            img.alpha_composite(layer)
        elif t == "poly":
            layer, d = overlay()
            pts = [(x * SS, y * SS) for x, y in op["pts"]]
            if op.get("fill"):
                d.polygon(pts, fill=hex_rgba(op["fill"], alpha))
            if op.get("stroke"):
                d.line(pts + [pts[0]], fill=hex_rgba(op["stroke"], alpha),
                       width=max(1, int(op.get("lw", 1) * SS)), joint="curve")
            img.alpha_composite(layer)
        elif t == "ellipse":
            layer, d = overlay()
            box = [(op["x"] - op["rx"]) * SS, (op["y"] - op["ry"]) * SS,
                   (op["x"] + op["rx"]) * SS, (op["y"] + op["ry"]) * SS]
            if op.get("fill"):
                d.ellipse(box, fill=hex_rgba(op["fill"], alpha))
            if op.get("stroke"):
                d.ellipse(box, outline=hex_rgba(op["stroke"], alpha),
                          width=max(1, int(op.get("lw", 1) * SS)))
            img.alpha_composite(layer)
        elif t == "line":
            layer, d = overlay()
            pts = [(x * SS, y * SS) for x, y in op["pts"]]
            width = max(1, int(op.get("lw", 2) * SS))
            d.line(pts, fill=hex_rgba(op["stroke"], alpha), width=width, joint="curve")
            for x, y in (pts[0], pts[-1]):
                r = width / 2
                d.ellipse([x - r, y - r, x + r, y + r], fill=hex_rgba(op["stroke"], alpha))
            img.alpha_composite(layer)
        elif t == "text":
            layer, d = overlay()
            f = font(op["size"] * SS, op.get("weight", 700))
            anchor = {"left": "ls", "center": "ms", "right": "rs"}.get(op.get("align", "left"), "la")
            # Soft shadow, matching the canvas backend.
            d.text((op["x"] * SS, op["y"] * SS + 2 * SS), op["s"], font=f,
                   fill=(20, 10, 30, int(alpha * 140)), anchor=anchor)
            d.text((op["x"] * SS, op["y"] * SS), op["s"], font=f,
                   fill=hex_rgba(op["fill"], alpha), anchor=anchor)
            img.alpha_composite(layer)

    # Vignette, same as the browser shell.
    vig = Image.new("L", (W, H), 0)
    vd = ImageDraw.Draw(vig)
    vd.ellipse([-W * 0.22, -H * 0.34, W * 1.22, H * 1.34], fill=255)
    vig = vig.filter(ImageFilter.GaussianBlur(radius=H * 0.16))
    dark = Image.new("RGBA", (W, H), (16, 8, 28, 255))
    img = Image.composite(img, Image.blend(img, dark, 0.42), vig)

    img = img.convert("RGB").resize((w, h), Image.LANCZOS)
    img.save(out_path, "JPEG", quality=86, optimize=True)
    print(f"{out_path}: {w}x{h}")


if __name__ == "__main__":
    main()
