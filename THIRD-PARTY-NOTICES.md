# Third-party notices

Screens ships the work below. Packages bundled from npm carry their own notices, which Matter's build collects; this file covers what Screens copies or bundles as files.

## Fonts (SIL Open Font License 1.1)

Bundled as subset variable WOFF2 files in `assets/fonts/`, each with its licence beside it (`*-OFL.txt`). Screens draws designs and their pictures with them.

| Family | Copyright | Source |
| --- | --- | --- |
| Instrument Sans | 2022 The Instrument Sans Project Authors | https://github.com/Instrument/instrument-sans |
| Inter | 2020 The Inter Project Authors | https://github.com/rsms/inter |
| Roboto | 2011 The Roboto Project Authors | https://github.com/googlefonts/roboto-classic |
| JetBrains Mono | 2020 The JetBrains Mono Project Authors | https://github.com/JetBrains/JetBrainsMono |
| Fraunces | 2018 The Fraunces Project Authors | https://github.com/undercasetype/Fraunces |
| Space Grotesk | 2020 The Space Grotesk Project Authors | https://github.com/floriankarsten/space-grotesk |
| Instrument Serif | 2022 The Instrument Serif Project Authors | https://github.com/Instrument/instrument-serif |
| Newsreader | 2020 The Newsreader Project Authors | https://github.com/productiontype/Newsreader |
| Bricolage Grotesque | 2022 The Bricolage Grotesque Project Authors | https://github.com/ateliertriay/bricolage |
| Plus Jakarta Sans | 2020 The Plus Jakarta Sans Project Authors | https://github.com/tokotype/PlusJakartaSans |
| DM Sans | 2014 The DM Sans Project Authors | https://github.com/googlefonts/dm-fonts |
| Outfit | 2021 The Outfit Project Authors | https://github.com/Outfitio/Outfit-Fonts |
| Geist Mono | 2024 The Geist Project Authors | https://github.com/vercel/geist-font |

## Lucide icons (ISC; parts MIT)

The icon catalog in `src/model/icons-lucide.json` comes from lucide-static 1.88.0 (https://github.com/lucide-icons/lucide). The licence text, verbatim:

ISC License

Copyright (c) 2026 Lucide Icons and Contributors

Permission to use, copy, modify, and/or distribute this software for any
purpose with or without fee is hereby granted, provided that the above
copyright notice and this permission notice appear in all copies.

THE SOFTWARE IS PROVIDED "AS IS" AND THE AUTHOR DISCLAIMS ALL WARRANTIES
WITH REGARD TO THIS SOFTWARE INCLUDING ALL IMPLIED WARRANTIES OF
MERCHANTABILITY AND FITNESS. IN NO EVENT SHALL THE AUTHOR BE LIABLE FOR
ANY SPECIAL, DIRECT, INDIRECT, OR CONSEQUENTIAL DAMAGES OR ANY DAMAGES
WHATSOEVER RESULTING FROM LOSS OF USE, DATA OR PROFITS, WHETHER IN AN
ACTION OF CONTRACT, NEGLIGENCE OR OTHER TORTIOUS ACTION, ARISING OUT OF
OR IN CONNECTION WITH THE USE OR PERFORMANCE OF THIS SOFTWARE.

---

The following Lucide icons are derived from the Feather project:

airplay, alert-circle, alert-octagon, alert-triangle, aperture, arrow-down-circle, arrow-down-left, arrow-down-right, arrow-down, arrow-left-circle, arrow-left, arrow-right-circle, arrow-right, arrow-up-circle, arrow-up-left, arrow-up-right, arrow-up, at-sign, calendar, cast, check, chevron-down, chevron-left, chevron-right, chevron-up, chevrons-down, chevrons-left, chevrons-right, chevrons-up, circle, clipboard, clock, code, columns, command, compass, corner-down-left, corner-down-right, corner-left-down, corner-left-up, corner-right-down, corner-right-up, corner-up-left, corner-up-right, crosshair, database, divide-circle, divide-square, dollar-sign, download, external-link, feather, frown, hash, headphones, help-circle, info, italic, key, layout, life-buoy, link-2, link, loader, lock, log-in, log-out, maximize, meh, minimize, minimize-2, minus-circle, minus-square, minus, monitor, moon, more-horizontal, more-vertical, move, music, navigation-2, navigation, octagon, pause-circle, percent, plus-circle, plus-square, plus, power, radio, rss, search, server, share, shopping-bag, sidebar, smartphone, smile, square, table-2, tablet, target, terminal, trash-2, trash, triangle, tv, type, upload, x-circle, x-octagon, x-square, x, zoom-in, zoom-out

The MIT License (MIT) (for the icons listed above)

Copyright (c) 2013-present Cole Bemis

Permission is hereby granted, free of charge, to any person obtaining a copy
of this software and associated documentation files (the "Software"), to deal
in the Software without restriction, including without limitation the rights
to use, copy, modify, merge, publish, distribute, sublicense, and/or sell
copies of the Software, and to permit persons to whom the Software is
furnished to do so, subject to the following conditions:

The above copyright notice and this permission notice shall be included in all
copies or substantial portions of the Software.

THE SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND, EXPRESS OR
IMPLIED, INCLUDING BUT NOT LIMITED TO THE WARRANTIES OF MERCHANTABILITY,
FITNESS FOR A PARTICULAR PURPOSE AND NONINFRINGEMENT. IN NO EVENT SHALL THE
AUTHORS OR COPYRIGHT HOLDERS BE LIABLE FOR ANY CLAIM, DAMAGES OR OTHER
LIABILITY, WHETHER IN AN ACTION OF CONTRACT, TORT OR OTHERWISE, ARISING FROM,
OUT OF OR IN CONNECTION WITH THE SOFTWARE OR THE USE OR OTHER DEALINGS IN THE
SOFTWARE.

## Matter's own glyphs (MIT)

The `matter:mark`, `matter:quarks`, `matter:gluon`, `matter:agent`, `matter:away`, `matter:waiting`, `matter:current`, `matter:theme`, `matter:linux`, `matter:mini-pc`, `matter:workstation`, `matter:help`, `matter:question`, `matter:link`, `matter:devices`, `matter:fast` and `matter:stop` icons are Matter's UI glyphs. Copyright (c) 2026 Matter contributors, MIT licence.

The `matter:logo` icon is Matter's mark, its `src/renderer/assets/logo.png` scaled to 128 px (`src/model/matter-logo.ts`). Copyright (c) 2026 Matter contributors, MIT licence.

Agents' engine marks (Claude, Codex, OpenCode, Pi, Antigravity) belong to their owners, so Screens doesn't bundle them; a design shows one as a picture its maker adds.

## fflate (MIT)

fflate 0.8.3 (https://github.com/101arrowz/fflate) writes and reads the `.screens` file's ZIP. The licence text, verbatim:

MIT License

Copyright (c) 2026 Arjun Barrett

Permission is hereby granted, free of charge, to any person obtaining a copy
of this software and associated documentation files (the "Software"), to deal
in the Software without restriction, including without limitation the rights
to use, copy, modify, merge, publish, distribute, sublicense, and/or sell
copies of the Software, and to permit persons to whom the Software is
furnished to do so, subject to the following conditions:

The above copyright notice and this permission notice shall be included in all
copies or substantial portions of the Software.

THE SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND, EXPRESS OR
IMPLIED, INCLUDING BUT NOT LIMITED TO THE WARRANTIES OF MERCHANTABILITY,
FITNESS FOR A PARTICULAR PURPOSE AND NONINFRINGEMENT. IN NO EVENT SHALL THE
AUTHORS OR COPYRIGHT HOLDERS BE LIABLE FOR ANY CLAIM, DAMAGES OR OTHER
LIABILITY, WHETHER IN AN ACTION OF CONTRACT, TORT OR OTHERWISE, ARISING FROM,
OUT OF OR IN CONNECTION WITH THE SOFTWARE OR THE USE OR OTHER DEALINGS IN THE
SOFTWARE.

## pixelmatch (ISC)

`look` compares a design with its reference picture using pixelmatch 8.0.0 (https://github.com/mapbox/pixelmatch), ISC licence, Copyright (c) 2025, Mapbox. It is built into `assets/measured-worker.js`, which carries the licence text at its top.

## SQLite

Screens uses better-sqlite3 13.0.3 to keep design files, Versions, waiting changes and pictures.
The following notice comes from that package’s LICENSE.

The MIT License (MIT)

Copyright (c) 2017 Joshua Wise

Permission is hereby granted, free of charge, to any person obtaining a copy
of this software and associated documentation files (the "Software"), to deal
in the Software without restriction, including without limitation the rights
to use, copy, modify, merge, publish, distribute, sublicense, and/or sell
copies of the Software, and to permit persons to whom the Software is
furnished to do so, subject to the following conditions:

The above copyright notice and this permission notice shall be included in all
copies or substantial portions of the Software.

THE SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND, EXPRESS OR
IMPLIED, INCLUDING BUT NOT LIMITED TO THE WARRANTIES OF MERCHANTABILITY,
FITNESS FOR A PARTICULAR PURPOSE AND NONINFRINGEMENT. IN NO EVENT SHALL THE
AUTHORS OR COPYRIGHT HOLDERS BE LIABLE FOR ANY CLAIM, DAMAGES OR OTHER
LIABILITY, WHETHER IN AN ACTION OF CONTRACT, TORT OR OTHERWISE, ARISING FROM,
OUT OF OR IN CONNECTION WITH THE SOFTWARE OR THE USE OR OTHER DEALINGS IN THE
SOFTWARE.

## Style Dictionary (Apache-2.0)

The code packet's Android and iOS token files are printed with Style Dictionary 5.8.0 (https://github.com/style-dictionary/style-dictionary), bundled from npm under the Apache License 2.0; its licence and NOTICE ("Style Dictionary. Copyright Style Dictionary Contributors.") travel with Matter's collected notices.

Four packages it bundles ship no licence file of their own. Their package manifests declare these licences:

| Package | Licence | Copyright |
| --- | --- | --- |
| @bundled-es-modules/deepmerge 4.3.2 (a bundle of deepmerge) | MIT | 2012 James Halliday, Josh Duff, and other contributors |
| @bundled-es-modules/memfs 4.17.0 (a bundle of memfs) | Apache-2.0 | Vadim Dalecky (streamich) and contributors |
| change-case 5.4.4 | MIT | 2014 Blake Embrey |
| path-unified 0.2.0 | MIT | Joren Broekema |

The MIT License, for the MIT packages above:

Permission is hereby granted, free of charge, to any person obtaining a copy of this software and associated documentation files (the "Software"), to deal in the Software without restriction, including without limitation the rights to use, copy, modify, merge, publish, distribute, sublicense, and/or sell copies of the Software, and to permit persons to whom the Software is furnished to do so, subject to the following conditions:

The above copyright notice and this permission notice shall be included in all copies or substantial portions of the Software.

THE SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND, EXPRESS OR IMPLIED, INCLUDING BUT NOT LIMITED TO THE WARRANTIES OF MERCHANTABILITY, FITNESS FOR A PARTICULAR PURPOSE AND NONINFRINGEMENT. IN NO EVENT SHALL THE AUTHORS OR COPYRIGHT HOLDERS BE LIABLE FOR ANY CLAIM, DAMAGES OR OTHER LIABILITY, WHETHER IN AN ACTION OF CONTRACT, TORT OR OTHERWISE, ARISING FROM, OUT OF OR IN CONNECTION WITH THE SOFTWARE OR THE USE OR OTHER DEALINGS IN THE SOFTWARE.

memfs is under the Apache License 2.0, the same text as Style Dictionary's: https://www.apache.org/licenses/LICENSE-2.0
