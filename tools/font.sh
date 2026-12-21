#!/bin/sh
set -eu
# Debian fonts-noto-cjk, Korean face
pyftsubset /usr/share/fonts/opentype/noto/NotoSerifCJK-Bold.ttc --font-number=1 --text-file=game-db.js --flavor=woff --output-file=art/moon.woff --no-hinting
sed -n '213,215p;223,313p' /usr/share/doc/fonts-noto-cjk/copyright > art/OFL.txt
