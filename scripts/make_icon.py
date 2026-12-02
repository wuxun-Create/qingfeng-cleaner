#!/usr/bin/env python
"""生成应用图标 build/app.ico（多尺寸）。

图形：深色圆角方块 + 三条白色风纹。
每条风纹是一条连续的贝塞尔曲线：水平延伸后在末端平滑上卷/下卷，
比起"直线 + 圆弧"的拼接，曲线在拐点处不会出现生硬的缺口。
"""

from __future__ import annotations

import os

from PIL import Image, ImageDraw

SIZES = [16, 24, 32, 48, 64, 128, 256]
BG = (28, 28, 31, 255)
FG = (255, 255, 255, 255)
OUT = os.path.join(os.path.dirname(os.path.dirname(os.path.abspath(__file__))), "build", "app.ico")

BASE = 40.0  # 设计基准尺寸


def _bezier(points: list[tuple[float, float]], steps: int = 40) -> list[tuple[float, float]]:
    """任意阶贝塞尔曲线的采样点。"""
    pts = list(points)
    out: list[tuple[float, float]] = []
    for i in range(steps + 1):
        t = i / steps
        cur = list(pts)
        while len(cur) > 1:
            nxt = []
            for j in range(len(cur) - 1):
                x = cur[j][0] * (1 - t) + cur[j + 1][0] * t
                y = cur[j][1] * (1 - t) + cur[j + 1][1] * t
                nxt.append((x, y))
            cur = nxt
        out.append(cur[0])
    return out


def _draw(size: int) -> Image.Image:
    # 超采样：先按 8 倍画，再缩回去，边缘才不会有锯齿
    render = size * 8 if size < 128 else 2048
    rs = render / BASE

    img = Image.new("RGBA", (render, render), (0, 0, 0, 0))
    d = ImageDraw.Draw(img)

    d.rounded_rectangle([0, 0, render - 1, render - 1], radius=max(2, int(round(9 * rs))), fill=BG)

    stroke = max(2, int(round(2.6 * rs)))

    def wind(points: list[tuple[float, float]]) -> None:
        """把设计坐标的贝塞尔曲线画成带圆头的粗线。"""
        sampled = _bezier(points)
        scaled = [(x * rs, y * rs) for x, y in sampled]
        d.line(scaled, fill=FG, width=stroke, joint="curve")
        r = stroke / 2
        for x, y in (scaled[0], scaled[-1]):
            d.ellipse([x - r, y - r, x + r, y + r], fill=FG)

    # 第一条：横线，末端轻轻上扬（小半径，靠外）
    wind(
        [
            (9.0, 16.0),
            (16.0, 16.0),
            (23.5, 16.0),
            (28.0, 16.0),
            (29.6, 11.4),
            (25.8, 10.4),
        ]
    )

    # 第二条：更长，末端向下轻卷
    wind(
        [
            (9.0, 22.0),
            (18.0, 22.0),
            (26.5, 22.0),
            (31.0, 22.0),
            (32.2, 26.6),
            (28.4, 27.4),
        ]
    )

    # 第三条：短收尾
    wind(
        [
            (9.0, 28.0),
            (12.5, 28.0),
            (15.8, 28.0),
            (17.4, 28.0),
            (17.8, 28.0),
            (18.0, 28.0),
        ]
    )

    return img.resize((size, size), Image.LANCZOS)


def main() -> int:
    os.makedirs(os.path.dirname(OUT), exist_ok=True)

    frames = [_draw(s) for s in SIZES]
    largest = frames[-1]
    largest.save(OUT, format="ICO", sizes=[(s, s) for s in SIZES], append_images=frames[:-1])

    print(f"icon written: {OUT} ({os.path.getsize(OUT)} bytes, sizes={SIZES})")

    preview_dir = os.path.join(os.path.dirname(OUT), "icon-preview")
    os.makedirs(preview_dir, exist_ok=True)
    for s, frame in zip(SIZES, frames):
        frame.save(os.path.join(preview_dir, f"icon_{s}.png"))
    print(f"preview exported to {preview_dir}")

    return 0


if __name__ == "__main__":
    raise SystemExit(main())
