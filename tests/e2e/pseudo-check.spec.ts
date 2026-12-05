import { expect, test } from './fixtures.ts';
import { findUntranslatedText } from './pseudo-check.ts';

/**
 * The pseudo-language check must itself be able to fail. Each case here is a gap that a review
 * found in the first version of the check; the page is built from a snippet, no game involved.
 */
const page = (body: string, style = '') => `<!doctype html><title>⟦Title⟧</title><style>${style}</style><body>${body}</body>`;

test.describe('the pseudo-language check', () => {
  test('accepts translated text, nested markers, numbers and signs', async ({ page: p }) => {
    await p.setContent(
      page(
        [
          '<h1>⟦Gold⟧</h1>',
          '<p>⟦Hello ⟦nested⟧ world⟧</p>',
          '<p>12 + 3 × 4 − 1 = 50% (3 / 5) €2 10°</p>',
          '<p>⟦Gold⟧ 12 ⟦logs⟧</p>',
          '<button aria-label="⟦Close⟧" title="⟦Close⟧">⟦Close⟧</button>',
          '<input type="button" value="⟦Go⟧"><input type="text" placeholder="⟦Name⟧" value="">',
          '<select><option label="⟦A⟧">⟦A⟧</option></select>',
          '<p style="display:none">plain text that nobody sees</p>',
          '<p hidden>plain hidden text</p>',
        ].join(''),
      ),
    );
    const result = await findUntranslatedText(p);
    expect(result.bad).toEqual([]);
    expect(result.marked).toBeGreaterThan(5);
  });

  const cases: readonly { name: string; body: string; style?: string; expected: string }[] = [
    { name: 'translated text mixed with code text, word last', body: '<p>⟦Hello⟧ world</p>', expected: 'world' },
    { name: 'code text first, translated text last', body: '<p>Hello ⟦world⟧</p>', expected: 'Hello' },
    { name: 'a word with a unit glued to a number', body: '<p>12 kg</p>', expected: 'kg' },
    { name: 'a letter among numbers', body: '<p>⟦Gold⟧ 12x</p>', expected: '12x' },
    { name: 'an emoji used as a label', body: '<p>⟦Gold⟧ 🔥</p>', expected: '🔥' },
    { name: 'an unbalanced marker', body: '<p>⟦Gold</p>', expected: 'Gold' },
    { name: 'plain text', body: '<p>Plain</p>', expected: 'Plain' },
    { name: 'button value', body: '<button value="Go">⟦Go⟧</button>', expected: 'button value' },
    { name: 'input button value', body: '<input type="button" value="Go">', expected: 'input button value' },
    { name: 'input submit value', body: '<input type="submit" value="Go">', expected: 'input submit value' },
    { name: 'option label', body: '<select><option label="Plain">⟦A⟧</option></select>', expected: 'option label' },
    { name: 'option text', body: '<select><option>Plain</option></select>', expected: 'option text' },
    { name: 'aria-description', body: '<p aria-description="Plain">⟦A⟧</p>', expected: 'aria-description' },
    { name: 'aria-placeholder', body: '<div role="textbox" aria-placeholder="Plain">⟦A⟧</div>', expected: 'aria-placeholder' },
    { name: 'aria-valuetext', body: '<div role="slider" aria-valuetext="Plain">⟦A⟧</div>', expected: 'aria-valuetext' },
    { name: 'aria-roledescription', body: '<div aria-roledescription="Plain">⟦A⟧</div>', expected: 'aria-roledescription' },
    { name: 'aria-label', body: '<p aria-label="Plain">⟦A⟧</p>', expected: 'aria-label' },
    { name: 'title attribute', body: '<p title="Plain">⟦A⟧</p>', expected: 'title' },
    { name: 'placeholder', body: '<input placeholder="Plain">', expected: 'placeholder' },
    { name: 'alt', body: '<img alt="Plain" width="10" height="10">', expected: 'alt' },
    { name: 'text from ::before', body: '<p class="a">⟦A⟧</p>', style: '.a::before{content:"Plain "}', expected: '::before content' },
    { name: 'text from ::after', body: '<p class="a">⟦A⟧</p>', style: '.a::after{content:" Plain"}', expected: '::after content' },
    { name: 'text from ::before through attr()', body: '<p class="a" data-x="Plain">⟦A⟧</p>', style: '.a::before{content:attr(data-x)}', expected: '::before content' },
    { name: 'text under display: contents', body: '<div style="display:contents">Plain</div>', expected: 'Plain' },
    { name: 'text in an open shadow root', body: '<div id="h"></div><script>document.getElementById("h").attachShadow({mode:"open"}).innerHTML="<p>Plain</p>"</script>', expected: 'Plain' },
    { name: 'an svg title', body: '<svg width="10" height="10"><title>Plain</title><rect width="10" height="10"/></svg>', expected: 'svg title' },
  ];

  for (const { name, body, style, expected } of cases) {
    test(`finds ${name}`, async ({ page: p }) => {
      await p.setContent(page(body, style));
      const result = await findUntranslatedText(p);
      expect(result.bad.join('\n')).toContain(expected);
    });
  }

  test('finds a document title that is not translated', async ({ page: p }) => {
    await p.setContent('<!doctype html><title>Plain</title><p>⟦A⟧</p>');
    expect((await findUntranslatedText(p)).bad.join('\n')).toContain('document title');
  });
});
