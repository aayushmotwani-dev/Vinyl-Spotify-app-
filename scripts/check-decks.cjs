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

async function checkShelf(page) {
  const assert = require('node:assert/strict');
  const rail = page.locator('.spines');
  const first = rail.locator('button').first();
  for (const [width, height] of [[1440,1000], [390,844], [320,568], [844,390]]) {
    await page.setViewportSize({ width, height });
    await first.waitFor();
    await page.screenshot({path: 'proof/shelf-' + width + '.png'});
    assert.equal(await page.locator('.covers, .inlay').count(), 0);
    if (width < height) {
      const box = await rail.boundingBox();
      assert.ok(height - box.y - box.height >= height * .055, 'leave space below the shelf');
    }
    await first.focus();
    await page.keyboard.press('End');
    await page.waitForFunction(() => {
      const list = document.querySelector('.spines');
      return list.scrollWidth <= list.clientWidth || list.scrollLeft > 0;
    });
    await page.keyboard.press('Home');
    await page.keyboard.press('ArrowRight');
    await page.keyboard.press('Enter');
    await page.locator('.tracks button').first().waitFor();
    await page.screenshot({path: 'proof/sleeve-' + width + '.png'});
    await page.getByLabel('Close',{exact:true}).click();
    await page.getByLabel('Show covers').click();
    await page.locator('.covers').waitFor();
    await page.getByLabel('Show spines').click();
    await page.getByText('Playlists',{exact:true}).click();
    await first.waitFor();
    await page.getByText('Albums',{exact:true}).click();
    await first.waitFor();
    console.log('Shelf verified at',width);
  }
}

async function checkTouch(browser) {
  const assert = require('node:assert/strict');
  const phone = await browser.newPage({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true });
  phone.setDefaultTimeout(60000);
  await phone.goto('http://127.0.0.1:5173/');
  await phone.getByText('Try it without Spotify').tap();
  const shelf = phone.locator('.spines');
  await shelf.locator('button').first().waitFor();
  const session = await phone.context().newCDPSession(phone);
  const box = await shelf.boundingBox();
  const y = Math.round(box.y + box.height / 2);
  const touch = (type, x) => session.send('Input.dispatchTouchEvent', {
    type, touchPoints: type === 'touchEnd' ? [] : [{ x, y }],
  });
  await touch('touchStart', 315);
  for (let x = 299; x >= 75; x -= 16) await touch('touchMove', x);
  await touch('touchEnd');
  await phone.waitForFunction(() => document.querySelector('.spines').scrollLeft > 60);
  assert.equal(await phone.locator('.panel').count(), 0, 'swipe must not open a sleeve');
  assert.equal(await phone.locator('.covers').count(), 0);
  await shelf.locator('button').first().tap();
  await phone.locator('.tracks button').first().waitFor();
  await phone.getByLabel('Close', {exact:true}).tap();
  await phone.getByLabel('Light room').tap();
  await phone.screenshot({path:'proof/phone-spines.png'});
  await phone.close();
  console.log('Touch scroll, sleeve tap, close and light mode passed');
}

async function run() {
  const browser = await chromium.launch({
    executablePath: process.env.CHROME,
    args: ['--enable-unsafe-swiftshader', '--use-angle=swiftshader'],
  });
  try {
    await checkTouch(browser);
    const page = await browser.newPage({ viewport: { width: 1440, height: 1000 }, reducedMotion: 'reduce' });
    page.setDefaultTimeout(60000);
    page.on('pageerror', error => console.error(error.message));
    await page.goto('http://127.0.0.1:5173/');
    await page.waitForSelector('.stage.ready');
    await page.getByText('Try it without Spotify').click();
    await page.waitForSelector('.tag');
    await page.waitForSelector('.stage.ready');
    await checkShelf(page);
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
