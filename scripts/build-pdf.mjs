// README와 notes/*.md를 하나의 PDF로 만든다.
// 실행: cd scripts && npm install && node build-pdf.mjs
import fs from 'node:fs';
import path from 'node:path';
import { createRequire } from 'node:module';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { Marked } from 'marked';
import GithubSlugger from 'github-slugger';

const require = createRequire(import.meta.url);
let chromium;
try { ({ chromium } = require('playwright')); }
catch { ({ chromium } = require('/opt/node22/lib/node_modules/playwright')); }

const here = path.dirname(fileURLToPath(import.meta.url));
const root = path.resolve(here, '..');
const out = path.join(root, 'value-investing-guide.pdf');

const FILES = [
  'README.md',
  'notes/01-accounting-basics.md',
  'notes/02-financial-statement-analysis.md',
  'notes/03-valuation.md',
  'notes/04-business-analysis.md',
  'notes/05-investment-philosophy.md',
  'notes/06-practice.md',
  'notes/formulas.md',
  'notes/glossary.md',
];
const shortKey = (f) => 'f' + FILES.indexOf(f);

// 제목 앵커(GitHub 방식)를 짧은 ASCII ID로 바꾸는 표.
// PDF 이름 토큰은 127바이트 제한이 있어 한글 앵커를 그대로 쓰면 규격을 벗어난다.
const anchorIds = new Map();
for (const file of FILES) {
  const slugger = new GithubSlugger();
  let i = 0;
  const md = fs.readFileSync(path.join(root, file), 'utf8');
  new Marked({ gfm: true }).walkTokens(new Marked({ gfm: true }).lexer(md), (t) => {
    if (t.type === 'heading') anchorIds.set(`${file}#${slugger.slug(t.text)}`, `${shortKey(file)}-h${i++}`);
  });
}

// 링크 대상을 PDF 내부 앵커로 바꾼다.
function rewriteHref(href, fromFile) {
  if (/^[a-z]+:/i.test(href)) return href;
  const [p, frag] = href.split('#');
  const target = p ? path.normalize(path.join(path.dirname(fromFile), p)) : fromFile;
  if (!FILES.includes(target)) throw new Error(`알 수 없는 링크: ${href} (${fromFile})`);
  if (!frag) return `#${shortKey(target)}`;
  const id = anchorIds.get(`${target}#${decodeURIComponent(frag)}`);
  if (!id) throw new Error(`알 수 없는 앵커: ${href} (${fromFile})`);
  return `#${id}`;
}

// PDF 독자에게 맞지 않는 GitHub 전용 문구를 바꾼다.
function adaptForPdf(md, file) {
  if (file !== 'README.md') {
    // 각 장 머리의 "← 목차 · 용어집" 줄은 PDF에서 북마크로 대신한다.
    md = md.replace(/^\[← 목차\]\(\.\.\/README\.md\).*\n/m, '');
  } else {
    md = md.replace(
      /- 키워드로 찾기: GitHub 저장소 화면의 검색창에 단어\(예: `ROIC`\)를 입력합니다\./,
      '- 키워드로 찾기: PDF 뷰어의 찾기 기능(Ctrl+F, Mac은 Cmd+F)으로 단어(예: `ROIC`)를 검색합니다.'
    );
  }
  return md;
}

const sections = [];
for (const file of FILES) {
  const slugger = new GithubSlugger();
  const marked = new Marked({ gfm: true });
  marked.use({
    renderer: {
      heading({ tokens, depth, text }) {
        const id = anchorIds.get(`${file}#${slugger.slug(text)}`);
        return `<h${depth} id="${id}">${this.parser.parseInline(tokens)}</h${depth}>\n`;
      },
      link({ href, tokens }) {
        return `<a href="${rewriteHref(href, file)}">${this.parser.parseInline(tokens)}</a>`;
      },
    },
  });
  const md = adaptForPdf(fs.readFileSync(path.join(root, file), 'utf8'), file);
  sections.push(`<section class="chapter" id="${shortKey(file)}">\n${marked.parse(md)}\n</section>`);
}

const nm = pathToFileURL(path.join(here, 'node_modules')).href;
const today = new Date().toISOString().slice(0, 10);
const html = `<!DOCTYPE html>
<html lang="ko"><head><meta charset="utf-8">
<title>가치투자 기초 입문서</title>
<link rel="stylesheet" href="${nm}/pretendard/dist/web/static/pretendard.css">
<link rel="stylesheet" href="${nm}/@fontsource/nanum-gothic-coding/index.css">
<style>
  @page { size: A4; margin: 18mm 16mm 20mm 16mm; }
  html { font-family: 'Pretendard', 'WenQuanYi Zen Hei', sans-serif; font-size: 10pt; line-height: 1.6; color: #1d1d1f; }
  body { margin: 0; }
  .cover { height: 250mm; display: flex; flex-direction: column; justify-content: center; }
  .cover .title { font-size: 30pt; font-weight: 700; margin: 0 0 6mm; }
  .cover p { font-size: 12pt; color: #555; margin: 0; }
  .chapter { break-before: page; }
  h1 { font-size: 20pt; margin: 0 0 4mm; padding-bottom: 2mm; border-bottom: 2px solid #1d1d1f; }
  h2 { font-size: 14pt; margin: 8mm 0 3mm; padding-bottom: 1mm; border-bottom: 1px solid #ccc; break-after: avoid; }
  h3 { font-size: 11.5pt; margin: 5mm 0 2mm; break-after: avoid; }
  p, ul, ol { margin: 0 0 2.5mm; }
  ul, ol { padding-left: 6mm; }
  li { margin: 0.6mm 0; }
  li > input[type=checkbox] { margin: 0 1.5mm 0 0; vertical-align: -1px; }
  ul:has(> li > input[type=checkbox]) { list-style: none; padding-left: 2mm; }
  blockquote { margin: 0 0 3mm; padding: 2mm 4mm; background: #f4f6f8; border-left: 3px solid #3b6ea5; }
  blockquote p { margin: 0.5mm 0; }
  table { border-collapse: collapse; width: 100%; margin: 0 0 3mm; font-size: 9pt; break-inside: auto; }
  tr { break-inside: avoid; }
  th, td { border: 1px solid #c9c9c9; padding: 1.4mm 2mm; vertical-align: top; text-align: left; }
  th { background: #eef1f4; }
  code { font-family: 'Nanum Gothic Coding', monospace; font-size: 9pt; background: #f2f2f2; padding: 0 1mm; border-radius: 2px; }
  pre { background: #f6f6f6; border: 1px solid #ddd; padding: 2.5mm 3mm; white-space: pre-wrap; word-break: break-word; break-inside: avoid; margin: 0 0 3mm; }
  pre code { background: none; padding: 0; font-size: 8.8pt; line-height: 1.5; }
  a { color: #2a5d9f; text-decoration: none; }
  hr { border: 0; border-top: 1px solid #e3e3e3; margin: 5mm 0; }
</style></head><body>
<div class="cover">
  <div class="title">가치투자 기초 입문서</div>
  <p>재무제표부터 가치평가, 투자 원칙까지 24주 과정</p>
  <p style="margin-top:4mm">작성일: ${today}</p>
</div>
${sections.join('\n')}
</body></html>`;

const htmlPath = path.join(here, 'guide.html');
fs.writeFileSync(htmlPath, html);

const browser = await chromium.launch();
const page = await browser.newPage();
await page.goto(pathToFileURL(htmlPath).href, { waitUntil: 'networkidle' });
await page.evaluate(() => document.fonts.ready);
await page.pdf({
  path: out,
  format: 'A4',
  printBackground: true,
  displayHeaderFooter: true,
  headerTemplate: '<span></span>',
  footerTemplate: '<div style="width:100%;font-size:8px;color:#888;text-align:center;font-family:sans-serif"><span class="pageNumber"></span> / <span class="totalPages"></span></div>',
  margin: { top: '18mm', bottom: '20mm', left: '16mm', right: '16mm' },
  outline: true,
  tagged: true,
});
await browser.close();
fs.unlinkSync(htmlPath);
console.log('생성:', out);
