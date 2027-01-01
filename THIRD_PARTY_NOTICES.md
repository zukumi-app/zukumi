# Third-party notices

Zukumi delivers the fonts and packages below. They remain under the licences of their authors. The versions are those in `pnpm-lock.yaml` on 30 December 2026. Tools that are only used to build or test are not listed. The build adds the licence texts of all packages in the web app. People find the result under “Help”, or at `/licenses.txt`.

## Fonts

**Figtree**, Copyright 2022 The Figtree Project Authors (<https://github.com/erikdkennedy/figtree>), SIL Open Font License 1.1 (<https://openfontlicense.org>). The web app delivers the font files of `@fontsource-variable/figtree` 5.3.1. The outlines in `packages/design/src/generated/glyphs/` are generated from the same font and stay under the same licence. Its full text is [at the end](#sil-open-font-license-11).

**Source Code Pro**, © 2023 Adobe (<http://www.adobe.com/>), with Reserved Font Name “Source”, SIL Open Font License 1.1. The web app delivers three font files of `@fontsource/source-code-pro` 5.3.2 for programs on the board. The outlines in `packages/design/src/generated/glyphs/mono.ts` are generated from them and stay under the same licence.

## Web app

These packages are used directly. The packages they bring along are listed by `pnpm --filter @zukumi/web licenses list --prod`, which also names build tools.

| Package                 | Version | Licence |
| ----------------------- | ------- | ------- |
| @iconify-json/lucide    | 1.2.169 | ISC     |
| @nuxt/ui                | 4.13.3  | MIT     |
| hyphen                  | 1.14.1  | ISC     |
| idb                     | 8.0.4   | ISC     |
| nuxt                    | 4.7.1   | MIT     |
| prosemirror-inputrules  | 1.7.0   | MIT     |
| prosemirror-keymap      | 1.2.3   | MIT     |
| prosemirror-model       | 1.26.0  | MIT     |
| prosemirror-schema-list | 1.6.1   | MIT     |
| prosemirror-state       | 1.4.4   | MIT     |
| prosemirror-view        | 1.45.0  | MIT     |
| tailwindcss             | 4.3.5   | MIT     |
| vue                     | 3.5.48  | MIT     |
| yjs                     | 13.6.33 | MIT     |
| zod                     | 4.6.7   | MIT     |

### Icons

Zukumi draws its own icons. The build also contains some icons from [Lucide](https://github.com/lucide-icons/lucide), which Nuxt UI names as its defaults, and 71 of the signs a team can choose. Lucide is under the ISC License, some of its icons are derived from Feather and under the MIT License:

```text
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
```

### Hyphenation patterns

The package `hyphen` contains patterns of the [hyph-utf8 project](https://github.com/hyphenation/tex-hyphen) without their notices. The web app delivers two of them.

**German, reformed spelling** (`hyph-de-1996`), Copyright (c) 2013-2024 Stephan Hennig, Werner Lemberg, Günter Milde, Sander van Geloven, Georg Pfeiffer, Gisbert W. Selke, Tobias Wendorf, Keno Wehr, MIT License:

> Permission is hereby granted, free of charge, to any person obtaining a copy of this software and associated documentation files (the “Software”), to deal in the Software without restriction, including without limitation the rights to use, copy, modify, merge, publish, distribute, sublicense, and/or sell copies of the Software, and to permit persons to whom the Software is furnished to do so, subject to the following conditions:
>
> The above copyright notice and this permission notice shall be included in all copies or substantial portions of the Software.
>
> THE SOFTWARE IS PROVIDED “AS IS”, WITHOUT WARRANTY OF ANY KIND, EXPRESS OR IMPLIED, INCLUDING BUT NOT LIMITED TO THE WARRANTIES OF MERCHANTABILITY, FITNESS FOR A PARTICULAR PURPOSE AND NONINFRINGEMENT. IN NO EVENT SHALL THE AUTHORS OR COPYRIGHT HOLDERS BE LIABLE FOR ANY CLAIM, DAMAGES OR OTHER LIABILITY, WHETHER IN AN ACTION OF CONTRACT, TORT OR OTHERWISE, ARISING FROM, OUT OF OR IN CONNECTION WITH THE SOFTWARE OR THE USE OR OTHER DEALINGS IN THE SOFTWARE.

**American English** (`hyph-en-us`), Copyright (C) 1990, 2004, 2005 Gerard D.C. Kuiken:

> Copying and distribution of this file, with or without modification, are permitted in any medium without royalty provided the copyright notice and this notice are preserved.

## Server

The image contains these packages with their licence files.

**MIT:** @borewit/text-codec 0.2.3 · @fastify/accept-negotiator 2.1.3 · @fastify/ajv-compiler 4.0.9 · @fastify/cors 11.4.3 · @fastify/deepmerge 3.2.4 · @fastify/error 4.3.0 · @fastify/fast-json-stringify-compiler 5.2.0 · @fastify/formbody 9.0.2 · @fastify/forwarded 3.1.2 · @fastify/merge-json-schemas 0.2.2 · @fastify/middie 9.4.0 · @fastify/proxy-addr 5.1.3 · @fastify/send 4.2.1 · @fastify/static 10.1.12 · @img/colour 1.1.0 · @iovalkey/commands 0.1.0 · @lukeed/csprng 1.1.0 · @lukeed/ms 2.0.2 · @nestjs/common 12.7.6 · @nestjs/core 12.7.6 · @nestjs/platform-fastify 12.7.6 · @pinojs/redact 0.4.0 · @standard-schema/spec 1.1.0 · @tokenizer/inflate 0.6.1 · @tokenizer/token 0.3.0 · abstract-logging 2.0.1 · ajv 8.20.0 · ajv-formats 3.0.1 · atomic-sleep 1.0.0 · avvio 9.3.1 · balanced-match 4.0.4 · brace-expansion 5.1.5 · content-disposition 3.1.0 · cookie 2.0.2 · debug 4.4.3 · depd 2.0.0 · dequal 2.0.3 · escape-html 1.0.3 · fast-decode-uri-component 1.0.1 · fast-deep-equal 3.1.3 · fast-json-stringify 7.4.1 · fast-querystring 1.1.2 · fast-safe-stringify 2.1.1 · fastify 5.12.10 · fastify-plugin 6.0.1 · file-type 22.3.0 · find-my-way 9.10.2 · http-errors 2.0.1 · iovalkey 0.4.0 · ipaddr.js 2.5.0 · isomorphic.js 0.2.5 · jose 6.3.1 · json-schema-ref-resolver 3.0.1 · json-schema-traverse 1.0.0 · kysely 0.29.10 · lib0 0.2.121 · load-esm 1.0.3 · lodash.defaults 4.2.0 · lodash.isarguments 3.1.0 · mime 3.0.0 · ms 2.1.3 · oauth4webapi 3.8.9 · on-exit-leak-free 2.1.2 · openid-client 6.9.1 · path-to-regexp 8.4.2, 9.0.1 · pg 8.23.1 · pg-cloudflare 1.4.1 · pg-connection-string 2.14.1 · pg-pool 3.14.0 · pg-protocol 1.16.1 · pg-types 2.2.0 · pgpass 1.0.5 · pino 10.4.0 · pino-abstract-transport 3.0.0 · pino-std-serializers 7.1.0 · postgres-array 2.0.0 · postgres-bytea 1.0.1 · postgres-date 1.0.7 · postgres-interval 1.2.0 · process-warning 5.1.1 · quick-format-unescaped 4.0.4 · real-require 1.0.0 · redis-errors 1.2.0 · redis-parser 3.0.0 · require-from-string 2.0.2 · ret 0.5.1 · reusify 1.1.0 · rfdc 1.4.1 · safe-regex2 5.1.2 · safe-stable-stringify 2.5.0 · set-cookie-parser 4.1.0 · sonic-boom 4.2.1 · standard-as-callback 2.1.0 · statuses 2.0.2 · strtok3 10.10.0 · supports-color 10.2.2 · thread-stream 4.2.1 · toad-cache 3.7.4 · toidentifier 1.0.1 · token-types 6.2.0 · uid 2.0.2 · uint8array-extras 1.6.0 · ws 8.23.4 · xtend 4.0.2 · yjs 13.6.33 · zod 4.6.7

**Apache-2.0:** cluster-key-slot 1.1.2 · denque 2.1.0 · detect-libc 2.1.2 · reflect-metadata 0.2.2 · rxjs 7.8.2 · sharp 0.35.6

**BlueOak-1.0.0:** @isaacs/nonrecursive-glob-match 1.1.0 · glob 14.0.9 · lru-cache 11.6.0 · minimatch 11.0.13 · minipass 7.1.3 · path-scurry 3.0.3

**BSD-3-Clause:** fast-uri 3.1.9, 4.2.4 · ieee754 1.2.1 · light-my-request 6.8.4 · secure-json-parse 4.1.1

**ISC:** fastq 1.20.5 · inherits 2.0.4 · iterare 1.2.1 · pg-int8 1.0.1 · semver 7.8.6 · setprototypeof 1.2.0 · split2 4.2.0

**0BSD:** tslib 2.9.1

**Image processing:** `sharp` 0.35.6 loads a prebuilt package for the platform, `@img/sharp-<platform>` 0.35.6 (Apache-2.0), and with it `@img/sharp-libvips-<platform>` 1.3.5 (LGPL-3.0-or-later). The latter contains libvips and further libraries, whose licences are listed in its `README.md`. It is loaded as a shared library from a package of its own, so it can be replaced by another build. This repository does not contain it. Whoever passes on a built image has to add the text of the LGPL and say where the source is available, for example <https://github.com/lovell/sharp-libvips>.

## Images of the local stack

`docker-compose.yml`, `deploy/compose.yml` and `Dockerfile` refer to images of Node.js, Distroless, PostgreSQL, Valkey, HAProxy and Caddy. They are downloaded from their publishers and are not part of this repository.

## SIL Open Font License 1.1

For Figtree, Copyright 2022 The Figtree Project Authors (<https://github.com/erikdkennedy/figtree>), and Source Code Pro, © 2023 Adobe (<http://www.adobe.com/>), with Reserved Font Name “Source”.

```text
-----------------------------------------------------------
SIL OPEN FONT LICENSE Version 1.1 - 26 February 2007
-----------------------------------------------------------

PREAMBLE
The goals of the Open Font License (OFL) are to stimulate worldwide
development of collaborative font projects, to support the font creation
efforts of academic and linguistic communities, and to provide a free and
open framework in which fonts may be shared and improved in partnership
with others.

The OFL allows the licensed fonts to be used, studied, modified and
redistributed freely as long as they are not sold by themselves. The
fonts, including any derivative works, can be bundled, embedded,
redistributed and/or sold with any software provided that any reserved
names are not used by derivative works. The fonts and derivatives,
however, cannot be released under any other type of license. The
requirement for fonts to remain under this license does not apply
to any document created using the fonts or their derivatives.

DEFINITIONS
"Font Software" refers to the set of files released by the Copyright
Holder(s) under this license and clearly marked as such. This may
include source files, build scripts and documentation.

"Reserved Font Name" refers to any names specified as such after the
copyright statement(s).

"Original Version" refers to the collection of Font Software components as
distributed by the Copyright Holder(s).

"Modified Version" refers to any derivative made by adding to, deleting,
or substituting -- in part or in whole -- any of the components of the
Original Version, by changing formats or by porting the Font Software to a
new environment.

"Author" refers to any designer, engineer, programmer, technical
writer or other person who contributed to the Font Software.

PERMISSION & CONDITIONS
Permission is hereby granted, free of charge, to any person obtaining
a copy of the Font Software, to use, study, copy, merge, embed, modify,
redistribute, and sell modified and unmodified copies of the Font
Software, subject to the following conditions:

1) Neither the Font Software nor any of its individual components,
in Original or Modified Versions, may be sold by itself.

2) Original or Modified Versions of the Font Software may be bundled,
redistributed and/or sold with any software, provided that each copy
contains the above copyright notice and this license. These can be
included either as stand-alone text files, human-readable headers or
in the appropriate machine-readable metadata fields within text or
binary files as long as those fields can be easily viewed by the user.

3) No Modified Version of the Font Software may use the Reserved Font
Name(s) unless explicit written permission is granted by the corresponding
Copyright Holder. This restriction only applies to the primary font name as
presented to the users.

4) The name(s) of the Copyright Holder(s) or the Author(s) of the Font
Software shall not be used to promote, endorse or advertise any
Modified Version, except to acknowledge the contribution(s) of the
Copyright Holder(s) and the Author(s) or with their explicit written
permission.

5) The Font Software, modified or unmodified, in part or in whole,
must be distributed entirely under this license, and must not be
distributed under any other license. The requirement for fonts to
remain under this license does not apply to any document created
using the Font Software.

TERMINATION
This license becomes null and void if any of the above conditions are
not met.

DISCLAIMER
THE FONT SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND,
EXPRESS OR IMPLIED, INCLUDING BUT NOT LIMITED TO ANY WARRANTIES OF
MERCHANTABILITY, FITNESS FOR A PARTICULAR PURPOSE AND NONINFRINGEMENT
OF COPYRIGHT, PATENT, TRADEMARK, OR OTHER RIGHT. IN NO EVENT SHALL THE
COPYRIGHT HOLDER BE LIABLE FOR ANY CLAIM, DAMAGES OR OTHER LIABILITY,
INCLUDING ANY GENERAL, SPECIAL, INDIRECT, INCIDENTAL, OR CONSEQUENTIAL
DAMAGES, WHETHER IN AN ACTION OF CONTRACT, TORT OR OTHERWISE, ARISING
FROM, OUT OF THE USE OR INABILITY TO USE THE FONT SOFTWARE OR FROM
OTHER DEALINGS IN THE FONT SOFTWARE.
```
