"""Draw the Hidden Valley pack icon: a 16x16 pixel scene scaled 4x to 64x64."""
import sys
from PIL import Image

PAL = {
    "G": (96, 168, 56, 255),    # surface grass
    "D": (134, 96, 67, 255),    # dirt
    "d": (108, 77, 52, 255),    # dark dirt
    "S": (125, 125, 125, 255),  # stone
    "s": (96, 96, 96, 255),     # dark stone
    "K": (128, 190, 255, 255),  # painted sky
    "k": (168, 214, 255, 255),  # light sky
    "C": (244, 244, 250, 255),  # cloud
    "U": (255, 232, 100, 255),  # sun
    "H": (98, 186, 64, 255),    # hill grass
    "h": (66, 140, 44, 255),    # dark hill grass
    "T": (104, 78, 48, 255),    # trunk
    "L": (52, 124, 38, 255),    # leaves
    "W": (64, 118, 228, 255),   # pond
    "w": (110, 160, 244, 255),  # pond shine
}

ROWS = [
    "GGGGGGGGGGGGGGGG",
    "DDdDDDDDDdDDDDdD",
    "SSsSSSSSsSSSSSsS",
    "SsSkkkkkkkkkkSsS",
    "SKKKKKKKKKKKUKKS",
    "SKCCCKKKKKKKKKKS",
    "SKKKKKKKKKLLKKKS",
    "SKKKKKKKKLLLLKKS",
    "SHKKKKKKKKLLKKKS",
    "SHHKKKKKKKTKKKHS",
    "SHHHHKKKKKTKKHHS",
    "ShHHHHHHHHHHHHhS",
    "ShhHHHWwWWHHHhhS",
    "ShhhhHHWWHHhhhhS",
    "SsSShhhhhhhhSSsS",
    "ssSssssSsssssSss",
]

def build():
    assert len(ROWS) == 16 and all(len(r) == 16 for r in ROWS), [len(r) for r in ROWS]
    im = Image.new("RGBA", (16, 16))
    for y, row in enumerate(ROWS):
        for x, ch in enumerate(row):
            im.putpixel((x, y), PAL[ch])
    return im.resize((64, 64), Image.NEAREST)

if __name__ == "__main__":
    im = build()
    im.save(sys.argv[1])
    im.resize((256, 256), Image.NEAREST).save(sys.argv[2])
