import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const require = createRequire(import.meta.url);
const { chromium } = require('playwright');

const testDirectory = path.dirname(fileURLToPath(import.meta.url));
const projectDirectory = path.dirname(testDirectory);
const contentScriptPath = path.join(projectDirectory, 'content.js');
const coverUploadBridgePath = path.join(projectDirectory, 'cover-upload-bridge.js');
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

async function verifyCoverUploadBridge() {
    const page = await browser.newPage();

    try {
        await page.route('https://member.bilibili.com/**', (route) => route.fulfill({
            contentType: 'text/html',
            body: `
            <!doctype html>
            <meta charset="utf-8">
            <script>
                window.fetch = async () => new Response(JSON.stringify({
                    code: 0,
                    data: { url: 'https://i.example.test/cover.jpg' }
                }), {
                    status: 200,
                    headers: { 'content-type': 'application/json' }
                });

                window.XMLHttpRequest = class MockXMLHttpRequest extends EventTarget {
                    constructor() {
                        super();
                        this.status = 200;
                        this.responseType = '';
                        this.responseText = JSON.stringify({
                            code: 0,
                            data: { url: 'https://i.example.test/cover-xhr.jpg' }
                        });
                    }

                    open() {}

                    send() {
                        queueMicrotask(() => this.dispatchEvent(new Event('loadend')));
                    }
                };
            </script>
            `
        }));
        await page.goto('https://member.bilibili.com/platform/upload/video/frame');
        await page.addScriptTag({ path: coverUploadBridgePath });

        const results = await page.evaluate(async () => {
            async function observe(token, action) {
                return await new Promise((resolve, reject) => {
                    const timeout = setTimeout(() => reject(new Error(`No bridge result for ${token}`)), 1000);
                    const onResult = (event) => {
                        const detail = JSON.parse(event.detail);
                        if (detail.token !== token) return;
                        clearTimeout(timeout);
                        window.removeEventListener('BILIBILI_FITNESS_COVER_UPLOAD_RESULT', onResult);
                        resolve(detail);
                    };
                    window.addEventListener('BILIBILI_FITNESS_COVER_UPLOAD_RESULT', onResult);
                    window.dispatchEvent(new CustomEvent('BILIBILI_FITNESS_COVER_UPLOAD_WATCH', {
                        detail: JSON.stringify({ token })
                    }));
                    action();
                });
            }

            const fetchResult = await observe('fetch-token', () => {
                void window.fetch('/x/vu/web/cover/up', { method: 'POST' });
            });
            const xhrResult = await observe('xhr-token', () => {
                const request = new XMLHttpRequest();
                request.open('POST', '/x/vu/web/cover/up');
                request.send();
            });
            return { fetchResult, xhrResult };
        });

        assert.deepEqual(results, {
            fetchResult: {
                token: 'fetch-token',
                transport: 'fetch',
                bridgeVersion: '1.28',
                ok: true,
                status: 200,
                code: 0,
                hasUrl: true,
                url: 'https://i.example.test/cover.jpg',
                message: ''
            },
            xhrResult: {
                token: 'xhr-token',
                transport: 'xhr',
                bridgeVersion: '1.28',
                ok: true,
                status: 200,
                code: 0,
                hasUrl: true,
                url: 'https://i.example.test/cover-xhr.jpg',
                message: ''
            }
        });
    } finally {
        await page.close();
    }
}

async function runCoverScenario({
    updatePreview,
    withDistractorInput = false,
    transformedCanvasPreview = false,
    hideMainPreview = false,
    firstCommitGetsOverwritten = false,
    headingCoverLabel = false,
    firstSubmitStallsInEditor = false,
    coverUploadApiMode = 'success',
    wrongFinalPreview = false,
    delayedGufaCanvas = false,
    cdnPreview = false,
    firstPreviewDelay = 300,
    returnedCdnHost = 'i0.hdslb.com'
}) {
    const page = await browser.newPage({ viewport: { width: 1280, height: 900 } });

    try {
        await page.route('https://i0.hdslb.com/**', (route) => {
            if (route.request().headers().origin) return route.abort();
            return route.fulfill({ contentType: 'image/png', body: readFileSync(path.join(projectDirectory, 'covers/zhang-feng-gufa.png')) });
        });
        await page.setContent(`
            <!doctype html>
            <meta charset="utf-8">
            <style>
                .cover-setting { display: flex; align-items: flex-start; gap: 24px; margin: 40px; }
                .cover-main { display: block; width: 320px; height: 180px; object-fit: cover; }
                .cover-crop-modal {
                    position: fixed;
                    inset: 120px 220px;
                    display: none;
                    padding: 24px;
                    background: white;
                    border: 1px solid #aaa;
                    z-index: 20;
                }
                .cover-crop-modal.open { display: block; }
                .crop-preview { width: 480px; height: 270px; object-fit: cover; background: #ddd; }
                button { width: 100px; height: 40px; }
            </style>

            <div class="cover-setting">
                ${headingCoverLabel ? '<h3>封面</h3>' : '<label>封面</label>'}
                <div class="cover-upload-area">
                    ${hideMainPreview ? '<div id="cover-preview" style="display:none"></div>' : withDistractorInput ? '<div id="cover-preview" class="cover-main cover-background-preview" aria-label="当前封面"></div>' : '<img id="cover-preview" class="cover-main" alt="当前封面">'}
                    ${withDistractorInput ? '<button id="cover-entry" type="button">封面设置</button>' : '<input id="cover-input" class="cover-file-input" type="file" accept="image/png,image/jpeg">'}
                </div>
            </div>

            ${withDistractorInput ? '<div class="video-default-screenshot"><span>视频默认截图</span><input id="screenshot-input" type="file" accept="image/png,image/jpeg"></div><div id="cover-chooser" class="cover-chooser-modal" role="dialog" aria-label="封面设置" style="display:none"><button id="local-cover-entry" type="button">本地上传</button><div id="local-cover-input-host"></div></div>' : ''}

            <div id="cover-modal" class="cover-crop-modal" role="dialog" aria-label="封面裁剪">
                <h2>封面裁剪</h2>
                ${transformedCanvasPreview ? '<canvas id="crop-preview" class="lower-canvas crop-preview" width="420" height="236" aria-label="裁剪预览"></canvas>' : '<img id="crop-preview" class="crop-preview" alt="裁剪预览">'}
                <button id="confirm-cover" type="button">完成</button>
            </div>

            <script>
                function makeImageDataUrl(color) {
                    const canvas = document.createElement('canvas');
                    canvas.width = 320;
                    canvas.height = 180;
                    const context = canvas.getContext('2d');
                    context.fillStyle = color;
                    context.fillRect(0, 0, canvas.width, canvas.height);
                    context.fillStyle = color === '#c62828' ? '#ffffff' : '#111111';
                    context.font = 'bold 48px sans-serif';
                    context.fillText(color === '#c62828' ? 'OLD' : 'TARGET', 40, 105);
                    return canvas.toDataURL('image/png');
                }

                window.__contentMessageListener = null;
                window.__targetCoverDataUrl = ${JSON.stringify(delayedGufaCanvas ? `data:image/png;base64,${readFileSync(path.join(projectDirectory, 'covers/zhang-feng-gufa.png')).toString('base64')}` : '')} || makeImageDataUrl('#29b6f6');
                window.__targetDrawn = false;
                window.__defaultScreenshotDataUrl = makeImageDataUrl('#66bb6a');
                window.__selectedCoverInput = '';
                window.__coverConfirmCount = 0;
                window.__coverUploadWatchToken = '';
                window.addEventListener('BILIBILI_FITNESS_COVER_UPLOAD_WATCH', (event) => {
                    try {
                        window.__coverUploadWatchToken = JSON.parse(event.detail).token || '';
                    } catch (_error) {
                        window.__coverUploadWatchToken = '';
                    }
                });
                const initialPreview = document.querySelector('#cover-preview');
                const initialPreviewUrl = makeImageDataUrl('#c62828');
                if (initialPreview instanceof HTMLImageElement) {
                    initialPreview.src = initialPreviewUrl;
                } else {
                    initialPreview.style.backgroundImage = 'url("' + initialPreviewUrl + '")';
                }
                initialPreview.dataset.kind = 'initial';
                window.chrome = {
                    runtime: {
                        lastError: null,
                        getURL() {
                            return window.__targetCoverDataUrl;
                        },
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

                let pendingCoverUrl = '';
                let pendingCoverKind = '';
                function handleCoverFileChange(event, kind) {
                    pendingCoverUrl = URL.createObjectURL(event.currentTarget.files[0]);
                    pendingCoverKind = kind;
                    window.__selectedCoverInput = kind;
                    const confirmButton = document.querySelector('#confirm-cover');
                    if (${JSON.stringify(firstSubmitStallsInEditor)} && window.__coverConfirmCount >= 1) {
                        document.querySelector('#cover-uploading')?.remove();
                        confirmButton.textContent = '完成';
                        confirmButton.disabled = false;
                        confirmButton.style.display = '';
                    }
                    const cropPreview = document.querySelector('#crop-preview');
                    const cropPreviewUrl = kind === 'cover'
                        ? pendingCoverUrl
                        : window.__defaultScreenshotDataUrl;
                    if (cropPreview instanceof HTMLCanvasElement) {
                        if (${JSON.stringify(delayedGufaCanvas)}) {
                            const context = cropPreview.getContext('2d');
                            context.fillStyle = '#66bb6a';
                            context.fillRect(0, 0, cropPreview.width, cropPreview.height);
                        }
                        const image = new Image();
                        image.onload = () => {
                            const drawTarget = () => {
                            const context = cropPreview.getContext('2d');
                            context.drawImage(image, 0, 0, cropPreview.width, cropPreview.height);
                            context.fillStyle = 'rgba(0, 0, 0, 0.4)';
                            context.fillRect(0, 0, cropPreview.width, cropPreview.height);
                            window.__targetDrawn = true;
                            };
                            setTimeout(drawTarget, ${JSON.stringify(delayedGufaCanvas)} ? 1200 : 0);
                        };
                        image.src = cropPreviewUrl;
                    } else {
                        cropPreview.src = cropPreviewUrl;
                    }
                    document.querySelector('#cover-modal').classList.add('open');
                }

                const directCoverInput = document.querySelector('#cover-input');
                directCoverInput?.addEventListener('change', (event) => handleCoverFileChange(event, 'cover'));

                const screenshotInput = document.querySelector('#screenshot-input');
                screenshotInput?.addEventListener('change', (event) => handleCoverFileChange(event, 'default-screenshot'));

                document.querySelector('#cover-entry')?.addEventListener('click', () => {
                    document.querySelector('#cover-chooser').style.display = 'block';
                });

                document.querySelector('#local-cover-entry')?.addEventListener('click', () => {
                    const input = document.createElement('input');
                    input.id = 'cover-input';
                    input.className = 'cover-file-input';
                    input.type = 'file';
                    input.accept = 'image/png,image/jpeg';
                    input.addEventListener('change', (event) => handleCoverFileChange(event, 'cover'));
                    document.querySelector('#local-cover-input-host').append(input);
                });

                document.querySelector('#confirm-cover').addEventListener('click', () => {
                    window.__lastCoverConfirmAt = Date.now();
                    window.__coverConfirmCount += 1;
                    const commitNumber = window.__coverConfirmCount;
                    const committedTarget = !${JSON.stringify(delayedGufaCanvas)} || window.__targetDrawn;
                    const modal = document.querySelector('#cover-modal');
                    if (${JSON.stringify(firstSubmitStallsInEditor)} && commitNumber === 1) {
                        const oldButton = document.querySelector('#confirm-cover');
                        const loadingButton = oldButton.cloneNode(true);
                        loadingButton.id = 'cover-uploading';
                        loadingButton.textContent = '上传中';
                        loadingButton.disabled = true;
                        oldButton.style.display = 'none';
                        oldButton.insertAdjacentElement('afterend', loadingButton);
                    } else {
                        modal.classList.remove('open');
                    }
                    if (${JSON.stringify(updatePreview)}) {
                        setTimeout(() => {
                            const preview = document.querySelector('#cover-preview');
                            const nextPreviewUrl = pendingCoverKind === 'cover' && committedTarget && !${JSON.stringify(wrongFinalPreview)}
                                ? (${JSON.stringify(cdnPreview)} ? 'https://i0.hdslb.com/bfs/archive/test-cover.png@284w_213h_1c.webp' : pendingCoverUrl)
                                : window.__defaultScreenshotDataUrl;
                            if (preview instanceof HTMLImageElement) {
                                preview.src = nextPreviewUrl;
                            } else {
                                preview.style.backgroundImage = 'url("' + nextPreviewUrl + '")';
                            }
                            preview.dataset.kind = pendingCoverKind;
                        }, commitNumber === 1 ? ${JSON.stringify(firstPreviewDelay)} : 300);
                        if (${JSON.stringify(firstCommitGetsOverwritten)} && commitNumber === 1) {
                            setTimeout(() => {
                                const preview = document.querySelector('#cover-preview');
                                if (preview instanceof HTMLImageElement) {
                                    preview.src = window.__defaultScreenshotDataUrl;
                                } else {
                                    preview.style.backgroundImage = 'url("' + window.__defaultScreenshotDataUrl + '")';
                                }
                                preview.dataset.kind = 'default-screenshot';
                            }, 900);
                        }
                    }
                    if (${JSON.stringify(coverUploadApiMode)} !== 'missing') {
                        setTimeout(() => {
                            window.dispatchEvent(new CustomEvent('BILIBILI_FITNESS_COVER_UPLOAD_RESULT', {
                                detail: JSON.stringify({
                                    token: window.__coverUploadWatchToken,
                                    ok: ${JSON.stringify(coverUploadApiMode)} === 'success',
                                    status: 200,
                                    code: ${JSON.stringify(coverUploadApiMode)} === 'success' ? 0 : -1,
                                    hasUrl: ${JSON.stringify(coverUploadApiMode)} === 'success',
                                    url: ${JSON.stringify(cdnPreview)} ? 'https://' + ${JSON.stringify(returnedCdnHost)} + '/bfs/archive/test-cover.png' : '',
                                    message: ${JSON.stringify(coverUploadApiMode)} === 'success' ? '' : 'mock upload failed'
                                })
                            }));
                        }, 40);
                    }
                });
            </script>
        `);

        await page.addScriptTag({ path: contentScriptPath });
        const response = await page.evaluate(() => new Promise((resolve, reject) => {
            const listener = window.__contentMessageListener;
            if (!listener) {
                reject(new Error('content message listener was not installed'));
                return;
            }

            const keepPortOpen = listener({
                type: 'FILL_UPLOAD_FORM',
                payload: {
                    cover: {
                        path: 'covers/test-cover.png',
                        filename: 'test-cover.png'
                    }
                }
            }, {}, resolve);

            if (keepPortOpen !== true) {
                reject(new Error('fill request did not keep the response port open'));
            }
        }));

        const responseDelay = await page.evaluate(() => Date.now() - window.__lastCoverConfirmAt);
        await page.waitForTimeout(firstCommitGetsOverwritten ? 1800 : 450);
        const pageState = await page.evaluate(() => ({
            selectedInput: window.__selectedCoverInput,
            previewKind: document.querySelector('#cover-preview').dataset.kind,
            confirmCount: window.__coverConfirmCount
        }));
        console.log('cover scenario:', JSON.stringify({ updatePreview, wrongFinalPreview, delayedGufaCanvas, hideMainPreview, firstCommitGetsOverwritten, firstSubmitStallsInEditor }),
            response.results.find((result) => result.field === 'cover')?.success);
        return { response, pageState, responseDelay };
    } finally {
        await page.close();
    }
}

try {
    const alternateCdn = await runCoverScenario({ updatePreview: true, transformedCanvasPreview: true,
        delayedGufaCanvas: true, cdnPreview: true, withDistractorInput: true, returnedCdnHost: 'archive.biliimg.com' });
    assert.equal(alternateCdn.response.results.find((result) => result.field === 'cover')?.success, true,
        JSON.stringify(alternateCdn.response.results));
    assert.equal(alternateCdn.pageState.confirmCount, 1);
    const immediateCover = await runCoverScenario({ updatePreview: true });
    assert.equal(immediateCover.response.results.find((result) => result.field === 'cover')?.success, true);
    assert.ok(immediateCover.responseDelay < 2000, `必要校验通过后不应继续等待：${immediateCover.responseDelay}ms`);
    const latePreview = await runCoverScenario({ updatePreview: true, firstPreviewDelay: 6500 });
    assert.equal(latePreview.response.results.find((result) => result.field === 'cover')?.success, true);
    assert.equal(latePreview.pageState.confirmCount, 1, '首次预览较晚生效时应继续确认，不应重新上传');
    if (process.env.BILIBILI_TEST_LATE_ONLY) {
        console.log('late cover preview regression: PASS');
    } else {
    await verifyCoverUploadBridge();

    const cdnCover = await runCoverScenario({ updatePreview: true, transformedCanvasPreview: true, delayedGufaCanvas: true, cdnPreview: true });
    assert.equal(cdnCover.response.results.find((result) => result.field === 'cover')?.success, true,
        JSON.stringify(cdnCover.response.results));
    assert.equal(cdnCover.pageState.confirmCount, 1, 'CDN 缩略图不可读取像素时不应重复上传');

    const delayedCover = await runCoverScenario({ updatePreview: true, transformedCanvasPreview: true, delayedGufaCanvas: true });
    assert.equal(delayedCover.response.results.find((result) => result.field === 'cover')?.success,
        true, JSON.stringify(delayedCover.response.results));
    assert.equal(delayedCover.pageState.confirmCount, 1, '应等待内置古法健身图绘制完成后再提交');

    const wrongCover = await runCoverScenario({ updatePreview: true, wrongFinalPreview: true });
    assert.equal(wrongCover.response.results.find((result) => result.field === 'cover')?.success,
        false, '接口成功但主封面是视频截图时，不能报告目标封面成功');
    const wrongDebug = wrongCover.response.results.find((result) => result.field === 'cover').debug.join('\n');
    assert.match(wrongDebug, /pixelDifference/);
    assert.match(wrongDebug, /接口图片地址/);
    assert.match(wrongDebug, /预览候选 1/);
    assert.ok(!wrongDebug.includes('data:image/png;base64,'), '诊断不能包含内嵌图片全文');

    const failedUpload = await runCoverScenario({ updatePreview: false });
    const failedCoverResult = failedUpload.response.results.find((result) => result.field === 'cover');
    assert.equal(failedCoverResult?.success, false, JSON.stringify(failedUpload.response.results));

    const successfulUpload = await runCoverScenario({ updatePreview: true });
    const successfulCoverResult = successfulUpload.response.results.find((result) => result.field === 'cover');
    assert.equal(successfulCoverResult?.success, true, JSON.stringify(successfulUpload.response.results));

    const previewChangedWithoutApiUpload = await runCoverScenario({
        updatePreview: true,
        coverUploadApiMode: 'missing'
    });
    const missingApiResult = previewChangedWithoutApiUpload.response.results.find((result) => result.field === 'cover');
    assert.equal(
        missingApiResult?.success,
        false,
        `Preview changes must not count as a real cover upload: ${JSON.stringify(previewChangedWithoutApiUpload.response.results)}`
    );

    const uploadWithDefaultScreenshotInput = await runCoverScenario({
        updatePreview: true,
        withDistractorInput: true
    });
    const exactCoverResult = uploadWithDefaultScreenshotInput.response.results.find((result) => result.field === 'cover');
    assert.equal(exactCoverResult?.success, true, JSON.stringify(uploadWithDefaultScreenshotInput.response.results));
    assert.deepEqual(uploadWithDefaultScreenshotInput.pageState, {
        selectedInput: 'cover',
        previewKind: 'cover',
        confirmCount: 1
    });

    const uploadWithTransformedCanvasPreview = await runCoverScenario({
        updatePreview: true,
        transformedCanvasPreview: true
    });
    const transformedCanvasResult = uploadWithTransformedCanvasPreview.response.results.find((result) => result.field === 'cover');
    assert.equal(transformedCanvasResult?.success, true, JSON.stringify(uploadWithTransformedCanvasPreview.response.results));
    assert.deepEqual(uploadWithTransformedCanvasPreview.pageState, {
        selectedInput: 'cover',
        previewKind: 'cover',
        confirmCount: 1
    });

    const uploadWithoutDiscoverableMainPreview = await runCoverScenario({
        updatePreview: true,
        transformedCanvasPreview: true,
        hideMainPreview: true
    });
    const hiddenMainPreviewResult = uploadWithoutDiscoverableMainPreview.response.results.find((result) => result.field === 'cover');
    assert.equal(hiddenMainPreviewResult?.success, false, JSON.stringify(uploadWithoutDiscoverableMainPreview.response.results));
    assert.deepEqual(uploadWithoutDiscoverableMainPreview.pageState, {
        selectedInput: 'cover',
        previewKind: 'cover',
        confirmCount: 1
    });

    const uploadOverwrittenAfterFirstCommit = await runCoverScenario({
        updatePreview: true,
        firstCommitGetsOverwritten: true,
        headingCoverLabel: true
    });
    const overwrittenCommitResult = uploadOverwrittenAfterFirstCommit.response.results.find((result) => result.field === 'cover');
    assert.equal(overwrittenCommitResult?.success, true, JSON.stringify(uploadOverwrittenAfterFirstCommit.response.results));
    assert.equal(overwrittenCommitResult?.message, '已通过 B 站封面接口上传并确认页面封面');
    assert.deepEqual(uploadOverwrittenAfterFirstCommit.pageState, {
        selectedInput: 'cover',
        // A later change is outside the completed task; no hidden monitoring
        // or automatic re-upload is allowed after returning success.
        previewKind: 'default-screenshot',
        confirmCount: 1
    });

    const uploadStalledInEditorAfterFirstSubmit = await runCoverScenario({
        updatePreview: true,
        firstSubmitStallsInEditor: true
    });
    const stalledEditorResult = uploadStalledInEditorAfterFirstSubmit.response.results.find((result) => result.field === 'cover');
    assert.equal(stalledEditorResult?.success, true, JSON.stringify(uploadStalledInEditorAfterFirstSubmit.response.results));
    assert.equal(stalledEditorResult?.message, '封面首次提交未完成，已自动重试并确认编辑器提交');
    assert.deepEqual(uploadStalledInEditorAfterFirstSubmit.pageState, {
        selectedInput: 'cover',
        previewKind: 'cover',
        confirmCount: 2
    });

    console.log('content cover regression: PASS');
    }
} finally {
    await browser.close();
}
