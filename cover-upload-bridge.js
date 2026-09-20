(function() {
    const WATCH_EVENT = 'BILIBILI_FITNESS_COVER_UPLOAD_WATCH';
    const ACK_EVENT = 'BILIBILI_FITNESS_COVER_UPLOAD_ACK';
    const RESULT_EVENT = 'BILIBILI_FITNESS_COVER_UPLOAD_RESULT';
    const COVER_UPLOAD_PATH = '/x/vu/web/cover/up';

    if (window.__bilibiliFitnessCoverUploadBridgeInjected) {
        return;
    }
    window.__bilibiliFitnessCoverUploadBridgeInjected = true;

    let activeToken = '';

    function parseDetail(detail) {
        try {
            return typeof detail === 'string' ? JSON.parse(detail) : detail;
        } catch (_error) {
            return null;
        }
    }

    function emit(type, payload) {
        window.dispatchEvent(new CustomEvent(type, {
            detail: JSON.stringify(payload)
        }));
    }

    function isCoverUploadUrl(value) {
        try {
            const rawUrl = value instanceof Request ? value.url : String(value || '');
            return new URL(rawUrl, window.location.href).pathname === COVER_UPLOAD_PATH;
        } catch (_error) {
            return false;
        }
    }

    function parseResponseBody(value) {
        if (value && typeof value === 'object') {
            return value;
        }
        if (typeof value !== 'string' || !value.trim()) {
            return null;
        }
        try {
            return JSON.parse(value);
        } catch (_error) {
            return null;
        }
    }

    function getReturnedCoverUrl(body) {
        const data = body?.data;
        if (typeof data === 'string') {
            return data.trim();
        }
        if (!data || typeof data !== 'object') {
            return '';
        }
        return String(data.url || data.image_url || data.cover || data.location || '').trim();
    }

    function report(token, transport, status, body, transportError = '') {
        if (!token) {
            return;
        }

        const numericStatus = Number(status) || 0;
        const numericCode = Number(body?.code);
        const code = Number.isFinite(numericCode) ? numericCode : null;
        const returnedUrl = getReturnedCoverUrl(body);
        const ok = numericStatus >= 200 && numericStatus < 300 && code === 0 && Boolean(returnedUrl);

        emit(RESULT_EVENT, {
            token,
            transport,
            bridgeVersion: '1.28',
            ok,
            status: numericStatus,
            code,
            hasUrl: Boolean(returnedUrl),
            url: returnedUrl,
            message: String(transportError || body?.message || body?.msg || '')
        });
    }

    window.addEventListener(WATCH_EVENT, (event) => {
        const detail = parseDetail(event.detail);
        activeToken = typeof detail?.token === 'string' ? detail.token : '';
        if (activeToken) {
            emit(ACK_EVENT, { token: activeToken });
        }
    });

    const originalXhrOpen = XMLHttpRequest.prototype.open;
    const originalXhrSend = XMLHttpRequest.prototype.send;

    XMLHttpRequest.prototype.open = function(method, url, ...rest) {
        this.__bilibiliFitnessCoverUploadUrl = isCoverUploadUrl(url);
        return originalXhrOpen.call(this, method, url, ...rest);
    };

    XMLHttpRequest.prototype.send = function(...args) {
        if (!this.__bilibiliFitnessCoverUploadUrl) {
            return originalXhrSend.apply(this, args);
        }

        const token = activeToken;
        this.addEventListener('loadend', () => {
            let rawBody = null;
            try {
                rawBody = this.responseType && this.responseType !== 'text'
                    ? this.response
                    : this.responseText;
            } catch (_error) {
                rawBody = this.response;
            }
            report(token, 'xhr', this.status, parseResponseBody(rawBody));
        }, { once: true });

        try {
            return originalXhrSend.apply(this, args);
        } catch (error) {
            report(token, 'xhr', 0, null, error?.message || '请求发送失败');
            throw error;
        }
    };

    const originalFetch = window.fetch;
    if (typeof originalFetch === 'function') {
        window.fetch = function(input, init) {
            const token = isCoverUploadUrl(input) ? activeToken : '';
            const request = originalFetch.call(this, input, init);
            if (!token) {
                return request;
            }

            request.then(async (response) => {
                let body = null;
                try {
                    body = parseResponseBody(await response.clone().text());
                } catch (_error) {
                    body = null;
                }
                report(token, 'fetch', response.status, body);
            }).catch((error) => {
                report(token, 'fetch', 0, null, error?.message || '请求失败');
            });

            return request;
        };
    }
})();
