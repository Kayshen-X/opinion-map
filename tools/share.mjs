/** Render the site's social preview with the same local artwork and typography. */
import { createRequire } from 'node:module';
import { readFile } from 'node:fs/promises';
const { chromium } = createRequire(import.meta.url)(process.env.PLAYWRIGHT_MODULE || 'playwright');
const data = async (name, type) =>
  'data:image/' + type + ';base64,' + (await readFile('web/art/' + name)).toString('base64');
const browser = await chromium.launch({ channel: process.env.BROWSER_CHANNEL || 'chrome', headless: true });
try {
  const page = await browser.newPage({ viewport: { width: 1200, height: 630 } });
  await page.setContent(
    [
      '<!doctype html><meta charset="utf-8"><style>',
      'body{margin:0;background-color:#fffdf6;background-image:radial-gradient(circle,#cfc9ba 1px,transparent 1.1px);background-size:22px 22px;color:#161616;font-family:"PingFang SC","Noto Sans CJK SC",sans-serif}',
      'header,footer{position:absolute;display:flex;align-items:center;gap:17px;font-weight:800;left:72px}',
      'header{top:65px;font-size:42px}header img{width:86px}footer{bottom:69px;color:#454444;font-weight:530;font-size:26px}',
      'h1{position:absolute;left:70px;top:155px;font:900 89px/1.31 "Songti SC","Noto Serif CJK SC",serif;letter-spacing:1px;margin:0}',
      'aside{position:absolute;bottom:101px;right:14px;transform:rotate(1deg)}aside img{width:516px;display:block}',
      'svg{position:absolute;left:62px;top:377px;width:530px}',
      '</style><header><img src="',
      await data('icon.svg', 'svg+xml'),
      '">观点地图</header>',
      '<svg viewBox="0 0 540 60" fill="none" stroke="#ffd047" stroke-width="15" stroke-linecap="round"><path d="M21 28Q237 2 529 22M105 38Q282 9 492 24"/></svg>',
      '<h1>他们在争什么？<br>你站哪一边？</h1>',
      '<aside><img src="',
      await data('thinker.webp', 'webp'),
      '"></aside>',
      '<footer>导入公众号、X 或文档，点开理由看原文。</footer>',
    ].join('')
  );
  await page.evaluate(() => document.fonts.ready);
  await page.screenshot({ path: 'web/art/share.jpg', type: 'jpeg', quality: 94 });
} finally {
  await browser.close();
}
