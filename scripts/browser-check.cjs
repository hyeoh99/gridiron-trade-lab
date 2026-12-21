const { test } = require('node:test');
const assert = require('node:assert/strict');
const { chromium, firefox, webkit } = require('playwright');
const { existsSync } = require('node:fs');

// Local fixtures keep this test independent of weekly rankings and prevent real saves.
const players = [
    { id: '1', name: 'Jaxon Smith-Njigba', position: 'WR', team: 'SEA', value: 90 },
    { id: '2', name: "Ja'Marr Chase", position: 'WR', team: 'CIN', value: 85 }
];
const trade = {
    season: '2026', week: 15, scoring: 'HALF', superflex: false,
    side_a_players: [players[0]], side_b_players: [players[1]],
    side_a_value: 90, side_b_value: 85, fairness_score: 94
};

async function checkPages(page, width) {
    const saved = [];
    let simulateError = false;
    page.setDefaultTimeout(6000);
    await page.route('http://localhost:3310/**', route => {
        const request = route.request();
        const path = new URL(request.url()).pathname;
        if (path === '/api/analyze') {
            return route.fulfill({ json: request.method() === 'POST' ? trade : players });
        }
        if (path === '/api/trades') {
            if (simulateError) return route.fulfill({ status: 503, json: {} });
            if (request.method() === 'GET') return route.fulfill({ json: saved });
            const body = request.postDataJSON();
            const row = {
                ...body, side_a: body.side_a_players, side_b: body.side_b_players,
                created_at: new Date().toISOString()
            };
            saved.push(row);
            return route.fulfill({ status: 201, json: row });
        }
        const file = 'public' + (path === '/' ? '/index.html' : path);
        if (!existsSync(file)) return route.fulfill({ status: 404 });
        return route.fulfill({ path: file });
    });

    async function checkWidth() {
        const fits = await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1);
        assert.ok(fits, page.url() + ' overflows at ' + width);
    }

    async function navigate(name) {
        await page.locator('nav').getByText(name, { exact: true }).click();
        await checkWidth();
    }

    await page.goto('http://localhost:3310/');
    await checkWidth();
    await navigate('About');
    await navigate('Dashboard');
    await page.getByText(/No saved trades/).waitFor();
    simulateError = true;
    await page.click('#refresh');
    await page.getByText(/Could not load/).waitFor();
    simulateError = false;
    await navigate('Analyzer');
    const inputs = page.getByRole('searchbox');
    await inputs.nth(0).fill('Jaxn Smith');
    await page.getByRole('button', { name: /Add Jaxon/ }).click();
    await inputs.nth(1).fill('Chase');
    await page.getByRole('button', { name: /Add Ja.Marr/ }).click();
    await page.click('#evaluate');
    await page.waitForSelector('#chart canvas');
    const values = await page.evaluate(() => Chart.getChart(document.querySelector('canvas')).data.datasets[0].data);
    assert.deepEqual(values, [90, 85]);
    await checkWidth();
    await page.click('#save');
    await page.getByText('Trade saved.').waitFor();
    await navigate('Dashboard');
    await page.getByText(/94% fair/).waitFor();
    assert.equal(await page.locator('#history li').count(), 2);
    await checkWidth();
    await navigate('Home');
}

const browsers = {
    chrome: () => chromium.launch({ channel: 'chrome' }),
    msedge: () => chromium.launch({ channel: 'msedge' }),
    firefox: () => firefox.launch(),
    webkit: () => webkit.launch()
};

const selected = process.argv.slice(2);
for (const name of selected.length ? selected : Object.keys(browsers)) {
    test(name, async () => {
        const browser = await browsers[name]();
        try {
            for (const width of [1280, 375]) {
                const page = await browser.newPage({ viewport: { width, height: 850 } });
                await checkPages(page, width);
                await page.close();
            }
        } finally {
            await browser.close();
        }
    });
}
