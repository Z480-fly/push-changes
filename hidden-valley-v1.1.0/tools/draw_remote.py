"""Draw the VALLEY REMOTE item icon (16x16) pixel by pixel."""
import sys
from PIL import Image

PAL = {
    ".": (0, 0, 0, 0),          # transparent
    "o": (24, 22, 30, 255),     # outline
    "c": (86, 88, 102, 255),    # casing
    "h": (122, 126, 142, 255),  # casing highlight
    "s": (58, 58, 70, 255),     # casing shadow
    "f": (34, 34, 42, 255),     # screen frame
    "k": (110, 170, 255, 255),  # sky
    "u": (255, 236, 110, 255),  # sun
    "g": (98, 186, 64, 255),    # grass hill
    "d": (60, 130, 40, 255),    # dark grass
    "w": (64, 118, 228, 255),   # pond
    "r": (216, 58, 58, 255),    # red button
    "e": (92, 214, 92, 255),    # green button
    "b": (168, 170, 184, 255),  # gray button
    "a": (150, 150, 160, 255),  # antenna
    "l": (170, 255, 120, 255),  # antenna light
}

ROWS = [
    "...........l....",
    "...........a....",
    "...........a....",
    "...ooooooooooo..",
    "...ohhhhhhhhso..",
    "...ohfffffffso..",
    "...ohfkkkukfso..",
    "...ohfgkkkgfso..",
    "...ohfggkggfso..",
    "...ohfdgwgdfso..",
    "...ohfffffffso..",
    "...ohcbcccecso..",
    "...ohbbbcrccso..",
    "...ohcbcccccso..",
    "...ossssssssso..",
    "....ooooooooo...",
]

def build():
    assert len(ROWS) == 16 and all(len(r) == 16 for r in ROWS), [len(r) for r in ROWS]
    im = Image.new("RGBA", (16, 16))
    for y, row in enumerate(ROWS):
        for x, ch in enumerate(row):
            im.putpixel((x, y), PAL[ch])
    return im

if __name__ == "__main__":
    out = sys.argv[1]
    im = build()
    im.save(out)
    im.resize((256, 256), Image.NEAREST).save(sys.argv[2])
