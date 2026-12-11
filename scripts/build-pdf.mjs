// README와 notes/*.md를 하나의 PDF로 만든다.
// 실행: cd scripts && npm install && node build-pdf.mjs
// 필요: Node 18+, Playwright(Chromium), python3 + pypdf (pdf_tools.py)
import fs from 'node:fs';
import path from 'node:path';
import { createRequire } from 'node:module';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { execFileSync } from 'node:child_process';
import os from 'node:os';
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
    // 표지와 겹치는 제목은 PDF에서 "머리말"로 바꾼다.
    md = md.replace(/^# 가치투자 기초 입문서$/m, '# 머리말');
  }
  return md;
}

// pages: 이동 위치 ID → 쪽 번호. 목차 링크 옆에 쪽 번호를 붙일 때 쓴다.
function renderBody(pages) {
  const sections = [];
  for (const file of FILES) {
    const slugger = new GithubSlugger();
    const isReadme = file === 'README.md';
    let inToc = false;
    const marked = new Marked({ gfm: true });
    marked.use({
      renderer: {
        heading({ tokens, depth, text }) {
          const id = anchorIds.get(`${file}#${slugger.slug(text)}`);
          const inner = this.parser.parseInline(tokens);
          if (isReadme && depth === 2) inToc = text === '목차';
          // README 목차의 단계 제목은 책갈피에 중복되지 않도록 제목이 아닌 문단으로 그린다.
          if (isReadme && inToc && depth === 3) return `<p class="toc-stage" id="${id}">${inner}</p>\n`;
          return `<h${depth} id="${id}">${inner}</h${depth}>\n`;
        },
        // 굵은 글씨 하나로만 된 문단(예: "기억할 것")은 소제목처럼 다음 내용과 붙여 둔다.
        paragraph({ tokens }) {
          const inner = this.parser.parseInline(tokens);
          const labelOnly = tokens.length === 1 && tokens[0].type === 'strong';
          return labelOnly ? `<p class="label">${inner}</p>\n` : `<p>${inner}</p>\n`;
        },
        link({ href, tokens }) {
          const target = rewriteHref(href, file);
          const a = `<a href="${target}">${this.parser.parseInline(tokens)}</a>`;
          if (isReadme && inToc && target.startsWith('#')) {
            const n = pages?.[target.slice(1)];
            return `${a}<span class="pg">${n ?? ''}</span>`;
          }
          return a;
        },
      },
    });
    const md = adaptForPdf(fs.readFileSync(path.join(root, file), 'utf8'), file);
    // 행이 적은 표(머리행 포함 8행 이하)는 쪽 사이에서 나누지 않는다.
    const htmlBody = marked.parse(md).replace(/<table>([\s\S]*?)<\/table>/g, (t, inner) =>
      (inner.match(/<tr>/g) || []).length <= 8 ? `<table class="keep">${inner}</table>` : t);
    sections.push(`<section class="chapter" id="${shortKey(file)}">\n${htmlBody}\n</section>`);
  }
  return sections.join('\n');
}

const nm = pathToFileURL(path.join(here, 'node_modules')).href;
const today = new Intl.DateTimeFormat('sv-SE', { timeZone: 'Asia/Seoul' }).format(new Date());

const CSS = `
  @page { size: A4; margin: 18mm 16mm 20mm 16mm; }
  html { font-family: 'Pretendard', 'WenQuanYi Zen Hei', sans-serif; font-size: 10pt; line-height: 1.6; color: #1d1d1f; }
  body { margin: 0; }
  .cover { height: 250mm; display: flex; flex-direction: column; justify-content: center; }
  .cover .title { font-size: 30pt; font-weight: 700; margin: 0 0 6mm; }
  .cover p { font-size: 12pt; color: #555; margin: 0; }
  .chapter + .chapter { break-before: page; }
  h1 { font-size: 20pt; margin: 0 0 4mm; padding-bottom: 2mm; border-bottom: 2px solid #1d1d1f; }
  h2 { font-size: 14pt; margin: 8mm 0 3mm; padding-bottom: 1mm; border-bottom: 1px solid #ccc; break-after: avoid; }
  h3 { font-size: 11.5pt; margin: 5mm 0 2mm; break-after: avoid; }
  p, ul, ol { margin: 0 0 2.5mm; }
  p, li, blockquote { word-break: keep-all; overflow-wrap: break-word; }
  p.label { break-after: avoid; margin-bottom: 1.5mm; }
  ul, ol { padding-left: 6mm; }
  li { margin: 0.6mm 0; }
  input[type=checkbox] { appearance: none; width: 3mm; height: 3mm; border: 1px solid #555; border-radius: 2px; margin: 0 1.5mm 0 0; vertical-align: -0.4mm; }
  ul:has(> li > input[type=checkbox]) { list-style: none; padding-left: 2mm; }
  blockquote { margin: 0 0 3mm; padding: 2mm 4mm; background: #f4f6f8; border-left: 3px solid #3b6ea5; }
  blockquote p { margin: 0.5mm 0; }
  table { border-collapse: collapse; width: 100%; margin: 0 0 3mm; font-size: 9pt; break-inside: auto; }
  tr { break-inside: avoid; }
  table.keep { break-inside: avoid; }
  h2 + blockquote { break-after: avoid; }
  th, td { border: 1px solid #c9c9c9; padding: 1.4mm 2mm; vertical-align: top; text-align: left; word-break: keep-all; overflow-wrap: break-word; }
  th:first-child, td:first-child { min-width: 6.5em; }
  th { background: #eef1f4; }
  code { font-family: 'DejaVu Sans Mono', 'Nanum Gothic Coding', monospace; font-size: 8.6pt; background: #f2f2f2; padding: 0 1mm; border-radius: 2px; }
  pre { background: #f6f6f6; border: 1px solid #ddd; padding: 2.5mm 3mm; white-space: pre-wrap; word-break: break-word; break-inside: avoid; margin: 0 0 3mm; }
  pre code { background: none; padding: 0; font-size: 8.4pt; line-height: 1.55; }
  a { color: #2a5d9f; text-decoration: none; }
  hr { display: none; }
  #f0 li { margin: 0.2mm 0; }
  #f0 ul { margin-bottom: 1.5mm; }
  .toc-stage { font-weight: 700; margin: 3mm 0 1mm; }
  .pg { float: right; color: #666; font-weight: 400; }
  #f8 th, #f8 td { padding: 1mm 2mm; }
  #f8 table { font-size: 8.6pt; line-height: 1.45; }
`;
const page = (body) => `<!DOCTYPE html>
<html lang="ko"><head><meta charset="utf-8">
<title>가치투자 기초 입문서</title>
<link rel="stylesheet" href="${nm}/pretendard/dist/web/static/pretendard.css">
<link rel="stylesheet" href="${nm}/@fontsource/nanum-gothic-coding/index.css">
<style>${CSS}</style></head><body>
${body}
</body></html>`;
const COVER = `<div class="cover">
  <div class="title">가치투자 기초 입문서</div>
  <p>재무제표부터 가치평가, 투자 원칙까지 24주 과정</p>
  <p style="margin-top:4mm">작성일: ${today}</p>
</div>`;

const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'vi-pdf-'));
const browser = await chromium.launch();
async function print(html, pdfPath, withFooter) {
  const htmlPath = path.join(tmp, 'page.html');
  fs.writeFileSync(htmlPath, html);
  const pg = await browser.newPage();
  await pg.goto(pathToFileURL(htmlPath).href, { waitUntil: 'networkidle' });
  await pg.evaluate(() => document.fonts.ready);
  await pg.pdf({
    path: pdfPath,
    format: 'A4',
    printBackground: true,
    displayHeaderFooter: withFooter,
    headerTemplate: '<span></span>',
    footerTemplate: '<div style="width:100%;font-size:9px;color:#777;text-align:center;font-family:\'DejaVu Sans\'"><span class="pageNumber"></span> / <span class="totalPages"></span></div>',
    margin: { top: '18mm', bottom: '20mm', left: '16mm', right: '16mm' },
    outline: withFooter,
    tagged: true,
  });
  await pg.close();
}
const tools = path.join(here, 'pdf_tools.py');
const destPages = (pdf) => JSON.parse(execFileSync('python3', [tools, 'dests', pdf], { encoding: 'utf8' }));

// 1차: 쪽 번호 없이 렌더링해 각 제목의 쪽을 구한다. 2차: 목차에 쪽 번호를 넣는다.
const bodyPdf = path.join(tmp, 'body.pdf');
let pages = null;
for (let pass = 1; pass <= 3; pass++) {
  await print(page(renderBody(pages)), bodyPdf, true);
  const next = destPages(bodyPdf);
  const stable = pages && Object.keys(next).every((k) => pages[k] === next[k]);
  pages = next;
  if (stable) break;
}
const coverPdf = path.join(tmp, 'cover.pdf');
await print(page(COVER), coverPdf, false);
await browser.close();

execFileSync('python3', [tools, 'assemble', coverPdf, bodyPdf, out]);
fs.rmSync(tmp, { recursive: true, force: true });
console.log('생성:', out);
