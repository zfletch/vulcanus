"""Restore the regular Tinos breve anchors from its 3b4482a9 design sources.

Run once with fontTools[woff] 4.60.2 using the upstream Tinos-Regular.woff2
as input and app/fonts/tinos-3b4482a9/Tinos-Regular-stacked.woff2 as output.
Normal Vulcanus builds use the checked-in result.
"""
import argparse
from hashlib import sha256
from pathlib import Path

from fontTools.otlLib.builder import buildAnchor, buildLookup, buildMarkBasePosSubtable
from fontTools.ttLib import TTFont


# Anchor29 in sources/Tinos-Regular.glyphs, in font units. The distributed
# regular face omits this Latin mark-to-base lookup. Other faces include it.
BASES = {
    "Ā": (740, 1740), "Ē": (628, 1740), "Ī": (360, 1740),
    "Ō": (760, 1740), "Ū": (760, 1740), "Ȳ": (780, 1740),
    "ā": (459, 1400), "ē": (480, 1400), "ī": (280, 1400),
    "ō": (510, 1400), "ū": (510, 1400), "ȳ": (540, 1400),
}
UPSTREAM = "990493259cd9f78dd1d1e7f697700bb450488968138251bb2c2c046d56a91548"


def restore(source, destination):
    if sha256(source.read_bytes()).hexdigest() != UPSTREAM:
        raise ValueError("Expected the original Tinos Regular 1.340 webfont")
    if source.resolve() == destination.resolve():
        raise ValueError("Use a separate output path")
    with TTFont(source, recalcTimestamp=False) as font:
        cmap = font.getBestCmap()
        # _Anchor29 on the combining breve in the same design source.
        marks = {cmap[0x0306]: (0, buildAnchor(0, 1100))}
        bases = {cmap[ord(c)]: {0: buildAnchor(x, y)} for c, (x, y) in BASES.items()}
        table = font["GPOS"].table
        subtable = buildMarkBasePosSubtable(marks, bases, font.getReverseGlyphMap())
        lookup_index = len(table.LookupList.Lookup)
        table.LookupList.Lookup.append(buildLookup([subtable], table="GPOS"))
        table.LookupList.LookupCount += 1
        mark, = [record.Feature for record in table.FeatureList.FeatureRecord if record.FeatureTag == "mark"]
        mark.LookupListIndex.append(lookup_index)
        mark.LookupCount += 1
        font.save(destination)


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("source", type=Path)
    parser.add_argument("destination", type=Path)
    args = parser.parse_args()
    restore(args.source, args.destination)
