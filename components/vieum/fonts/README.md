# 븨움 제목 글꼴

`vieum-batang.woff2` 는 고운바탕(Gowun Batang, SIL Open Font License 1.1, `OFL.txt`)에서 페이지 제목에 쓰는 글자만 담은 파일입니다. 담긴 글자는 `glyphs.txt` 에 있습니다.

`components/vieum/content.ts` 의 제목에 새 글자를 쓰면 `npm run test:vieum` 가 빠진 글자를 알려 줍니다. `glyphs.txt` 에 글자를 더하고 다시 만듭니다.

```
pyftsubset GowunBatang-Regular.ttf --text-file=glyphs.txt --flavor=woff2 --layout-features='*' --output-file=vieum-batang.woff2
```
