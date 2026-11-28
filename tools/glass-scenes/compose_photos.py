"""将 8 张精选清冷实景摄影合成为工作台视觉资产：
1. frontend/public/assets/photos/<name>.webp：供参照图 1 字母嵌透（NIK/ON）与参照图 2 扇形白边照片卡使用的高清实景图
2. frontend/public/assets/photos/thumb-<name>.webp：供参照图 2 预设抽屉列表使用的 176x176 实景缩略图
3. frontend/public/assets/glass/<theme>-<scene>.webp：1440x1920 光学大半径柔焦雾面背景（对标参照图 1/2/3 的雾蓝灰-青灰中间调散景，无生硬线条）
"""
import random
import sys
from pathlib import Path

from PIL import Image, ImageEnhance, ImageFilter, ImageOps

ROOT = Path(__file__).resolve().parents[2]
PUBLIC = ROOT / "frontend" / "public" / "assets"
PHOTOS_OUT = PUBLIC / "photos"
GLASS_OUT = PUBLIC / "glass"

SOURCE = Path(sys.argv[1]) if len(sys.argv) > 1 else None
if not SOURCE or not SOURCE.is_dir():
    raise SystemExit("请传入摄影素材目录")

PHOTOS = [
    "sky-trees",
    "campus-lawn",
    "cool-forest",
    "alpine-lake",
    "mint-water",
    "glass-building",
    "white-studio",
    "misty-sky",
]

SCENES = {
    "entry": "misty-sky",
    "today": "sky-trees",
    "calendar": "campus-lawn",
    "statistics": "glass-building",
    "agent": "alpine-lake",
    "settings": "white-studio",
}

# 对标参照图 1 / 2 的真实色温：清冷雾钢蓝顶色 + 低饱和灰青/银雾中下调，让乳白烟灰毛玻璃呈现高级通透感
THEMES = {
    "a": {
        "top": (92, 122, 152),
        "mid": (122, 144, 162),
        "bottom": (96, 112, 126),
        "sage_glow": (146, 178, 172),
        "pearl_glow": (198, 206, 216),
        "mix": 0.58,
        "sat": 0.56,
    },
    "b": {
        "top": (76, 116, 126),
        "mid": (108, 142, 146),
        "bottom": (82, 108, 114),
        "sage_glow": (142, 186, 178),
        "pearl_glow": (194, 214, 212),
        "mix": 0.58,
        "sat": 0.55,
    },
    "c": {
        "top": (94, 108, 144),
        "mid": (124, 136, 164),
        "bottom": (92, 102, 128),
        "sage_glow": (152, 170, 196),
        "pearl_glow": (204, 208, 226),
        "mix": 0.60,
        "sat": 0.54,
    },
}


def load(name: str) -> Image.Image:
    for ext in (".jpg", ".jpeg", ".png", ".webp"):
        path = SOURCE / f"{name}{ext}"
        if path.exists():
            return ImageOps.exif_transpose(Image.open(path)).convert("RGB")
    raise SystemExit(f"缺少素材：{name}")


def three_stop_gradient(size, top, mid, bottom):
    w, h = size
    col = Image.new("RGB", (1, h))
    for y in range(h):
        t = y / max(1, h - 1)
        if t < 0.52:
            u = t / 0.52
            rgb = tuple(round(top[i] * (1 - u) + mid[i] * u) for i in range(3))
        else:
            u = (t - 0.52) / 0.48
            rgb = tuple(round(mid[i] * (1 - u) + bottom[i] * u) for i in range(3))
        col.putpixel((0, y), rgb)
    return col.resize((w, h), Image.BILINEAR)


def radial_glow(size, color, center, radius, strength):
    w, h = size
    small = Image.new("L", (72, 96), 0)
    cx, cy = center
    for y in range(96):
        for x in range(72):
            px = x / 71 * w
            py = y / 95 * h
            dx = (px - cx) / radius
            dy = (py - cy) / radius
            d = (dx * dx + dy * dy) ** 0.5
            val = max(0, round(255 * strength * (1 - min(1.0, d)) ** 2.2))
            small.putpixel((x, y), val)
    mask = small.resize((w, h), Image.BICUBIC).filter(ImageFilter.GaussianBlur(48))
    return Image.new("RGB", (w, h), color), mask


def subtle_grain(img: Image.Image, seed_val: int, amount: int = 4) -> Image.Image:
    rng = random.Random(seed_val)
    gw, gh = 360, 480
    noise = Image.new("L", (gw, gh))
    noise.putdata([128 + rng.randint(-amount, amount) for _ in range(gw * gh)])
    noise_rgb = noise.resize(img.size, Image.BILINEAR).convert("RGB")
    return Image.blend(img, noise_rgb, 0.035)


def film_grade_photo(img: Image.Image) -> Image.Image:
    # 微调实景照片对比度与冷清胶片感，使白字与字母镂空更干净通透
    graded = ImageEnhance.Color(img).enhance(0.94)
    graded = ImageEnhance.Contrast(graded).enhance(1.04)
    return graded


def main():
    PHOTOS_OUT.mkdir(parents=True, exist_ok=True)
    GLASS_OUT.mkdir(parents=True, exist_ok=True)
    cache = {}
    for name in PHOTOS:
        img = film_grade_photo(load(name))
        cache[name] = img
        mid = img.copy()
        mid.thumbnail((1080, 1080), Image.LANCZOS)
        mid.save(PHOTOS_OUT / f"{name}.webp", "WEBP", quality=86, method=6)
        thumb = ImageOps.fit(img, (176, 176), Image.LANCZOS)
        thumb.save(PHOTOS_OUT / f"thumb-{name}.webp", "WEBP", quality=84, method=6)
        print(f"photo {name}: {mid.size}")

    size = (1440, 1920)
    for theme, tone in THEMES.items():
        base_grad = three_stop_gradient(size, tone["top"], tone["mid"], tone["bottom"])
        for idx, (scene, photo) in enumerate(SCENES.items()):
            # 大半径光学散景：保留真实自然光影起伏，彻底消除生硬几何边线干扰
            src = ImageOps.fit(cache[photo], (270, 360), Image.LANCZOS, centering=(0.5, 0.38))
            soft = src.filter(ImageFilter.GaussianBlur(24)).resize(size, Image.BICUBIC)
            soft = soft.filter(ImageFilter.GaussianBlur(14))
            soft = ImageEnhance.Color(soft).enhance(tone["sat"])
            tinted = Image.blend(soft, base_grad, tone["mix"])

            # 参照图 1 左下青雾 + 右中柔珠光散景
            g1, m1 = radial_glow(size, tone["sage_glow"], (size[0] * 0.18, size[1] * 0.56), size[0] * 0.72, 0.34)
            tinted.paste(g1, (0, 0), m1)
            g2, m2 = radial_glow(size, tone["pearl_glow"], (size[0] * 0.84, size[1] * 0.44), size[0] * 0.68, 0.30)
            tinted.paste(g2, (0, 0), m2)
            g3, m3 = radial_glow(size, (224, 236, 248), (size[0] * 0.24, size[1] * 0.10), size[0] * 0.64, 0.24)
            tinted.paste(g3, (0, 0), m3)

            out = subtle_grain(tinted, seed_val=ord(theme) * 31 + idx * 17)
            out.save(GLASS_OUT / f"{theme}-{scene}.webp", "WEBP", quality=86, method=6)
            if theme == "a":
                out.save(GLASS_OUT / f"{scene}.webp", "WEBP", quality=86, method=6)
            print(f"scene {theme}-{scene}")


if __name__ == "__main__":
    main()
