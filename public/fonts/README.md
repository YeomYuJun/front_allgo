# Self-hosted web fonts

Self-hosted so no visitor IP is sent to a third-party font server; nothing here is fetched from a
third party.

All four families are licensed under the SIL Open Font License 1.1. Archivo, Space Mono and
Newsreader declare no Reserved Font Name. Pretendard declares the Reserved Font Name "Pretendard";
the files here are unmodified, so they keep that name. Which license file covers which woff2:

| font files | license |
| --- | --- |
| `archivo-latin.woff2`, `archivo-latin-ext.woff2` | `OFL-Archivo.txt` - Copyright 2020 The Archivo Project Authors |
| `spacemono-400-*.woff2`, `spacemono-700-*.woff2` | `OFL-SpaceMono.txt` - Copyright 2016 The Space Mono Project Authors |
| `newsreader-italic-400-*.woff2` | `OFL-Newsreader.txt` - Copyright 2020 The Newsreader Project Authors |
| `PretendardVariable.subset.*.woff2` | `OFL-Pretendard.txt` - Copyright 2021 Kil Hyung-jin, Reserved Font Name Pretendard |

These license files are served alongside the fonts so the license travels with the redistributed
font software, as OFL 1.1 requires.

## Archivo, Space Mono, Newsreader

Source: Google Fonts. The woff2 files are byte-identical to what fonts.gstatic.com serves.

Only the `latin` and `latin-ext` subsets are kept. Archivo is a variable font, so one file per
subset covers weights 400-800. The `unicode-range` rules in `src/assets/css/fonts.css` are what
tell the browser which subset to actually download.

To regenerate: request the Google Fonts CSS with a modern browser User-Agent, take the woff2 URLs
from the blocks marked `/* latin */` and `/* latin-ext */`, download them, then update the `src:`
paths in `src/assets/css/fonts.css`.

    curl -s -H "User-Agent: Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0 Safari/537.36" \
      "https://fonts.googleapis.com/css2?family=Archivo:wght@400;500;600;700;800&family=Space+Mono:wght@400;700&family=Newsreader:ital@1&display=swap"

## Pretendard

Source: npm `pretendard@1.3.9`. The 92 files are byte-identical to
`dist/web/variable/woff2-dynamic-subset/` in that package, and `OFL-Pretendard.txt` is its
`dist/LICENSE.txt`. Each file holds one slice of the character set (weights 45-920); the browser
downloads only the slices whose `unicode-range` matches characters on the page.

The `@font-face` blocks in `src/assets/css/fonts.css` copy `unicode-range`, `font-weight` and
`format()` from `dist/web/variable/pretendardvariable-dynamic-subset.css`. Two things differ from
that file: `font-family` is `'Pretendard'` (the name the `--sans` and `--mono` tokens use) instead
of `'Pretendard Variable'`, and `src` points to `/fonts/`.

To regenerate: run `npm pack pretendard@1.3.9`, extract the tarball, copy the woff2 files and
`LICENSE.txt`, then rebuild the Pretendard blocks from the package CSS with the two changes above.

Every file must start with the woff2 signature `wOF2`. If it does not, the download was wrong.
