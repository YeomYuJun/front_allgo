# Self-hosted web fonts

Source: Google Fonts. The woff2 files are byte-identical to what fonts.gstatic.com serves.
Self-hosted so no visitor IP is sent to Google servers; nothing here is fetched from a third party.

All three families are licensed under the SIL Open Font License 1.1. None of them declares a
Reserved Font Name. Which license file covers which woff2:

| font files | license |
| --- | --- |
| `archivo-latin.woff2`, `archivo-latin-ext.woff2` | `OFL-Archivo.txt` - Copyright 2020 The Archivo Project Authors |
| `spacemono-400-*.woff2`, `spacemono-700-*.woff2` | `OFL-SpaceMono.txt` - Copyright 2016 The Space Mono Project Authors |
| `newsreader-italic-400-*.woff2` | `OFL-Newsreader.txt` - Copyright 2020 The Newsreader Project Authors |

These license files are served alongside the fonts so the license travels with the redistributed
font software, as OFL 1.1 requires.

Only the `latin` and `latin-ext` subsets are kept. Archivo is a variable font, so one file per
subset covers weights 400-800. The `unicode-range` rules in `src/assets/css/fonts.css` are what
tell the browser which subset to actually download.

To regenerate: request the Google Fonts CSS with a modern browser User-Agent, take the woff2 URLs
from the blocks marked `/* latin */` and `/* latin-ext */`, download them, then update the `src:`
paths in `src/assets/css/fonts.css`.

    curl -s -H "User-Agent: Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0 Safari/537.36" \
      "https://fonts.googleapis.com/css2?family=Archivo:wght@400;500;600;700;800&family=Space+Mono:wght@400;700&family=Newsreader:ital@1&display=swap"

Every file must start with the woff2 signature `wOF2`. If it does not, the download was wrong.
