import { afterEach, describe, expect, it } from 'vitest';
import { checkBuild, checkSource, checkStray } from '../../tools/asset-check/check.ts';
import { makeRepo, removeRepo } from './helpers.ts';

const roots: string[] = [];
function repo(files: Record<string, string>): string {
  const root = makeRepo(files);
  roots.push(root);
  return root;
}
afterEach(() => {
  for (const root of roots.splice(0)) removeRepo(root);
});

describe('asset check: links that fetch ahead (step 1c, point 5)', () => {
  it.each(['prefetch', 'preload', 'preconnect', 'dns-prefetch', 'prerender', 'modulepreload', 'stylesheet preload', 'PRELOAD'])('fails on <link rel="%s"> in index.html', (rel) => {
    const root = repo({ 'index.html': `<head><link rel="${rel}" href="./a.css"></head>` });
    expect(checkSource(root)).toHaveLength(1);
  });

  it('fails on the attribute order href first, and on single quotes, and on a remote address', () => {
    expect(checkSource(repo({ 'index.html': '<link href="./a.css" rel="preload">' }))).toHaveLength(1);
    expect(checkSource(repo({ 'index.html': "<link rel='preconnect' href='https://example.com'>" })).length).toBeGreaterThan(0);
  });

  it('accepts a stylesheet and an icon-free head', () => {
    expect(checkSource(repo({ 'index.html': '<head><link rel="stylesheet" href="./a.css"></head>' }))).toEqual([]);
  });
});

describe('asset check', () => {
  it('accepts a build of html, script and style only', () => {
    const root = repo({ 'dist/index.html': '<html></html>', 'dist/assets/a.js': '1', 'dist/assets/a.css': 'a{}' });
    expect(checkBuild(`${root}/dist`)).toEqual([]);
  });

  it.each(['a.png', 'x/a.svg', 'a.mp3', 'a.woff2', 'favicon.ico', 'a.ttf', 'A.JPG', 'a.jxl', 'a.psd', 'a.avif', 'a.heic', 'x.ico', 'site.webmanifest'])('fails on %s in the build', (name) => {
    const root = repo({ 'dist/index.html': '', [`dist/${name}`]: 'x' });
    expect(checkBuild(`${root}/dist`)).toHaveLength(1);
  });

  it('fails when the build is missing', () => {
    expect(checkBuild('/nonexistent/dist')).toHaveLength(1);
  });

  it('accepts source without remote assets, including links to a web page', () => {
    const root = repo({
      'index.html': '<div id="app"></div><script type="module" src="/src/app/main.ts"></script>',
      'src/app/a.ts': "export const link = 'https://wol.jw.org/en/wol/b/r1/lp-e/nwtsty/1/6';",
      'src/app/a.css': 'a { font-family: system-ui, sans-serif; }',
    });
    expect(checkSource(root)).toEqual([]);
  });

  it.each([
    ["const a = new Audio('https://example.com/sound.mp3');"],
    ["const u = 'https://cdn.example.com/pic.png?v=2';"],
    ["const u = '//cdn.example.com/font.woff2';"],
    ['@font-face { src: url(https://example.com/f); }'],
    ["@import url('https://fonts.googleapis.com/css?family=Foo');"],
    ["const d = 'data:image/png;base64,AAAA';"],
  ])('fails on a remote or embedded asset: %s', (content) => {
    const root = repo({ 'src/app/a.ts': content });
    expect(checkSource(root).length).toBeGreaterThan(0);
  });

  it('fails on remote tags in index.html', () => {
    const root = repo({ 'index.html': '<link rel="stylesheet" href="https://example.com/a.css"><img src="https://example.com/x">' });
    const problems = checkSource(root).join('\n');
    expect(problems).toContain('remote <link>');
    expect(problems).toContain('remote src');
  });

  it('fails on a stray image in src (it is outside assets/)', () => {
    const root = repo({ 'src/art/logo.png': 'x' });
    expect(checkStray(root).join('\n')).toContain('outside assets/');
  });

  it.each([
    ["const u = 'https://cdn.example.com/' + 'pic.png';"],
    ["const u = ['https://cdn.example.com', 'pic.jxl'].join('/');"],
    ["const u = `https://cdn.example.com/${name}` + '.webmanifest';"],
    ["const u = 'https:' + '//cdn.example.com/' + 'a.avif';"],
    ["const u = 'ftp://example.com/a.heic';"],
    ["const u = 'https://example.com/a.psd?x=1';"],
    ["const u = 'https://example.com/' +\n  'dir/' +\n  'a.ico';"],
  ])('fails on a remote asset address, also one built from parts: %s', (content) => {
    const root = repo({ 'src/app/a.ts': content });
    expect(checkSource(root).length).toBeGreaterThan(0);
  });

  it('does not mistake a page link next to a local name for an asset address', () => {
    const root = repo({ 'src/app/a.ts': "const link = 'https://wol.jw.org/en/wol/b/r1/lp-e/nwtsty/1/6';\nconst name = 'ui.png_note';" });
    expect(checkSource(root)).toEqual([]);
  });
});
