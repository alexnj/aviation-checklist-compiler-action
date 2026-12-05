# Fonts

`DejaVuSans-Bold-Star.ttf` draws the memory checklists' ★ in the PDFs
(`src/marks.ts`), since Helvetica has none. It is DejaVu Sans Bold 2.37, cut
down to the space and ★ (U+2605), under the DejaVu license in
`DejaVu-LICENSE.txt`. Webpack puts it in the bundle.

It was made from `ttf/DejaVuSans-Bold.ttf` in
[dejavu-fonts-ttf-2.37.tar.bz2](https://github.com/dejavu-fonts/dejavu-fonts/releases/tag/version_2_37)
(SHA-256 `fa9ca4d13871dd122f61258a80d01751d603b4d3ee14095d65453b4e846e17d7`)
with fontTools:

```sh
pyftsubset DejaVuSans-Bold.ttf --unicodes=U+0020,U+2605 \
  --output-file=DejaVuSans-Bold-Star.ttf --layout-features='' --no-hinting \
  --desubroutinize --name-IDs='*' --name-legacy --name-languages='*'
```
