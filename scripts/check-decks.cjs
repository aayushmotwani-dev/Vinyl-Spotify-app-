const { chromium } = require('playwright-core');

async function inspectControls() {
  const player = window.probe;
  // ResizeObserver runs before the next render. Wait for the camera to refit.
  for (let frame = 0; frame < 3; frame++) await new Promise(requestAnimationFrame);
  const rect = player.canvas.getBoundingClientRect();
  const failures = [];
  let checked = 0;
  for (const [name, part] of player.moving) {
    if (!/^(Speed|Start$|Volume|Lamp|Shuffle|Lever|Wear|Next|Previous|Needlelight)/.test(name)) continue;
    const point = part.group.getWorldPosition(part.home.clone());
    point.y += .06;
    point.project(player.camera);
    const clientX = Math.round(rect.left + (point.x + 1) * rect.width / 2);
    const clientY = Math.round(rect.top + (1 - point.y) * rect.height / 2);
    const event = new PointerEvent('pointerdown', { clientX, clientY, pointerType: 'touch' });
    const target = player.partAt(event);
    const onCanvas = document.elementFromPoint(clientX, clientY) === player.canvas;
    // A generous hit area can conceal actual geometry overlap.
    const objects = [player.arm, player.record, player.platter, player.deck];
    const visible = player.ray(event).intersectObjects(objects, true)[0]?.object.userData.part;
    if (!onCanvas || target !== name || (/^(Start|Speed|Lamp|Shuffle)/.test(name) && visible !== name)) {
      failures.push({ name, clientX, clientY, target, onCanvas, visible });
    }
    checked++;
  }
  return { checked, failures };
}

async function run() {
  const browser = await chromium.launch({
    executablePath: process.env.CHROME,
    args: ['--enable-unsafe-swiftshader', '--use-angle=swiftshader'],
  });
  try {
    const page = await browser.newPage({ viewport: { width: 1440, height: 1000 }, reducedMotion: 'reduce' });
    page.setDefaultTimeout(60000);
    page.on('pageerror', error => console.error(error.message));
    await page.goto('http://127.0.0.1:5173/');
    await page.waitForSelector('.stage.ready');
    await page.getByText('Try it without Spotify').click();
    await page.waitForSelector('.tag');
    await page.waitForSelector('.stage.ready');
    const decks = ['retro', 'classic', 'transparent', 'neon', 'cyberpunk', 'field', 'jaipur'];
    for (const [width, height] of [[1440, 1000], [390, 844]]) {
      await page.setViewportSize({ width, height });
      for (const id of decks) {
        await page.evaluate(id => window.probe.setDeck(id), id);
        const { checked, failures } = await page.evaluate(inspectControls);
        console.log(id, width, checked, 'controls checked', JSON.stringify(failures));
        if (checked < 7 || failures.length) process.exitCode = 1;
        await page.screenshot({ path: `proof/${id}-${width}.png` });
      }
    }
  } finally {
    await browser.close();
  }
}

run().catch(error => { console.error(error); process.exitCode = 1; });
