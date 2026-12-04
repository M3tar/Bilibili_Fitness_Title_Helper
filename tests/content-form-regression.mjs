import assert from 'node:assert/strict';
import { existsSync } from 'node:fs';
import { createRequire } from 'node:module';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const require = createRequire(import.meta.url);
const { chromium } = require('playwright');

const testDirectory = path.dirname(fileURLToPath(import.meta.url));
const projectDirectory = path.dirname(testDirectory);
const contentScriptPath = path.join(projectDirectory, 'content.js');
const desiredCollection = '「完整版」欧阳·Give Me Five 直播回放';
const browserExecutable = [
    process.env.BILIBILI_TEST_BROWSER,
    chromium.executablePath(),
    '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome'
].find((candidate) => candidate && existsSync(candidate));

if (!browserExecutable) {
    throw new Error('No Chromium-compatible browser was found for the regression test');
}

const browser = await chromium.launch({
    headless: true,
    executablePath: browserExecutable
});

try {
    const page = await browser.newPage({ viewport: { width: 1440, height: 1000 } });
    await page.setContent(`
        <!doctype html>
        <meta charset="utf-8">
        <style>
            .field-row { display: flex; align-items: center; gap: 24px; margin: 20px; min-height: 48px; }
            .field-row > label { width: 120px; }
            .selector-container, .video-season-select { position: relative; width: 420px; min-height: 42px; border: 1px solid #aaa; }
            .select-item-cont { min-height: 40px; padding: 10px; margin: 0; }
            .mock-options { display: none; position: absolute; top: 42px; left: 0; width: 100%; background: white; z-index: 10; }
            .mock-options.open { display: block; }
            .bcc-option, [role="option"] { min-height: 36px; padding: 8px; }
            .tag-control { width: 700px; min-height: 48px; }
            .tag-chip { display: inline-flex; gap: 4px; margin-right: 8px; }
            .tag-chip svg { width: 12px; height: 12px; }
            .tag-input { width: 240px; height: 36px; }
            .recommendations { margin-top: 8px; }
        </style>

        <div class="field-row">
            <label>标题</label>
            <input aria-label="标题" maxlength="80" value="旧标题">
        </div>

        <button id="bulk-collection" type="button"><span>加入合集</span></button>

        <div class="field-row">
            <label>分区</label>
            <div class="selector-container" id="category-select">
                <div class="selector-value-wrap">
                    <p class="select-item-cont select-item-cont-inserted">vlog</p>
                </div>
                <div class="mock-options">
                    <p class="label-item-v2-content">vlog</p>
                    <p class="label-item-v2-content">健身</p>
                </div>
            </div>
        </div>

        <div class="field-row">
            <label>加入合集</label>
            <div class="video-season-select" id="collection-select">
                <span class="season-enter-text-name">${desiredCollection}</span>
                <span class="clear">清除</span>
                <div class="mock-options">
                    <p class="season-item-title">${desiredCollection}</p>
                </div>
            </div>
        </div>

        <div class="field-row">
            <label>标签</label>
            <div class="tag-control" id="tag-control">
                <div id="tag-chips">
                    <div class="tag-chip"><p>健身</p><svg viewBox="0 0 12 12"><path d="M2 2L10 10M10 2L2 10"></path></svg></div>
                    <div class="tag-chip"><p>健身操</p><svg viewBox="0 0 12 12"><path d="M2 2L10 10M10 2L2 10"></path></svg></div>
                    <div class="tag-chip"><p>减肥</p><svg viewBox="0 0 12 12"><path d="M2 2L10 10M10 2L2 10"></path></svg></div>
                    <div class="tag-chip"><p>训练</p><svg viewBox="0 0 12 12"><path d="M2 2L10 10M10 2L2 10"></path></svg></div>
                </div>
                <input class="tag-input" placeholder="按回车键Enter创建标签">
                <span class="hint">按回车键Enter创建标签</span>
                <div class="recommendations">推荐标签：
                    <span class="recommend-tag">健身</span>
                    <span class="recommend-tag">减肥</span>
                    <span class="recommend-tag">训练</span>
                </div>
            </div>
        </div>

        <script>
            window.__contentMessageListener = null;
            window.chrome = {
                runtime: {
                    lastError: null,
                    onMessage: {
                        addListener(listener) {
                            window.__contentMessageListener = listener;
                        }
                    },
                    sendMessage(_message, callback) {
                        if (callback) callback();
                    }
                }
            };

            function installSelect(select) {
                const selection = select.querySelector('.select-item-cont, .season-enter-text-name');
                const options = select.querySelector('.mock-options');
                select.addEventListener('click', () => options.classList.add('open'));
                options.querySelectorAll('.label-item-v2-content, .select-option-item, .season-item-title').forEach((option) => {
                    option.addEventListener('click', (event) => {
                        event.stopPropagation();
                        selection.textContent = option.textContent.trim();
                        options.classList.remove('open');
                    });
                });
            }

            installSelect(document.querySelector('#category-select'));
            installSelect(document.querySelector('#collection-select'));

            let backspaceArmed = false;
            const removalDelays = [650, 1100, 120];
            let removalIndex = 0;
            document.querySelector('.tag-input').addEventListener('keydown', (event) => {
                if (event.key === 'Backspace' && event.currentTarget.value === '') {
                    if (!backspaceArmed) {
                        backspaceArmed = true;
                        return;
                    }
                    const lastChip = document.querySelector('#tag-chips .tag-chip:last-child');
                    const removalDelay = removalDelays[removalIndex % removalDelays.length];
                    removalIndex += 1;
                    setTimeout(() => lastChip?.remove(), removalDelay);
                    backspaceArmed = false;
                }
            });
            function appendTag(value) {
                // A late page update overwrites the category after its early success.
                document.querySelector('#category-select .select-item-cont').textContent = 'vlog';
                const chip = document.createElement('div');
                chip.className = 'tag-chip';
                const label = document.createElement('p');
                label.textContent = value;
                chip.append(label);
                const remove = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
                remove.setAttribute('viewBox', '0 0 12 12');
                chip.append(remove);
                document.querySelector('#tag-chips').append(chip);
            }

            const additionDelays = [900, 300];
            let additionIndex = 0;
            document.querySelector('.recommendations').addEventListener('click', (event) => {
                if (!event.target.matches('.recommend-tag')) return;
                const value = event.target.textContent.trim();
                const additionDelay = additionDelays[additionIndex % additionDelays.length];
                additionIndex += 1;
                setTimeout(() => appendTag(value), additionDelay);
            });
        </script>
    `);

    await page.addScriptTag({ path: contentScriptPath });
    const response = await page.evaluate((collection) => new Promise((resolve, reject) => {
        const listener = window.__contentMessageListener;
        if (!listener) {
            reject(new Error('content message listener was not installed'));
            return;
        }

        const keepPortOpen = listener({
            type: 'FILL_UPLOAD_FORM',
            payload: {
                title: '「2026-09-07 周一｜臀腿肌力」欧阳-Give Me Five 直播回放录屏完整版',
                category: '健身',
                collection,
                tags: ['减肥', '健身', '训练']
            }
        }, {}, resolve);

        if (keepPortOpen !== true) {
            reject(new Error('fill request did not keep the response port open'));
        }
    }), desiredCollection);

    const actual = await page.evaluate(() => ({
        category: document.querySelector('#category-select .select-item-cont').textContent.trim(),
        collection: document.querySelector('#collection-select .season-enter-text-name').textContent.trim(),
        tags: Array.from(document.querySelectorAll('#tag-chips .tag-chip')).map((chip) => {
            return chip.querySelector('p').textContent.trim();
        }).sort()
    }));

    assert.equal(response.success, true, JSON.stringify(response.results));
    assert.deepEqual(actual, {
        category: '健身',
        collection: desiredCollection,
        tags: ['健身', '减肥', '训练'].sort()
    });
    // A page that refuses the correction must never retain the earlier success.
    await page.evaluate(() => {
        document.querySelector('#category-select .select-item-cont').textContent = 'vlog';
        document.querySelector('#category-select .mock-options').addEventListener('click', (event) => {
            event.stopImmediatePropagation();
        }, true);
    });
    const rejectedCategory = await page.evaluate(() => new Promise((resolve) => {
        window.__contentMessageListener({ type: 'FILL_UPLOAD_FORM', payload: { category: '健身' } }, {}, resolve);
    }));
    assert.equal(rejectedCategory.results.find((result) => result.field === 'category')?.success, false);
    console.log('content form regression: PASS');
} finally {
    await browser.close();
}
