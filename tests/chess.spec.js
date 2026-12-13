// Chess (CHS-*): the chess game lives in its own page, chess.html, shown inside Math Quest in a frame behind
// the Chess button. Beating the CPU there pays Math Quest coins, and the site's mute applies to it too.
const fs = require('fs');
const path = require('path');
const { test, expect } = require('./support/fixtures');

const CHESS = fs.readFileSync(path.join(__dirname, '..', 'chess.html'), 'utf8');

const navButton = (page, name) => page.locator('#sidebar .nav-button', { hasText: name });
const game = (page) => page.frameLocator('#chessFrame');
const square = (page, r, c) => game(page).locator(`.sq[data-r="${r}"][data-c="${c}"]`);

// The game keeps its state private. For the reward tests, serve it with a small test-only hook added.
async function withHook(page) {
  const END = /S=setup\(\);resize\(\);render\(\);\s*\}\s*<\/script>/;
  expect(CHESS).toMatch(END);
  const body = CHESS.replace(END, 'S=setup();resize();render();\nwindow.__ca={cfg:()=>cfg,state:()=>S,finish};\n}\n</script>');
  await page.route('**/chess.html', (route) => route.fulfill({ contentType: 'text/html; charset=utf-8', body }));
}

async function openChess(page) {
  await navButton(page, 'Chess').click();
  await expect(game(page).locator('#bStart')).toBeVisible();
  return (await page.locator('#chessFrame').elementHandle()).contentFrame();
}

test.describe('Chess (CHS)', () => {
  test('CHS-01 the Chess button opens the chess game inside the site, loaded only when first opened', async ({ page }) => {
    expect(await page.locator('#chessFrame').getAttribute('src'), 'not loaded at start').toBeFalsy();
    await openChess(page);
    expect(await page.$$eval('.section.active', (els) => els.map((e) => e.id))).toEqual(['chess']);
    await expect(navButton(page, 'Chess')).toHaveClass(/active-nav/);
    await expect(game(page).locator('h1')).toHaveText('Chess Awakened');
    const box = await page.locator('#chessFrame').boundingBox();
    expect(box.width).toBeGreaterThan(600);
    expect(box.height).toBeGreaterThan(500);
  });

  test('CHS-02 a game can be played against the CPU, and it is still there after visiting another page', async ({ page }) => {
    await openChess(page);
    await game(page).locator('#bStart').click();
    await square(page, 6, 4).click();
    await square(page, 4, 4).click();
    await expect(square(page, 4, 4).locator('.pc.w')).toHaveCount(1);
    await expect(game(page).locator('#log div'), 'the intro, your move and the CPU reply').toHaveCount(3, { timeout: 15000 });
    await navButton(page, 'Home').click();
    await navButton(page, 'Chess').click();
    await expect(square(page, 4, 4).locator('.pc.w')).toHaveCount(1);
  });

  test('CHS-03 beating the CPU pays coins (Easy 10, Normal 25, Hard 50) into the Math Quest balance', async ({ page }) => {
    await withHook(page);
    const frame = await openChess(page);
    await page.evaluate(() => { mqProfile.coins = 100; mqSaveProfile(); mqRefreshCoinUI(); });
    const win = (diff) => frame.evaluate((d) => {
      const ca = window.__ca; ca.cfg().mode = 'cpu'; ca.cfg().diff = d;
      ca.state().over = 'w'; ca.state().why = 'mate'; ca.finish();
      return document.querySelector('#endS').textContent;
    }, diff);
    expect(await win('easy')).toContain('+10');
    expect(await win('normal')).toContain('+25');
    expect(await win('hard')).toContain('+50');
    await expect(page.locator('.sidebar-coins .mq-coin-value')).toHaveText('185');
    expect(await page.evaluate(() => mqLoadProfile().coins), 'saved').toBe(185);
  });

  test('CHS-03 a loss, a draw or a two-player game pays nothing', async ({ page }) => {
    await withHook(page);
    const frame = await openChess(page);
    await page.evaluate(() => { mqProfile.coins = 100; });
    const end = (mode, over) => frame.evaluate(([m, o]) => {
      const ca = window.__ca; ca.cfg().mode = m; ca.cfg().diff = 'hard';
      ca.state().over = o; ca.state().why = 'mate'; ca.finish();
      return document.querySelector('#endS').textContent;
    }, [mode, over]);
    for (const [mode, over] of [['cpu', 'b'], ['cpu', 'draw'], ['pvp', 'w'], ['pvp', 'b']]) {
      expect(await end(mode, over), mode + ' ' + over).not.toContain('coins');
    }
    expect(await page.evaluate(() => mqProfile.coins)).toBe(100);
  });

  for (const [label, settings, silent] of [
    ['muted', { muted: true, volume: 0.4 }, true],
    ['at zero volume', { muted: false, volume: 0 }, true],
    ['on', { muted: false, volume: 0.4 }, false]
  ]) {
    test(`CHS-04 SND-02 with the site sound ${label}, chess is ${silent ? 'silent' : 'audible'}`, async ({ page }) => {
      await page.addInitScript(() => {
        window.__tones = 0;
        const proto = (window.AudioContext || window.webkitAudioContext).prototype;
        const real = proto.createOscillator;
        proto.createOscillator = function (...a) { window.__tones++; return real.apply(this, a); };
      });
      await page.evaluate((s) => localStorage.setItem('mathquest_sound_v1', JSON.stringify(s)), settings);
      const frame = await openChess(page);
      await game(page).locator('#bStart').click(); // the "Fight!" fanfare
      const tones = await frame.evaluate(() => window.__tones);
      if (silent) expect(tones).toBe(0);
      else expect(tones).toBeGreaterThan(0);
    });
  }
});
