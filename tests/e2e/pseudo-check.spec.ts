import { expect, openGame, pseudoUrl, test } from './fixtures.ts';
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
          // A number that belongs to a sentence is a template parameter, formatted by the i18n layer.
          '<p>⟦Felled ⟧⟪1,234.5⟫⟦ logs by ⟧⟦Shem⟧</p>',
          // A count and a separator, each in an element of its own.
          '<p><span>⟦Gold⟧</span><span>12</span><span>:</span></p>',
          '<p>⟦Gold⟧ ⟪12⟫</p>',
          '<div style="visibility:hidden">plain <span style="visibility:hidden">hidden</span></div>',
          '<textarea>⟦Note⟧</textarea><ul><li>⟦One⟧</li></ul>',
          '<input type="submit" value="⟦Go⟧"><input type="reset" value="⟦Undo⟧">',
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
    // Point 2 of step 1c: a marked string may hold nothing but white space outside its markers.
    { name: 'a number glued to a translated word', body: '<p>⟦Gold⟧ 12</p>', expected: 'text outside the markers' },
    { name: 'a number and a colon glued to a translated word', body: '<p>⟦Food⟧: 40</p>', expected: 'text outside the markers' },
    { name: 'a translated word, a number and a translated word', body: '<p>⟦Gold⟧ 12 ⟦logs⟧</p>', expected: 'text outside the markers' },
    { name: 'a number first', body: '<p>3 ⟦logs⟧</p>', expected: 'text outside the markers' },
    { name: 'a value passed into a template as a plain string', body: '<p>⟦Felled by ⟧Shem</p>', expected: 'Shem' },
    { name: 'a plain number string passed into a template', body: '<p>⟦Felled ⟧12⟦ logs⟧</p>', expected: 'text outside the markers' },
    { name: 'number markers that hold a word', body: '<p>⟦Gold: ⟧⟪many⟫</p>', expected: 'not a number' },
    {
      name: 'sibling text nodes: a translated word, a separator and a number put together in code',
      body: '<p id="p"></p><script>document.getElementById("p").append(document.createTextNode("⟦Gold⟧"), ": ", String(12))</script>',
      expected: 'direct text nodes together',
    },
    {
      name: 'a translated word and a number formatted outside a template (bare digits)',
      body: '<p id="p"></p><script>document.getElementById("p").append("⟦Gold⟧", " ", (12).toLocaleString("en-US"))</script>',
      expected: 'direct text nodes together',
    },
    { name: 'number markers that hold non-ASCII digits', body: '<p>⟦Gold: ⟧⟪١٢⟫</p>', expected: 'not a number' },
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
    { name: 'text from ::marker', body: '<ul><li class="a">⟦A⟧</li></ul>', style: '.a::marker{content:"Plain "}', expected: '::marker content' },
    { name: 'a list-style-type that is a string', body: '<ul><li class="a">⟦A⟧</li></ul>', style: '.a{list-style-type:"Plain "}', expected: 'list-style-type' },
    {
      name: 'a child that is visible inside a parent that is hidden',
      body: '<div style="visibility:hidden"><p style="visibility:visible">Plain</p></div><p>⟦A⟧</p>',
      expected: 'Plain',
    },
    { name: 'a name taken from a hidden element by aria-labelledby', body: '<span id="n" hidden>Plain</span><button aria-labelledby="n">⟦A⟧</button>', expected: 'aria-labelledby -> #n' },
    { name: 'a description taken from a hidden element by aria-describedby', body: '<span id="n" style="display:none">Plain</span><button aria-describedby="n">⟦A⟧</button>', expected: 'aria-describedby -> #n' },
    { name: 'a label of a control that is hidden', body: '<label for="i" hidden>Plain</label><input id="i" type="text">', expected: 'label for a control' },
    { name: 'a text area value set by script', body: '<textarea id="t"></textarea><script>document.getElementById("t").value="Plain"</script>', expected: 'textarea value' },
    { name: 'a submit button without a value', body: '<input type="submit"><p>⟦A⟧</p>', expected: 'input submit without a value' },
    { name: 'a reset button without a value', body: '<input type="reset"><p>⟦A⟧</p>', expected: 'input reset without a value' },
    { name: 'a file input', body: '<input type="file"><p>⟦A⟧</p>', expected: 'input file' },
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

/**
 * The recorder (tests/e2e/recorder.ts) sees text that comes and goes between two looks at the page.
 * These tests run against the pseudo-language build; each ends with `recorder.discard()`, because the
 * shared fixture would otherwise fail the test for the untranslated text it added on purpose.
 */
test.describe('the recorder of text that appears later', () => {
  test.use({ baseURL: pseudoUrl });

  test('finds a toast that is gone before the page is looked at', async ({ page, recorder }) => {
    await openGame(page, 'lang=xx');
    await page.evaluate(() => {
      const toast = document.createElement('div');
      toast.textContent = 'Saved';
      document.body.append(toast);
      toast.remove();
    });
    expect(await recorder.problems()).toEqual([expect.stringContaining('Saved')]);
    recorder.discard();
  });

  test('finds text that is filled in later, an attribute that changes, and text in a shadow root made later', async ({ page, recorder }) => {
    await openGame(page, 'lang=xx');
    await page.evaluate(() => {
      const later = document.createElement('p');
      const button = document.createElement('button');
      button.setAttribute('aria-label', '⟦Original label⟧');
      document.body.append(later, button);
      setTimeout(() => {
        later.textContent = 'Later text';
        button.setAttribute('aria-label', 'Changed label');
        const host = document.createElement('div');
        document.body.append(host);
        host.attachShadow({ mode: 'open' }).innerHTML = '<p>Shadow text</p>';
      }, 0);
    });
    await expect.poll(async () => (await recorder.problems()).length).toBe(3);
    const problems = (await recorder.problems()).join('\n');
    expect(problems).toContain('Later text');
    expect(problems).toContain('Changed label');
    expect(problems).toContain('Shadow text');
    recorder.discard();
  });

  test('accepts translated text that comes later, and plain text that is hidden', async ({ page, recorder }) => {
    await openGame(page, 'lang=xx');
    await page.evaluate(() => {
      const toast = document.createElement('div');
      toast.textContent = '⟦Saved ⟧⟪3⟫';
      const hidden = document.createElement('div');
      hidden.hidden = true;
      hidden.textContent = 'Plain but not shown';
      document.body.append(toast, hidden);
    });
    expect(await recorder.problems()).toEqual([]);
  });

  test('finds sibling text nodes that read as one line', async ({ page, recorder }) => {
    await openGame(page, 'lang=xx');
    await page.evaluate(() => {
      const line = document.createElement('p');
      document.body.append(line);
      line.append('⟦Gold⟧', ': ', String(12));
    });
    expect((await recorder.problems()).join('\n')).toContain('direct text nodes together');
    recorder.discard();
  });

  test('finds text that was written while its panel was hidden and shown later, by class, by hidden and by style', async ({ page, recorder }) => {
    await openGame(page, 'lang=xx');
    await page.evaluate(() => {
      const style = document.createElement('style');
      style.textContent = '.closed { display: none }';
      document.head.append(style);
      const make = (text: string) => {
        const panel = document.createElement('div');
        const inner = document.createElement('p');
        inner.textContent = text;
        panel.append(inner);
        return panel;
      };
      const byClass = make('Class panel');
      byClass.className = 'closed';
      const byAttribute = make('Attribute panel');
      byAttribute.hidden = true;
      const byStyle = make('Style panel');
      byStyle.style.display = 'none';
      const neverShown = make('Never shown panel');
      neverShown.hidden = true;
      const removed = make('Removed while hidden panel');
      removed.hidden = true;
      document.body.append(byClass, byAttribute, byStyle, neverShown, removed);
      removed.remove();
      byClass.className = '';
      byAttribute.hidden = false;
      byStyle.style.display = '';
    });
    const problems = (await recorder.problems()).join('\n');
    for (const text of ['Class panel', 'Attribute panel', 'Style panel']) expect(problems).toContain(text);
    expect(problems).not.toContain('Never shown');
    expect(problems).not.toContain('Removed while hidden');
    recorder.discard();
  });

  test('judges only what runs in lang=xx', async ({ page, recorder }) => {
    await openGame(page, 'lang=de');
    await page.evaluate(() => {
      const toast = document.createElement('div');
      toast.textContent = 'Gespeichert';
      document.body.append(toast);
    });
    expect(await recorder.problems()).toEqual([]);
  });
});
