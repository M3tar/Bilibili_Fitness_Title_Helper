(function() {
    const DETECT_MESSAGE_TYPE = 'GET_UPLOAD_TITLE_CANDIDATES';
    const FILL_MESSAGE_TYPE = 'FILL_UPLOAD_FORM';
    const FILL_PROGRESS_MESSAGE_TYPE = 'FILL_UPLOAD_PROGRESS';
    const COVER_UPLOAD_WATCH_EVENT = 'BILIBILI_FITNESS_COVER_UPLOAD_WATCH';
    const COVER_UPLOAD_ACK_EVENT = 'BILIBILI_FITNESS_COVER_UPLOAD_ACK';
    const COVER_UPLOAD_RESULT_EVENT = 'BILIBILI_FITNESS_COVER_UPLOAD_RESULT';
    const DATE_PATTERN = /\d{4}-\d{2}-\d{2}/;

    function isVisible(element) {
        if (!element || !(element instanceof Element)) {
            return false;
        }

        const style = window.getComputedStyle(element);
        if (style.display === 'none' || style.visibility === 'hidden' || Number(style.opacity) === 0) {
            return false;
        }

        const rect = element.getBoundingClientRect();
        return rect.width > 0 && rect.height > 0;
    }

    function normalizeText(text) {
        return String(text || '').replace(/\s+/g, ' ').trim();
    }

    function isDeclarationLabelText(text) {
        const value = normalizeText(text).replace(/^\*\s*/, '');
        return value.includes('创作') &&
            value.includes('声明') &&
            !value.includes('授权') &&
            value.length <= 40;
    }

    function addCandidate(candidates, text) {
        const normalized = normalizeText(text);
        if (!normalized || !DATE_PATTERN.test(normalized)) {
            return;
        }

        if (!candidates.includes(normalized)) {
            candidates.push(normalized);
        }
    }

    function collectCandidates() {
        const candidates = [];

        document.querySelectorAll('input, textarea').forEach((element) => {
            if (!isVisible(element)) {
                return;
            }

            addCandidate(candidates, element.value);
            addCandidate(candidates, element.getAttribute('title'));
            addCandidate(candidates, element.getAttribute('aria-label'));
            addCandidate(candidates, element.getAttribute('placeholder'));
        });

        document.querySelectorAll('[title], [aria-label]').forEach((element) => {
            if (!isVisible(element)) {
                return;
            }

            addCandidate(candidates, element.getAttribute('title'));
            addCandidate(candidates, element.getAttribute('aria-label'));
        });

        document.querySelectorAll('span, div, p, label').forEach((element) => {
            if (!isVisible(element)) {
                return;
            }

            const text = normalizeText(element.textContent);
            if (text.length <= 240) {
                addCandidate(candidates, text);
            }
        });

        return candidates.slice(0, 20);
    }

    function getFieldContextText(element) {
        let current = element;
        const parts = [];

        for (let i = 0; i < 5 && current; i++) {
            parts.push(normalizeText(current.textContent));
            current = current.parentElement;
        }

        return parts.join(' ').slice(0, 500);
    }

    function getTextInputType(element) {
        return String(element.getAttribute('type') || 'text').toLowerCase();
    }

    function scoreTitleControl(element) {
        const type = getTextInputType(element);
        if (element.tagName === 'INPUT' && !['text', 'search'].includes(type)) {
            return -1;
        }

        if (element.disabled || element.readOnly || !isVisible(element)) {
            return -1;
        }

        const value = normalizeText(element.value);
        const attrs = normalizeText([
            element.getAttribute('placeholder'),
            element.getAttribute('title'),
            element.getAttribute('aria-label')
        ].filter(Boolean).join(' '));
        const context = getFieldContextText(element);
        const maxLength = Number(element.getAttribute('maxlength') || element.maxLength || 0);
        const rect = element.getBoundingClientRect();

        let score = 0;

        if (attrs.includes('标题')) {
            score += 5;
        }
        if (context.includes('标题')) {
            score += 4;
        }
        if (DATE_PATTERN.test(value)) {
            score += 5;
        }
        if (maxLength >= 60 && maxLength <= 100) {
            score += 4;
        }
        if (rect.width >= 300) {
            score += 1;
        }
        if (element.tagName === 'INPUT') {
            score += 1;
        }

        return score;
    }

    function findTitleInput() {
        const controls = Array.from(document.querySelectorAll('input, textarea'))
            .map((element) => ({
                element,
                score: scoreTitleControl(element)
            }))
            .filter((item) => item.score > 0)
            .sort((a, b) => b.score - a.score);

        return controls[0]?.element || null;
    }

    function setNativeValue(element, value) {
        const prototype = element instanceof HTMLTextAreaElement
            ? HTMLTextAreaElement.prototype
            : HTMLInputElement.prototype;
        const descriptor = Object.getOwnPropertyDescriptor(prototype, 'value');

        if (descriptor && descriptor.set) {
            descriptor.set.call(element, value);
        } else {
            element.value = value;
        }
    }

    function dispatchInputEvents(element) {
        element.dispatchEvent(new Event('input', { bubbles: true }));
        element.dispatchEvent(new Event('change', { bubbles: true }));
        element.dispatchEvent(new Event('blur', { bubbles: true }));
    }

    function delay(ms) {
        return new Promise((resolve) => {
            setTimeout(resolve, ms);
        });
    }

    function getElementCenter(element) {
        const rect = getElementRect(element);
        if (!rect) {
            return {
                x: 0,
                y: 0
            };
        }

        return {
            x: rect.left + rect.width / 2,
            y: rect.top + rect.height / 2
        };
    }

    function clickElementAt(element, point) {
        const eventOptions = {
            bubbles: true,
            cancelable: true,
            view: window,
            clientX: point.x,
            clientY: point.y,
            screenX: window.screenX + point.x,
            screenY: window.screenY + point.y,
            button: 0,
            buttons: 1
        };

        element.focus?.();
        element.dispatchEvent(new PointerEvent('pointermove', eventOptions));
        element.dispatchEvent(new MouseEvent('mousemove', eventOptions));
        element.dispatchEvent(new PointerEvent('pointerdown', eventOptions));
        element.dispatchEvent(new MouseEvent('mousedown', eventOptions));
        element.dispatchEvent(new PointerEvent('pointerup', {
            ...eventOptions,
            buttons: 0
        }));
        element.dispatchEvent(new MouseEvent('mouseup', {
            ...eventOptions,
            buttons: 0
        }));
        element.dispatchEvent(new MouseEvent('click', {
            ...eventOptions,
            buttons: 0
        }));
    }

    function clickElement(element) {
        clickElementAt(element, getElementCenter(element));
    }

    function clickPoint(point) {
        const target = document.elementFromPoint(point.x, point.y) || document.body;
        clickElementAt(target, point);
    }

    function hoverElement(element) {
        const point = getElementCenter(element);
        const eventOptions = {
            bubbles: true,
            cancelable: true,
            view: window,
            clientX: point.x,
            clientY: point.y,
            screenX: window.screenX + point.x,
            screenY: window.screenY + point.y
        };

        element.dispatchEvent(new PointerEvent('pointermove', eventOptions));
        element.dispatchEvent(new MouseEvent('mousemove', eventOptions));
        element.dispatchEvent(new PointerEvent('pointerover', eventOptions));
        element.dispatchEvent(new MouseEvent('mouseover', eventOptions));
        element.dispatchEvent(new PointerEvent('pointerenter', eventOptions));
        element.dispatchEvent(new MouseEvent('mouseenter', eventOptions));
    }

    async function waitFor(getter, timeout = 1200, interval = 80) {
        const startedAt = Date.now();
        while (Date.now() - startedAt < timeout) {
            const value = getter();
            if (value) {
                return value;
            }
            await delay(interval);
        }
        return null;
    }

    function findTextElement(text, root = document) {
        const expected = normalizeText(text);
        const elements = Array.from(root.querySelectorAll('button, div, span, li, p'));

        return elements
            .filter((element) => {
                if (!isVisible(element)) {
                    return false;
                }

                const value = normalizeText(element.textContent);
                if (value !== expected || value.length > 60) {
                    return false;
                }

                return !Array.from(element.children).some((child) => normalizeText(child.textContent) === expected);
            })
            .sort((a, b) => a.getBoundingClientRect().width - b.getBoundingClientRect().width)[0] || null;
    }

    function getClickableOptionElement(element, optionText = '') {
        const expected = normalizeText(optionText);
        let current = element;
        for (let i = 0; i < 8 && current; i++) {
            const role = current.getAttribute('role');
            const tagName = current.tagName;
            const className = String(current.className || '').toLowerCase();
            const text = normalizeText(current.textContent);
            const rect = getElementRect(current);
            const textMatches = !expected || text.includes(expected);
            const sizeLooksLikeRow = rect && rect.width >= 120 && rect.height >= 28 && rect.height <= 96;
            if (
                textMatches &&
                (
                    className.includes('bcc-option') ||
                    tagName === 'LI' ||
                    tagName === 'BUTTON' ||
                    role === 'option' ||
                    role === 'menuitem' ||
                    current.hasAttribute('aria-selected') ||
                    /(^|[\s_-])option([\s_-]|$)/.test(className) ||
                    className.includes('select-option') ||
                    className.includes('select-item') ||
                    className.includes('dropdown-item') ||
                    className.includes('menu-item') ||
                    className.includes('bcc-select-item') ||
                    (sizeLooksLikeRow && className.includes('item'))
                )
            ) {
                return current;
            }
            current = current.parentElement;
        }

        return element;
    }

    function findChildTextElement(element, text) {
        const expected = normalizeText(text);
        return Array.from(element.querySelectorAll?.('button, div, span, li, p') || [])
            .filter((child) => {
                return isVisible(child) && normalizeText(child.textContent) === expected;
            })
            .sort((a, b) => {
                const aRect = a.getBoundingClientRect();
                const bRect = b.getBoundingClientRect();
                return (aRect.width * aRect.height) - (bRect.width * bRect.height);
            })[0] || null;
    }

    async function clickOptionElement(option, optionText = '') {
        const clickableOption = getClickableOptionElement(option, optionText);
        const rect = getElementRect(clickableOption) || getElementRect(option);

        if (!rect) {
            dispatchHiddenClick(clickableOption);
            return;
        }

        const point = {
            x: rect.left + Math.min(Math.max(rect.width / 2, 32), rect.width - 24),
            y: rect.top + rect.height / 2
        };

        hoverElement(clickableOption);
        await delay(40);
        clickElementAt(clickableOption, point);
    }

    function dispatchHiddenClick(element) {
        if (!element) {
            return;
        }

        element.focus?.();
        ['pointerdown', 'mousedown', 'pointerup', 'mouseup'].forEach((eventName) => {
            const EventConstructor = eventName.startsWith('pointer') ? PointerEvent : MouseEvent;
            element.dispatchEvent(new EventConstructor(eventName, {
                bubbles: true,
                cancelable: true,
                view: window,
                button: 0,
                buttons: eventName.endsWith('down') ? 1 : 0
            }));
        });
        if (typeof element.click === 'function') {
            element.click();
        } else {
            element.dispatchEvent(new MouseEvent('click', {
                bubbles: true,
                cancelable: true,
                view: window,
                button: 0,
                buttons: 0
            }));
        }
    }

    function dispatchSelectionCommitEvents(control) {
        if (!control) {
            return;
        }

        const targets = [
            control,
            control.querySelector?.('input, textarea, [role="combobox"]')
        ].filter(Boolean);

        targets.forEach((target) => {
            target.focus?.();
            target.dispatchEvent(new Event('input', { bubbles: true }));
            target.dispatchEvent(new Event('change', { bubbles: true }));
            target.dispatchEvent(new Event('blur', { bubbles: true }));
        });
    }

    function getElementRect(element) {
        if (!element || !isVisible(element)) {
            return null;
        }

        return element.getBoundingClientRect();
    }

    function getRectCenterY(rect) {
        return rect.top + rect.height / 2;
    }

    function isDropdownControl(element) {
        const tagName = element.tagName;
        const role = element.getAttribute('role');
        const className = String(element.className || '').toLowerCase();
        const attrs = normalizeText([
            element.getAttribute('placeholder'),
            element.getAttribute('aria-label'),
            element.getAttribute('title')
        ].filter(Boolean).join(' '));

        return tagName === 'INPUT' ||
            tagName === 'BUTTON' ||
            role === 'combobox' ||
            element.hasAttribute('aria-haspopup') ||
            className.includes('select') ||
            className.includes('dropdown') ||
            attrs.includes('选择') ||
            attrs.includes('分区') ||
            attrs.includes('声明');
    }

    function getControlText(control) {
        return normalizeText([
            control?.value,
            control?.textContent,
            control?.getAttribute('title'),
            control?.getAttribute('aria-label')
        ].filter(Boolean).join(' '));
    }

    function getSelectDisplayText(control) {
        if (!control) {
            return '';
        }

        const selectRoot = control.closest?.('.bcc-select, .selector-container, .video-season-select, [role="combobox"], [aria-haspopup]') || control;
        const controlClassName = String(control.className || '').toLowerCase();
        const controlLooksLikeDisplay = /selection|selected|select-value|placeholder/.test(controlClassName) &&
            !/option|dropdown|menu|popover|popper/.test(controlClassName);
        const targets = [
            selectRoot.querySelector?.('.season-enter-text-name'),
            selectRoot.querySelector?.('.select-item-cont.select-item-cont-inserted'),
            selectRoot.querySelector?.('.select-item-cont'),
            selectRoot.querySelector?.('.bcc-select-selection-item'),
            selectRoot.querySelector?.('[class*="selection-item"]'),
            selectRoot.querySelector?.('[class*="selected-value"]'),
            selectRoot.querySelector?.('[class*="select-value"]'),
            selectRoot.querySelector?.('[class*="selection"]'),
            selectRoot.querySelector?.('.bcc-select-selector'),
            selectRoot.querySelector?.('.bcc-select-input-wrap input'),
            selectRoot.querySelector?.('input'),
            control.matches?.('input, textarea, button, [role="combobox"]') || controlLooksLikeDisplay ? control : null
        ].filter(Boolean);

        for (const target of targets) {
            const classChain = getClassChain(target, 3);
            if (/option-list|options|dropdown|menu|popover|popper/.test(classChain)) {
                continue;
            }

            const value = normalizeText(target.value || target.textContent ||
                target.getAttribute?.('title') || target.getAttribute?.('aria-label'));

            if (value) {
                return value;
            }
        }

        return '';
    }

    function getDisclosureControl(text) {
        const expected = normalizeText(text);
        const elements = Array.from(document.querySelectorAll('button, [role="button"], div, span'));

        return elements
            .map((element) => {
                if (!isVisible(element)) {
                    return null;
                }

                const value = normalizeText(element.textContent);
                if (!value.startsWith(expected) || value.length > 80) {
                    return null;
                }

                const hasMatchingChild = Array.from(element.children).some((child) => {
                    return normalizeText(child.textContent).startsWith(expected);
                });
                if (hasMatchingChild) {
                    return null;
                }

                const clickable = element.closest?.('button, [role="button"]') || element;
                const tagBonus = clickable.matches?.('button, [role="button"]') ? -100 : 0;
                return {
                    element: clickable,
                    score: value.length + tagBonus
                };
            })
            .filter(Boolean)
            .sort((a, b) => a.score - b.score)[0]?.element || null;
    }

    async function revealField(labelText) {
        let container = getFieldContainer(labelText);
        let control = findClickableControl(container, labelText);
        if (control) {
            return { container, control };
        }

        const moreSettings = getDisclosureControl('更多设置');
        if (moreSettings) {
            clickElement(moreSettings);
            await delay(350);
        }

        const revealed = await waitFor(() => {
            container = getFieldContainer(labelText);
            control = findClickableControl(container, labelText);
            return control ? { container, control } : null;
        }, 1400);

        if (revealed?.control) {
            revealed.control.scrollIntoView?.({ block: 'center', inline: 'nearest' });
            await delay(80);
        }

        return revealed || { container, control };
    }

    function isBccOptionSelected(control, optionText) {
        const expected = normalizeText(optionText);
        const selectRoot = getSelectRoot(control);
        const options = Array.from(selectRoot?.querySelectorAll?.('.bcc-option.selected') || []);

        return options.some((option) => normalizeText(option.textContent).includes(expected));
    }

    function getElementDescription(element) {
        if (!element) {
            return '未找到元素';
        }

        const rect = getElementRect(element);
        const className = String(element.className || '').replace(/\s+/g, '.').slice(0, 80);
        const text = getControlText(element).slice(0, 80);
        const rectText = rect
            ? `${Math.round(rect.left)},${Math.round(rect.top)},${Math.round(rect.width)}x${Math.round(rect.height)}`
            : '无坐标';

        return `${element.tagName.toLowerCase()}${className ? '.' + className : ''} [${rectText}] "${text}"`;
    }

    function getVisibleExactTextDescriptions(text, limit = 8) {
        const expected = normalizeText(text);
        return Array.from(document.querySelectorAll('button, div, span, li, p'))
            .filter((element) => {
                return isVisible(element) &&
                    normalizeText(element.textContent) === expected &&
                    !Array.from(element.children).some((child) => normalizeText(child.textContent) === expected);
            })
            .slice(0, limit)
            .map(getElementDescription);
    }

    function getFieldDebug(labelText, optionText, control, option) {
        const openTargets = control ? getDropdownOpenTargets(control).slice(0, 5).map(getElementDescription) : [];
        const exactOptions = getVisibleExactTextDescriptions(optionText);
        const selectDebug = labelText === '创作声明'
            ? getSelectStructureDebug(control, optionText)
            : [];

        return [
            `控件：${getElementDescription(control)}`,
            `选项：${getElementDescription(option)}`,
            `可点目标：${openTargets.join(' | ') || '无'}`,
            `页面同名选项：${exactOptions.join(' | ') || '无'}`,
            ...selectDebug
        ];
    }

    function getElementStructureDescription(element) {
        const rect = getElementRect(element);
        const className = String(element.className || '').replace(/\s+/g, '.').slice(0, 80);
        const role = element.getAttribute?.('role') || '';
        const ariaSelected = element.getAttribute?.('aria-selected') || '';
        const style = window.getComputedStyle(element);
        const text = getControlText(element).slice(0, 80);
        const rectText = rect
            ? `${Math.round(rect.left)},${Math.round(rect.top)},${Math.round(rect.width)}x${Math.round(rect.height)}`
            : '无坐标';

        return `${element.tagName.toLowerCase()}${className ? '.' + className : ''} role="${role}" selected="${ariaSelected}" display="${style.display}" visibility="${style.visibility}" opacity="${style.opacity}" [${rectText}] "${text}"`;
    }

    function getSelectStructureDebug(control, optionText) {
        if (!control) {
            return [];
        }

        const expected = normalizeText(optionText);
        const selectRoot = getSelectRoot(control);
        const dropdownRoots = Array.from(document.querySelectorAll('.bcc-select-dropdown, .bcc-select-options, .bcc-select-menu, .bcc-dropdown, .bcc-popover, [role="listbox"], [role="menu"]'));
        const roots = [selectRoot, ...dropdownRoots].filter(Boolean);
        const candidates = roots
            .flatMap((root) => Array.from(root.querySelectorAll?.('li, button, div, span, input, [role], [aria-selected]') || []))
            .filter((element, index, list) => {
                if (list.indexOf(element) !== index) {
                    return false;
                }

                const text = getControlText(element);
                const className = String(element.className || '').toLowerCase();
                return text.includes(expected) ||
                    /option|item|menu|dropdown|select|input/.test(className) ||
                    element.hasAttribute?.('aria-selected') ||
                    element.getAttribute?.('role');
            })
            .slice(0, 12)
            .map(getElementStructureDescription);

        return [
            `声明select结构：${candidates.join(' | ') || '无'}`
        ];
    }

    function getAncestorText(element, depth = 6) {
        let current = element;
        const parts = [];

        for (let i = 0; i < depth && current; i++) {
            parts.push(normalizeText(current.textContent));
            current = current.parentElement;
        }

        return parts.join(' ');
    }

    function getClassChain(element, depth = 6) {
        let current = element;
        const parts = [];

        for (let i = 0; i < depth && current; i++) {
            parts.push(String(current.className || '').toLowerCase());
            current = current.parentElement;
        }

        return parts.join(' ');
    }

    function isInUploadTagArea(element) {
        let current = element;

        for (let i = 0; i < 5 && current && current !== document.body && current !== document.documentElement; i++) {
            const text = normalizeText(current.textContent);
            if (text.includes('推荐标签') || text.includes('参与话题') || text.includes('还可以添加') || text.includes('按回车')) {
                return true;
            }
            current = current.parentElement;
        }

        return false;
    }

    function findControlNearLabel(labelText) {
        const labels = findLabelElements(labelText);
        if (labels.length === 0) {
            return null;
        }

        const elements = Array.from(document.querySelectorAll('input, textarea, button, [role="combobox"], [aria-haspopup], div, span'));

        return labels
            .flatMap((label) => {
                const labelRect = getElementRect(label);
                if (!labelRect) {
                    return [];
                }

                const labelCenterY = getRectCenterY(labelRect);
                return elements.map((element) => {
                if (!isVisible(element) || element.disabled) {
                    return null;
                }

                if (element === label || element.contains(label) || label.contains(element)) {
                    return null;
                }

                const rect = getElementRect(element);
                const text = normalizeText(element.textContent);
                if (!rect || rect.width < 120 || rect.height < 28) {
                    return null;
                }
                if (text === labelText || text === '* ' + labelText) {
                    return null;
                }
                if (rect.left < labelRect.right - 20) {
                    return null;
                }

                const verticalDistance = Math.abs(getRectCenterY(rect) - labelCenterY);
                if (verticalDistance > 90) {
                    return null;
                }

                const horizontalDistance = Math.max(0, rect.left - labelRect.right);
                const dropdownBonus = isDropdownControl(element) ? -80 : 0;
                const selectorBonus = String(element.className || '').toLowerCase().includes('selector-container') ? -120 : 0;
                const textPenalty = text.length > 40 ? 80 : 0;
                const rowPenalty = verticalDistance * 4;
                const score = rowPenalty + horizontalDistance + textPenalty + dropdownBonus + selectorBonus;

                return {
                    element,
                    score
                };
                });
            })
            .filter(Boolean)
            .sort((a, b) => a.score - b.score)[0]?.element || null;
    }

    function findLabelElements(labelText) {
        const expected = normalizeText(labelText);
        const elements = Array.from(document.querySelectorAll('label, span, div, p'));

        return elements
            .map((element) => {
                if (!isVisible(element)) {
                    return null;
                }

                const value = normalizeText(element.textContent).replace(/^\*\s*/, '');
                const isExact = value === expected;
                const isPrefix = value.startsWith(`${expected} `);
                const isDeclarationAlias = expected === '创作声明' && isDeclarationLabelText(value);
                if (!isExact && !isPrefix && !isDeclarationAlias) {
                    return null;
                }

                const declarationAliasScore = isDeclarationAlias
                    ? (value.includes('性质') ? -4 : -2)
                    : 0;
                const exactScore = isExact ? -6 : 0;
                const requiredScore = normalizeText(element.textContent).startsWith('*') ? -1 : 0;

                return {
                    element,
                    score: exactScore + declarationAliasScore + requiredScore + value.length * 0.01
                };
            })
            .filter(Boolean)
            .sort((a, b) => a.score - b.score)
            .map((item) => item.element);
    }

    function findLabelElement(labelText) {
        return findLabelElements(labelText)[0] || null;
    }

    function findDeclarationFieldContainer() {
        const containers = Array.from(document.querySelectorAll('.statement-content, .bcc-select'))
            .map((element) => {
                const select = element.matches?.('.bcc-select')
                    ? element
                    : element.querySelector?.('.bcc-select');
                if (!select || !isVisible(select)) {
                    return null;
                }

                const input = select.querySelector('input');
                const placeholder = normalizeText(input?.getAttribute('placeholder'));
                const text = normalizeText(select.textContent);
                const isDeclarationSelect = placeholder.includes('创作声明') ||
                    placeholder.includes('视频内容') ||
                    text.includes('内容无需标注') ||
                    text.includes('含AI生成内容') ||
                    text.includes('内容授权声明');
                if (!isDeclarationSelect) {
                    return null;
                }

                return element.matches?.('.statement-content')
                    ? element
                    : (element.closest?.('.statement-content') || element);
            })
            .filter(Boolean);

        return containers[0] || null;
    }

    function getFieldContainer(labelText) {
        const label = findLabelElement(labelText);
        if (!label && labelText === '创作声明') {
            return findDeclarationFieldContainer();
        }

        let current = label;

        for (let i = 0; i < 5 && current; i++) {
            const text = normalizeText(current.textContent);
            const hasInputs = current.querySelector('input, textarea, [role="combobox"], [aria-haspopup], button');
            if (hasInputs && text.includes(labelText)) {
                return current;
            }
            current = current.parentElement;
        }

        return label ? label.parentElement : (labelText === '创作声明' ? findDeclarationFieldContainer() : null);
    }

    function findClickableControl(container, labelText) {
        if (!container) {
            return null;
        }

        const nearbyControl = findControlNearLabel(labelText);
        if (nearbyControl) {
            return nearbyControl;
        }

        const candidates = Array.from(container.querySelectorAll('input, textarea, button, [role="combobox"], [aria-haspopup], div, span'))
            .filter((element) => {
                if (!isVisible(element) || element.disabled) {
                    return false;
                }

                const text = normalizeText(element.textContent);
                const attrs = normalizeText([
                    element.getAttribute('placeholder'),
                    element.getAttribute('aria-label'),
                    element.getAttribute('title')
                ].filter(Boolean).join(' '));
                const rect = element.getBoundingClientRect();

                if (text === labelText || text === '* ' + labelText) {
                    return false;
                }

                return element.tagName === 'INPUT' ||
                    element.tagName === 'TEXTAREA' ||
                    element.tagName === 'BUTTON' ||
                    element.getAttribute('role') === 'combobox' ||
                    element.hasAttribute('aria-haspopup') ||
                    attrs.includes(labelText) ||
                    (rect.width >= 120 && rect.height >= 28 && text.length <= 30);
            });

        return candidates
            .sort((a, b) => {
                const aInput = a.tagName === 'INPUT' || a.tagName === 'TEXTAREA' ? 1 : 0;
                const bInput = b.tagName === 'INPUT' || b.tagName === 'TEXTAREA' ? 1 : 0;
                if (aInput !== bInput) {
                    return aInput - bInput;
                }

                const aRole = a.getAttribute('role') === 'combobox' || a.hasAttribute('aria-haspopup') ? 0 : 1;
                const bRole = b.getAttribute('role') === 'combobox' || b.hasAttribute('aria-haspopup') ? 0 : 1;
                if (aRole !== bRole) {
                    return aRole - bRole;
                }

                const aRect = a.getBoundingClientRect();
                const bRect = b.getBoundingClientRect();
                return (bRect.width * bRect.height) - (aRect.width * aRect.height);
            })[0] || null;
    }

    function getDropdownOpenTargets(control) {
        const rect = getElementRect(control);
        const targets = [control];

        if (control) {
            let current = control.parentElement;
            for (let i = 0; i < 5 && current; i++) {
                const className = String(current.className || '').toLowerCase();
                const role = current.getAttribute('role');
                if (
                    className.includes('bcc-select') ||
                    className.includes('select') ||
                    className.includes('selector') ||
                    role === 'combobox' ||
                    current.hasAttribute('aria-haspopup')
                ) {
                    targets.push(current);
                }
                current = current.parentElement;
            }

            Array.from(control.querySelectorAll?.('input, button, [role="combobox"], [aria-haspopup], .bcc-select, .selector-container, .bcc-select-input, .bcc-select-selector') || [])
                .filter(isVisible)
                .forEach((element) => {
                    targets.push(element);
                });
        }

        if (rect) {
            const arrowTarget = document.elementFromPoint(rect.right - 24, rect.top + rect.height / 2);
            const leftTarget = document.elementFromPoint(rect.left + 24, rect.top + rect.height / 2);
            if (arrowTarget) {
                targets.push(arrowTarget);
            }
            if (leftTarget) {
                targets.push(leftTarget);
            }
        }

        return targets.filter((target, index, list) => {
            return target && list.indexOf(target) === index;
        });
    }

    function dispatchKeyboardOpen(element) {
        element.focus?.();
        ['keydown', 'keyup'].forEach((eventName) => {
            element.dispatchEvent(new KeyboardEvent(eventName, {
                bubbles: true,
                cancelable: true,
                key: 'ArrowDown',
                code: 'ArrowDown',
                keyCode: 40,
                which: 40
            }));
        });
    }

    function dispatchKeyboardSelect(element, key, code, keyCode) {
        element.focus?.();
        ['keydown', 'keypress', 'keyup'].forEach((eventName) => {
            element.dispatchEvent(new KeyboardEvent(eventName, {
                bubbles: true,
                cancelable: true,
                key,
                code,
                keyCode,
                which: keyCode
            }));
        });
    }

    async function selectDropdownFirstOptionByKeyboard(control, optionText) {
        const target = getPrimaryDropdownTarget(control);
        const input = target.querySelector?.('input') ||
            control.querySelector?.('input') ||
            getSelectRoot(control)?.querySelector?.('input') ||
            target;
        const rect = getElementRect(target);

        const tryKeyboard = async () => {
            input.focus?.();
            await delay(80);
            dispatchKeyboardSelect(input, 'ArrowDown', 'ArrowDown', 40);
            await delay(180);
            dispatchKeyboardSelect(input, 'Enter', 'Enter', 13);
            await delay(260);
            dispatchSelectionCommitEvents(control);
            return getSelectDisplayText(control).includes(optionText) || isBccOptionSelected(control, optionText);
        };

        if (await tryKeyboard()) {
            return true;
        }

        if (rect) {
            clickPoint({
                x: rect.left + Math.min(Math.max(rect.width / 2, 48), rect.width - 32),
                y: rect.top + rect.height / 2
            });
            await delay(180);
        } else {
            clickElement(target);
            await delay(180);
        }

        return tryKeyboard();
    }

    function getPrimaryDropdownTarget(control) {
        return getDropdownOpenTargets(control).find((target) => {
            const className = String(target.className || '').toLowerCase();
            return (className.includes('bcc-select') || className.includes('selector-container')) &&
                !className.includes('input-wrap');
        }) || control;
    }

    function getSelectRoot(control) {
        return control?.closest?.('.bcc-select, .selector-container, .video-season-select, [role="combobox"], [aria-haspopup]') || control;
    }

    function findBccSelectOption(control, optionText) {
        const expected = normalizeText(optionText);
        const controlRect = getElementRect(control);
        const selectRoot = getSelectRoot(control);
        const roots = [
            selectRoot,
            ...Array.from(selectRoot?.querySelectorAll?.('.bcc-select-list-wrap, .bcc-select-option-list') || []),
            ...Array.from(document.querySelectorAll('.bcc-select-dropdown, .bcc-select-options, .bcc-select-menu, .bcc-dropdown, .bcc-popover, [role="listbox"], [role="menu"]'))
        ].filter(Boolean);

        return roots
            .flatMap((root) => Array.from(root.querySelectorAll?.('.bcc-option, .option-hover-tips, li, button, div, span, [role="option"], [aria-selected]') || []))
            .map((element) => {
                const value = normalizeText(element.textContent);
                const className = String(element.className || '').toLowerCase();
                const isBccOption = className.includes('bcc-option');
                if (!isVisible(element) && !isBccOption) {
                    return null;
                }
                if (!value.includes(expected) || (!isBccOption && value.length > 180)) {
                    return null;
                }

                const textElement = value === expected || isBccOption
                    ? element
                    : findChildTextElement(element, expected);
                if (!textElement) {
                    return null;
                }

                const clickable = getClickableOptionElement(textElement, optionText);
                const rect = getElementRect(clickable) || getElementRect(textElement);
                if (!rect && !isBccOption) {
                    return null;
                }

                if (controlRect && rect) {
                    const isInsideControl = rect.top >= controlRect.top - 2 &&
                        rect.bottom <= controlRect.bottom + 2 &&
                        rect.left >= controlRect.left - 2 &&
                        rect.right <= controlRect.right + 2;
                    if (isInsideControl || rect.top < controlRect.bottom - 4) {
                        return null;
                    }
                }

                const classChain = getClassChain(clickable, 4);
                const optionBonus = /bcc-option|option|item|menu|dropdown|select/.test(classChain) || clickable.hasAttribute('aria-selected') ? -300 : 0;
                const yDistance = rect
                    ? (controlRect ? Math.abs(rect.top - controlRect.bottom) : rect.top)
                    : 0;

                return {
                    element: clickable,
                    score: yDistance + optionBonus
                };
            })
            .filter(Boolean)
            .sort((a, b) => a.score - b.score)[0]?.element || null;
    }

    async function selectFirstDropdownOption(control) {
        const target = getPrimaryDropdownTarget(control);
        const rect = getElementRect(target);

        if (!rect) {
            return false;
        }

        clickElementAt(target, {
            x: rect.right - Math.min(24, rect.width / 2),
            y: rect.top + rect.height / 2
        });
        await delay(320);

        const option = findBccSelectOption(control, '内容无需标注');
        if (option) {
            await clickOptionElement(option, '内容无需标注');
            await delay(220);
            return true;
        }

        const x = rect.left + Math.min(Math.max(rect.width / 2, 48), rect.width - 32);
        const yOffsets = [44, 56, 68];

        for (const offset of yOffsets) {
            clickPoint({
                x,
                y: rect.bottom + offset
            });
            await delay(220);

            if (getSelectDisplayText(control).includes('内容无需标注') || isBccOptionSelected(control, '内容无需标注')) {
                return true;
            }

            clickElementAt(target, {
                x: rect.right - Math.min(24, rect.width / 2),
                y: rect.top + rect.height / 2
            });
            await delay(180);
        }

        return getSelectDisplayText(control).includes('内容无需标注') || isBccOptionSelected(control, '内容无需标注');
    }

    async function openDropdownAndFindOption(control, optionText, field) {
        const findOption = () => {
            return (field === 'declaration' ? findBccSelectOption(control, optionText) : null) ||
                findDropdownOption(optionText, control, field) ||
                (field === 'declaration' ? findOptionNearControl(optionText, control) : null);
        };
        if (field !== 'declaration') {
            const initialOption = findOption();
            if (initialOption) {
                return initialOption;
            }
        }

        for (const target of getDropdownOpenTargets(control)) {
            const rect = getElementRect(target);
            if (rect) {
                clickElementAt(target, {
                    x: rect.right - Math.min(24, rect.width / 2),
                    y: rect.top + rect.height / 2
                });
            } else {
                clickElement(target);
            }

            const option = await waitFor(findOption, field === 'declaration' ? 1200 : 650);
            if (option) {
                return option;
            }
        }

        const searchInput = field === 'declaration'
            ? null
            : (control.matches?.('input') ? control : control.querySelector?.('input'));
        if (searchInput && isVisible(searchInput)) {
            searchInput.focus();
            setNativeValue(searchInput, optionText);
            searchInput.dispatchEvent(new Event('input', { bubbles: true }));
            searchInput.dispatchEvent(new Event('change', { bubbles: true }));
            const option = await waitFor(findOption, 900);
            if (option) {
                return option;
            }
            setNativeValue(searchInput, '');
            searchInput.dispatchEvent(new Event('input', { bubbles: true }));
        }

        dispatchKeyboardOpen(control);
        return waitFor(findOption, 900);
    }

    function findOptionNearControl(optionText, control) {
        const expected = normalizeText(optionText);
        const controlRect = getElementRect(control);
        if (!controlRect) {
            return findTextElement(optionText);
        }

        const controlCenterX = controlRect.left + controlRect.width / 2;
        const elements = Array.from(document.querySelectorAll('button, div, span, li, p'));

        return elements
            .map((element) => {
                if (!isVisible(element)) {
                    return null;
                }

                const value = normalizeText(element.textContent);
                if (value !== expected || value.length > 60) {
                    return null;
                }
                if (Array.from(element.children).some((child) => normalizeText(child.textContent) === expected)) {
                    return null;
                }

                const rect = getElementRect(element);
                if (!rect) {
                    return null;
                }
                const isInsideControl = rect.top >= controlRect.top - 2 &&
                    rect.bottom <= controlRect.bottom + 2 &&
                    rect.left >= controlRect.left - 2 &&
                    rect.right <= controlRect.right + 2;
                if (isInsideControl) {
                    return null;
                }
                if (rect.top < controlRect.bottom - 4) {
                    return null;
                }
                if (rect.top < controlRect.top - 20 || rect.top - controlRect.bottom > 360) {
                    return null;
                }

                const optionCenterX = rect.left + rect.width / 2;
                const yDistance = Math.abs(rect.top - controlRect.bottom);
                const xDistance = Math.abs(optionCenterX - controlCenterX);
                const abovePenalty = rect.bottom < controlRect.top ? 500 : 0;
                const farBelowPenalty = rect.top - controlRect.bottom > 420 ? 300 : 0;
                const score = yDistance + xDistance * 0.3 + abovePenalty + farBelowPenalty;

                return {
                    element,
                    score
                };
            })
            .filter(Boolean)
            .sort((a, b) => a.score - b.score)[0]?.element || null;
    }

    function findDropdownOption(optionText, control, field) {
        const expected = normalizeText(optionText);
        const controlRect = getElementRect(control);
        const controlCenterX = controlRect ? controlRect.left + controlRect.width / 2 : 0;
        const elements = Array.from(document.querySelectorAll('button, div, span, li, p'));

        return elements
            .map((element) => {
                if (!isVisible(element)) {
                    return null;
                }

                const value = normalizeText(element.textContent);
                const classChain = getClassChain(element, 8);
                const canContainSelectOptions = /bcc-select|select|dropdown|menu|popover|popper/.test(classChain);
                let candidateElement = element;

                if (value !== expected) {
                    if (!canContainSelectOptions || !value.includes(expected) || value.length > 500) {
                        return null;
                    }

                    candidateElement = findChildTextElement(element, expected);
                    if (!candidateElement) {
                        return null;
                    }
                }

                if (normalizeText(candidateElement.textContent) !== expected && !canContainSelectOptions) {
                    return null;
                }
                if (value === expected && value.length > 60) {
                    return null;
                }
                if (candidateElement === element && Array.from(element.children).some((child) => normalizeText(child.textContent) === expected)) {
                    return null;
                }
                if (field !== 'tags' && isInUploadTagArea(element)) {
                    return null;
                }

                const rect = getElementRect(candidateElement);
                if (!rect) {
                    return null;
                }
                if ((field === 'category' || field === 'declaration' || field === 'collection') && controlRect) {
                    const isInsideControl = rect.top >= controlRect.top - 2 &&
                        rect.bottom <= controlRect.bottom + 2 &&
                        rect.left >= controlRect.left - 2 &&
                        rect.right <= controlRect.right + 2;
                    if (isInsideControl) {
                        return null;
                    }

                    const horizontalLimit = Math.max(controlRect.width, 260);
                    const optionCenterX = rect.left + rect.width / 2;
                    if (Math.abs(optionCenterX - controlCenterX) > horizontalLimit) {
                        return null;
                    }
                }

                const optionLike = /option|dropdown|select|menu|cascader|popover|popper|label-item/.test(classChain) ||
                    candidateElement.getAttribute?.('role') === 'option' ||
                    candidateElement.hasAttribute?.('aria-selected');
                if ((field === 'category' || field === 'declaration' || field === 'collection') && !optionLike) {
                    return null;
                }

                const excludedClass = /topic|tag|recommend/.test(classChain);
                if ((field === 'category' || field === 'declaration' || field === 'collection') && excludedClass) {
                    return null;
                }
                const optionLikeBonus = optionLike ? -300 : 0;
                const belowControlBonus = controlRect && rect.top >= controlRect.top - 40 ? -80 : 0;
                const yDistance = controlRect ? Math.abs(rect.top - controlRect.bottom) : rect.top;
                const xDistance = controlRect ? Math.abs((rect.left + rect.width / 2) - controlCenterX) : 0;
                const pageBodyPenalty = classChain.includes('upload') && !/option|dropdown|select|menu|cascader|popover|popper/.test(classChain) ? 200 : 0;
                const score = yDistance + xDistance * 0.15 + optionLikeBonus + belowControlBonus + pageBodyPenalty;

                return {
                    element: candidateElement,
                    score
                };
            })
            .filter(Boolean)
            .sort((a, b) => a.score - b.score)[0]?.element || null;
    }

    function fillTitle(title) {
        const value = normalizeText(title);
        if (!value) {
            return {
                field: 'title',
                success: false,
                message: '标题为空，请先确认标题预览'
            };
        }

        const titleInput = findTitleInput();
        if (!titleInput) {
            return {
                field: 'title',
                success: false,
                message: '未找到标题输入框，请手动填写'
            };
        }

        titleInput.focus();
        setNativeValue(titleInput, value);
        dispatchInputEvents(titleInput);

        return {
            field: 'title',
            success: true,
            message: '已填写标题'
        };
    }

    async function selectFieldOption(labelText, optionText, field, successMessage) {
        const revealedField = await revealField(labelText);
        const container = revealedField.container;
        if (!container) {
            return {
                field,
                success: false,
                message: `未找到${labelText}控件，请手动选择`
            };
        }

        let control = revealedField.control || findClickableControl(container, labelText);
        if (!control) {
            return {
                field,
                success: false,
                message: `未找到${labelText}下拉控件，请手动选择`
            };
        }

        control.scrollIntoView?.({ block: 'center', inline: 'nearest' });
        await delay(80);

        const usesSelectDisplayText = ['declaration', 'category', 'collection'].includes(field);
        const alreadyShowsOption = field === 'category' ? getSelectDisplayText(control) === optionText :
            getSelectDisplayText(control).includes(optionText);
        if (alreadyShowsOption && field !== 'declaration') {
            return {
                field,
                success: true,
                message: successMessage
            };
        }

        const option = await openDropdownAndFindOption(control, optionText, field);
        if (!option) {
            if (field === 'declaration' && optionText === '内容无需标注') {
                const selectedByKeyboard = await selectDropdownFirstOptionByKeyboard(control, optionText);
                const selectedFirstOption = selectedByKeyboard || await selectFirstDropdownOption(control);
                dispatchSelectionCommitEvents(control);

                const fallbackControl = findClickableControl(getFieldContainer(labelText) || container, labelText) || control;
                if (selectedByKeyboard || selectedFirstOption || getSelectDisplayText(fallbackControl).includes(optionText) || isBccOptionSelected(fallbackControl, optionText)) {
                    return {
                        field,
                        success: true,
                        message: successMessage
                    };
                }

                return {
                    field,
                    success: false,
                    message: `${labelText}已尝试选择第一项：${optionText}，请手动检查`,
                    debug: getFieldDebug(labelText, optionText, fallbackControl, null)
                };
            }

            return {
                field,
                success: false,
                message: `未找到${labelText}选项：${optionText}，请手动选择`,
                debug: getFieldDebug(labelText, optionText, control, null)
            };
        }

        await clickOptionElement(option, optionText);
        await delay(350);
        if (usesSelectDisplayText) {
            dispatchSelectionCommitEvents(control);
            await delay(180);
        }

        const nextContainer = getFieldContainer(labelText) || container;
        const nextControl = findClickableControl(nextContainer, labelText) || control;
        const confirmedText = getSelectDisplayText(nextControl);
        const isConfirmed = field === 'category' ? confirmedText === optionText :
            confirmedText.includes(optionText) || (usesSelectDisplayText && isBccOptionSelected(nextControl, optionText));
        if (!isConfirmed) {
            return {
                field,
                success: false,
                message: `${labelText}未确认选中：${optionText}，请手动检查`,
                debug: getFieldDebug(labelText, optionText, nextControl, option)
            };
        }

        return {
            field,
            success: true,
            message: successMessage
        };
    }

    function findTagInput() {
        const container = getFieldContainer('标签') || document;
        const inputs = Array.from(container.querySelectorAll('input, textarea'))
            .filter((element) => {
                if (!isVisible(element) || element.disabled || element.readOnly) {
                    return false;
                }

                const attrs = normalizeText([
                    element.getAttribute('placeholder'),
                    element.getAttribute('aria-label'),
                    element.getAttribute('title')
                ].filter(Boolean).join(' '));
                const context = getFieldContextText(element);
                return attrs.includes('标签') || attrs.includes('Enter') || context.includes('标签');
            });

        return inputs[0] || null;
    }

    function getTagInputContainer(tagInput) {
        let current = tagInput;
        for (let i = 0; i < 5 && current; i++) {
            const text = normalizeText(current.textContent);
            if (text.includes('还可以添加') || text.includes('按回车') || text.includes('标签')) {
                return current;
            }
            current = current.parentElement;
        }
        return tagInput.parentElement || document;
    }

    function clearTagInput(tagInput) {
        setNativeValue(tagInput, '');
        tagInput.dispatchEvent(new Event('input', { bubbles: true }));
        tagInput.dispatchEvent(new Event('change', { bubbles: true }));
    }

    function findRecommendedTag(tagName) {
        const expected = normalizeText(tagName);
        return Array.from(document.querySelectorAll('button, div, span, li, p'))
            .filter((element) => {
                if (!isVisible(element) || normalizeText(element.textContent) !== expected) {
                    return false;
                }

                let current = element.parentElement;
                for (let i = 0; i < 4 && current; i++) {
                    const text = normalizeText(current.textContent);
                    if (text.includes('推荐标签')) {
                        return true;
                    }
                    current = current.parentElement;
                }
                return false;
            })
            .sort((a, b) => {
                const aRect = a.getBoundingClientRect();
                const bRect = b.getBoundingClientRect();
                return (aRect.width * aRect.height) - (bRect.width * bRect.height);
            })[0] || null;
    }

    function getTagNameFromText(text) {
        return normalizeText(text).replace(/[×xX]\s*$/g, '').trim();
    }

    function isTagCloseControl(element) {
        const text = normalizeText(element.textContent);
        const className = String(element.className || '').toLowerCase();
        const tagName = element.tagName?.toLowerCase();
        const compactOwner = [element.parentElement, element.parentElement?.parentElement]
            .find((candidate) => {
                const candidateText = normalizeText(candidate?.textContent);
                return candidateText.length > 0 && candidateText.length <= 12;
            });
        const isCompactIcon = (tagName === 'svg' || tagName === 'img') &&
            Boolean(compactOwner);
        return text === '×' ||
            className.includes('close') ||
            className.includes('delete') ||
            className.includes('remove') ||
            isCompactIcon;
    }

    function getTagCloseControls(element) {
        return Array.from(element.querySelectorAll('button, i, svg, img, span'))
            .filter((candidate) => isVisible(candidate) && isTagCloseControl(candidate));
    }

    function getTagNameFromElement(element) {
        const clone = element.cloneNode(true);
        Array.from(clone.querySelectorAll('button, i, svg, img, span')).forEach((candidate) => {
            if (isTagCloseControl(candidate)) {
                candidate.remove();
            }
        });
        return getTagNameFromText(clone.textContent);
    }

    function getExistingTagChips(tagContainer) {
        const seen = new Set();
        return Array.from(tagContainer.querySelectorAll('button, div, span, li'))
            .map((element) => {
                if (!isVisible(element)) {
                    return null;
                }

                const closeControls = getTagCloseControls(element);
                if (closeControls.length !== 1) {
                    return null;
                }

                const tagName = getTagNameFromElement(element);
                if (!tagName || tagName.length > 12) {
                    return null;
                }
                if (tagName.includes('标签') || tagName.includes('回车') || tagName.includes('添加')) {
                    return null;
                }

                const key = `${tagName}-${Math.round(element.getBoundingClientRect().left)}-${Math.round(element.getBoundingClientRect().top)}`;
                if (seen.has(key)) {
                    return null;
                }
                seen.add(key);

                return {
                    element,
                    tagName
                };
            })
            .filter(Boolean)
            .filter((item, index, items) => {
                return !items.some((other, otherIndex) => {
                    return otherIndex !== index &&
                        other.tagName === item.tagName &&
                        other.element.contains(item.element);
                });
            });
    }

    function findTagRemoveControl(chip) {
        const closeControl = getTagCloseControls(chip)[0];

        return closeControl || chip;
    }

    function dispatchTagBackspace(tagInput) {
        tagInput.focus();
        clearTagInput(tagInput);
        tagInput.dispatchEvent(new KeyboardEvent('keydown', {
            bubbles: true,
            cancelable: true,
            key: 'Backspace',
            code: 'Backspace',
            keyCode: 8,
            which: 8
        }));
        tagInput.dispatchEvent(new KeyboardEvent('keyup', {
            bubbles: true,
            cancelable: true,
            key: 'Backspace',
            code: 'Backspace',
            keyCode: 8,
            which: 8
        }));
    }

    function getCurrentTagNames(tagContainer) {
        return getExistingTagChips(tagContainer).map((chip) => chip.tagName);
    }

    function getTagSignature(tagNames) {
        return [...tagNames].sort().join('\u0000');
    }

    function hasExactTags(tagNames, desiredTags) {
        return tagNames.length === desiredTags.length &&
            getTagSignature(tagNames) === getTagSignature(desiredTags);
    }

    function hasDuplicateTagNames(tagNames) {
        return new Set(tagNames).size !== tagNames.length;
    }

    async function waitForTagStateChange(tagContainer, previousTags, timeout = 1400) {
        const previousSignature = getTagSignature(previousTags);
        return waitFor(() => {
            const currentTags = getCurrentTagNames(tagContainer);
            return currentTags.length !== previousTags.length ||
                getTagSignature(currentTags) !== previousSignature;
        }, timeout, 70);
    }

    async function removeUnexpectedTagsByKeyboard(tagContainer, tagInput, desiredSet) {
        const initialTagCount = getExistingTagChips(tagContainer).length;
        let remainingSteps = Math.max(initialTagCount * 4, 4);

        while (remainingSteps > 0) {
            remainingSteps -= 1;
            const currentTags = getCurrentTagNames(tagContainer);
            if (!currentTags.some((tag) => !desiredSet.has(tag))) {
                return true;
            }

            dispatchTagBackspace(tagInput);
            let changed = await waitForTagStateChange(tagContainer, currentTags, 280);
            if (!changed) {
                dispatchTagBackspace(tagInput);
                changed = await waitForTagStateChange(tagContainer, currentTags, 1500);
            }

            if (!changed) {
                return false;
            }
        }

        return !getCurrentTagNames(tagContainer)
            .some((tag) => !desiredSet.has(tag));
    }

    async function removeUnexpectedTags(tagContainer, tagInput, desiredTags) {
        const desiredSet = new Set(desiredTags);
        const chips = getExistingTagChips(tagContainer);
        const unexpectedChips = chips.filter((chip) => !desiredSet.has(chip.tagName));

        for (const chip of unexpectedChips) {
            const tagWasRemoved = () => {
                return !getExistingTagChips(tagContainer)
                    .some((currentChip) => currentChip.tagName === chip.tagName);
            };

            clickElement(findTagRemoveControl(chip.element));
            await waitFor(tagWasRemoved, 900, 80);
        }

        const stillHasUnexpectedTags = getExistingTagChips(tagContainer)
            .some((chip) => !desiredSet.has(chip.tagName));
        if (stillHasUnexpectedTags) {
            await removeUnexpectedTagsByKeyboard(tagContainer, tagInput, desiredSet);
        }
    }

    function dispatchTagEnter(tagInput, tag) {
        tagInput.focus();
        setNativeValue(tagInput, tag);
        tagInput.dispatchEvent(new Event('input', { bubbles: true }));
        ['keydown', 'keypress', 'keyup'].forEach((eventName) => {
            tagInput.dispatchEvent(new KeyboardEvent(eventName, {
                bubbles: true,
                cancelable: true,
                key: 'Enter',
                code: 'Enter',
                keyCode: 13,
                which: 13
            }));
        });
    }

    async function addTagAndWait(tagContainer, tagInput, tag) {
        const initialCount = getCurrentTagNames(tagContainer)
            .filter((currentTag) => currentTag === tag).length;
        const tagWasAdded = () => {
            return getCurrentTagNames(tagContainer)
                .filter((currentTag) => currentTag === tag).length > initialCount;
        };
        const recommendedTag = findRecommendedTag(tag);

        if (recommendedTag) {
            clickElement(recommendedTag);
            if (await waitFor(tagWasAdded, 1800, 80)) {
                return true;
            }
        }

        dispatchTagEnter(tagInput, tag);
        const added = await waitFor(tagWasAdded, 1600, 80);
        clearTagInput(tagInput);
        return Boolean(added);
    }

    async function setTags(tags) {
        const desiredTags = (tags || []).map(normalizeText).filter(Boolean);
        if (desiredTags.length === 0) {
            return {
                field: 'tags',
                success: true,
                message: '无需设置标签'
            };
        }

        const tagInput = findTagInput();
        if (!tagInput) {
            return {
                field: 'tags',
                success: false,
                message: '未找到标签输入框，请手动填写'
            };
        }

        const tagContainer = getTagInputContainer(tagInput);

        for (let round = 0; round < 3; round++) {
            let currentTags = getCurrentTagNames(tagContainer);
            if (hasExactTags(currentTags, desiredTags)) {
                break;
            }

            if (hasDuplicateTagNames(currentTags)) {
                await removeUnexpectedTagsByKeyboard(tagContainer, tagInput, new Set());
            } else {
                await removeUnexpectedTags(tagContainer, tagInput, desiredTags);
            }

            currentTags = getCurrentTagNames(tagContainer);
            const existingTagSet = new Set(currentTags);
            const missingTags = desiredTags.filter((tag) => !existingTagSet.has(tag));
            for (const tag of missingTags) {
                await addTagAndWait(tagContainer, tagInput, tag);
            }

            const converged = await waitFor(() => {
                return hasExactTags(getCurrentTagNames(tagContainer), desiredTags);
            }, 1800, 90);
            if (converged) {
                break;
            }
        }

        clearTagInput(tagInput);

        tagInput.blur();

        const finalTags = getCurrentTagNames(tagContainer);
        const finalTagSet = new Set(finalTags);
        const missingFinalTags = desiredTags.filter((tag) => !finalTagSet.has(tag));
        const unexpectedFinalTags = finalTags.filter((tag) => !desiredTags.includes(tag));
        const hasDuplicateTags = finalTagSet.size !== finalTags.length;

        if (missingFinalTags.length > 0 || unexpectedFinalTags.length > 0 || hasDuplicateTags) {
            return {
                field: 'tags',
                success: false,
                message: `标签未确认设置完成，请手动检查（当前：${finalTags.join('、') || '无'}）`,
                debug: [
                    `缺少：${missingFinalTags.join('、') || '无'}`,
                    `多余：${unexpectedFinalTags.join('、') || '无'}`
                ]
            };
        }

        return {
            field: 'tags',
            success: true,
            message: `已设置标签：${desiredTags.join('、')}`
        };
    }

    function getFileInputContext(element) {
        let current = element;
        const parts = [];

        for (let i = 0; i < 8 && current; i++) {
            parts.push(normalizeText([
                current.textContent,
                current.className,
                current.id,
                current.getAttribute?.('aria-label'),
                current.getAttribute?.('title')
            ].filter(Boolean).join(' ')));
            current = current.parentElement;
        }

        return parts.join(' ').slice(0, 800);
    }

    function scoreCoverFileInput(input) {
        const accept = String(input.getAttribute('accept') || '').toLowerCase();
        const attrs = normalizeText([
            input.getAttribute('name'),
            input.getAttribute('id'),
            input.getAttribute('class'),
            input.getAttribute('aria-label'),
            input.getAttribute('title')
        ].filter(Boolean).join(' ')).toLowerCase();
        const context = getFileInputContext(input);
        const contextLower = context.toLowerCase();

        let score = 0;
        if (accept.includes('image')) {
            score += 8;
        }
        if (/\.(jpg|jpeg|png|webp)/.test(accept)) {
            score += 4;
        }
        if (accept.includes('video') || accept.includes('audio')) {
            score -= 10;
        }
        if (attrs.includes('cover') || attrs.includes('poster') || attrs.includes('thumbnail')) {
            score += 8;
        }
        if (context.includes('封面') || context.includes('上传封面') || context.includes('更换封面')) {
            score += 10;
        }
        if (contextLower.includes('cover') || contextLower.includes('poster') || contextLower.includes('thumbnail')) {
            score += 6;
        }
        if (/本地上传|上传图片|上传封面|选择图片|自定义封面/.test(context)) {
            score += 12;
        }
        if (/默认截图|视频截图|截取封面|系统推荐/.test(context) && !/本地上传|上传图片|上传封面|自定义封面/.test(context)) {
            score -= 18;
        }

        return score;
    }

    function findCoverFileInput({ baselineInputs = null, allowNewInput = false } = {}) {
        const inputs = Array.from(document.querySelectorAll('input[type="file"]'))
            .map((input) => ({
                input,
                score: scoreCoverFileInput(input),
                isNew: Boolean(baselineInputs && !baselineInputs.has(input))
            }))
            .filter((item) => {
                if (item.input.disabled) {
                    return false;
                }

                const accept = String(item.input.getAttribute('accept') || '').toLowerCase();
                const acceptsImage = accept.includes('image') || /\.(jpg|jpeg|png|webp)/.test(accept);
                return acceptsImage && (item.score >= 18 || (allowNewInput && item.isNew));
            })
            .sort((a, b) => b.score - a.score);

        return inputs[0]?.input || null;
    }

    function findCoverEntryButton() {
        const keywords = ['上传封面', '更换封面', '修改封面', '选择封面', '封面设置', '封面'];
        const attrPattern = /cover|poster|thumbnail|thumb|pic|image|crop|封面/i;
        const elements = Array.from(document.querySelectorAll('button, div, span, a, img, canvas, label, [role="button"], [class*="cover"], [class*="Cover"], [id*="cover"], [id*="Cover"]'))
            .map((element) => {
                if (!isVisible(element)) {
                    return null;
                }

                const text = normalizeText(element.textContent);
                const attrs = normalizeText([
                    element.getAttribute('aria-label'),
                    element.getAttribute('title'),
                    element.getAttribute('alt'),
                    element.getAttribute('src'),
                    element.getAttribute('style'),
                    element.className,
                    element.id
                ].filter(Boolean).join(' '));
                const haystack = `${text} ${attrs}`;
                if (!keywords.some((keyword) => haystack.includes(keyword)) && !attrPattern.test(haystack)) {
                    return null;
                }

                const rect = getElementRect(element);
                if (!rect || rect.width < 20 || rect.height < 18) {
                    return null;
                }

                const classChain = getClassChain(element, 6);
                const clickableBonus = /button|btn|upload|cover|empty|setting/.test(classChain) ? -140 : 0;
                const attrCoverBonus = attrPattern.test(attrs) ? -180 : 0;
                const exactBonus = ['上传封面', '更换封面', '修改封面', '选择封面', '封面设置'].includes(text) ? -320 : 0;
                const shortTextBonus = text.length > 0 && text.length <= 16 ? -80 : 0;
                const mediaBonus = ['IMG', 'CANVAS', 'LABEL'].includes(element.tagName) ? -60 : 0;
                const area = rect.width * rect.height;
                const hugePenalty = area > 160000 ? 420 : 0;
                const coverSettingSizeBonus = text === '封面设置' && area < 40000 ? -260 : 0;
                const score = rect.top + area * 0.002 + clickableBonus + attrCoverBonus + exactBonus + shortTextBonus + mediaBonus + coverSettingSizeBonus + hugePenalty;

                return {
                    element,
                    score
                };
            })
            .filter(Boolean)
            .sort((a, b) => a.score - b.score);

        return elements[0]?.element || null;
    }

    function getCoverEntryClickTargets(element) {
        const targets = [];
        if (!element) {
            return targets;
        }

        targets.push(element);
        let current = element.parentElement;
        for (let i = 0; i < 5 && current; i++) {
            const className = String(current.className || '').toLowerCase();
            const role = current.getAttribute('role');
            const style = window.getComputedStyle(current);
            if (
                role === 'button' ||
                current.tagName === 'BUTTON' ||
                current.tagName === 'LABEL' ||
                style.cursor === 'pointer' ||
                /cover|poster|thumbnail|upload|button|btn|pic|image|crop/.test(className)
            ) {
                targets.push(current);
            }
            current = current.parentElement;
        }

        return targets.filter((target, index, list) => {
            return target && isVisible(target) && list.indexOf(target) === index;
        });
    }

    function getVisibleCoverAreas() {
        return Array.from(document.querySelectorAll('.cover-img, .cover-item, .cover-empty, .cover-main, [class*="cover"], [class*="Cover"]'))
            .filter(isVisible)
            .sort((a, b) => {
                const aText = normalizeText(a.textContent);
                const bText = normalizeText(b.textContent);
                const aRect = a.getBoundingClientRect();
                const bRect = b.getBoundingClientRect();
                const aExact = aText === '封面设置' ? -1000 : 0;
                const bExact = bText === '封面设置' ? -1000 : 0;
                const aAreaPenalty = aRect.width * aRect.height * 0.001;
                const bAreaPenalty = bRect.width * bRect.height * 0.001;
                return (aRect.top + aAreaPenalty + aExact) - (bRect.top + bAreaPenalty + bExact);
            })
            .slice(0, 8);
    }

    function findLocalCoverUploadEntry() {
        const keywords = ['本地上传', '上传图片', '上传封面', '选择图片', '选择封面', '自定义封面'];
        const elements = Array.from(document.querySelectorAll('button, div, span, a, label, [role="button"]'))
            .map((element) => {
                if (!isVisible(element)) {
                    return null;
                }

                const text = normalizeText(element.textContent);
                const attrs = normalizeText([
                    element.getAttribute('aria-label'),
                    element.getAttribute('title'),
                    element.className,
                    element.id
                ].filter(Boolean).join(' '));
                const haystack = `${text} ${attrs}`;
                if (!keywords.some((keyword) => haystack.includes(keyword))) {
                    return null;
                }

                const rect = getElementRect(element);
                if (!rect) {
                    return null;
                }

                const exactBonus = keywords.includes(text) ? -260 : 0;
                const modalBonus = /封面|裁剪|上传|cover|crop/i.test(getAncestorText(element, 8)) ? -160 : 0;
                const score = rect.top + rect.width * rect.height * 0.001 + exactBonus + modalBonus;
                return {
                    element,
                    score
                };
            })
            .filter(Boolean)
            .sort((a, b) => a.score - b.score);

        return elements[0]?.element || null;
    }

    function findFileInputAssociatedWithEntry(entry) {
        if (!entry) {
            return null;
        }

        const candidates = [];
        const label = entry.closest?.('label');
        const labelTargetId = label?.getAttribute('for');
        if (labelTargetId) {
            const labelledInput = document.getElementById(labelTargetId);
            if (labelledInput) {
                candidates.push(labelledInput);
            }
        }
        if (label) {
            candidates.push(...label.querySelectorAll('input[type="file"]'));
        }

        let current = entry;
        for (let i = 0; i < 4 && current; i++) {
            candidates.push(...current.querySelectorAll?.('input[type="file"]') || []);
            current = current.parentElement;
        }

        return candidates.find((input, index, list) => {
            if (!input || input.disabled || list.indexOf(input) !== index) {
                return false;
            }
            const accept = String(input.getAttribute('accept') || '').toLowerCase();
            return accept.includes('image') || /\.(jpg|jpeg|png|webp)/.test(accept);
        }) || null;
    }

    async function revealCoverFileInput() {
        const initialInputs = new Set(document.querySelectorAll('input[type="file"]'));
        const initialStrongInput = findCoverFileInput();

        const entryButton = findCoverEntryButton();
        const targets = [
            ...getCoverEntryClickTargets(getClickableOptionElement(entryButton)),
            ...getVisibleCoverAreas()
        ].filter((target, index, list) => {
            return target && isVisible(target) && list.indexOf(target) === index;
        });

        for (const target of targets) {
            clickElement(target);

            const localUploadEntry = await waitFor(findLocalCoverUploadEntry, 900, 100);
            if (localUploadEntry) {
                const inputsBeforeLocalUpload = new Set(document.querySelectorAll('input[type="file"]'));
                const associatedInput = findFileInputAssociatedWithEntry(localUploadEntry);
                clickElement(getClickableOptionElement(localUploadEntry));
                const input = await waitFor(() => findCoverFileInput({
                    baselineInputs: inputsBeforeLocalUpload,
                    allowNewInput: true
                }) || associatedInput, 1600, 100);
                if (input) {
                    return input;
                }
            }

            const input = findCoverFileInput({
                baselineInputs: initialInputs,
                allowNewInput: true
            });
            if (input) {
                return input;
            }
        }

        return findCoverFileInput({
            baselineInputs: initialInputs,
            allowNewInput: true
        }) || initialStrongInput;
    }

    function getCoverUploadDebug() {
        const fileInputs = Array.from(document.querySelectorAll('input[type="file"]'))
            .slice(0, 8)
            .map((input) => {
                return `${getElementDescription(input)} accept="${input.getAttribute('accept') || ''}" score=${scoreCoverFileInput(input)}`;
            });
        const coverEntries = ['上传封面', '更换封面', '修改封面', '选择封面', '封面']
            .flatMap((keyword) => getVisibleExactTextDescriptions(keyword, 3));
        const coverHintElements = Array.from(document.querySelectorAll('[class*="cover"], [class*="Cover"], [id*="cover"], [id*="Cover"], img, canvas'))
            .filter((element) => {
                if (!isVisible(element)) {
                    return false;
                }

                const attrs = normalizeText([
                    element.className,
                    element.id,
                    element.getAttribute('alt'),
                    element.getAttribute('src'),
                    element.getAttribute('style')
                ].filter(Boolean).join(' '));
                return /cover|poster|thumbnail|thumb|pic|image|crop|blob:|封面/i.test(attrs);
            })
            .slice(0, 10)
            .map(getElementDescription);

        return [
            `文件上传控件：${fileInputs.join(' | ') || '无'}`,
            `封面入口文本：${coverEntries.join(' | ') || '无'}`,
            `封面候选元素：${coverHintElements.join(' | ') || '无'}`
        ];
    }

    function getCoverMimeType(filename, fallbackType) {
        const lowerName = String(filename || '').toLowerCase();
        if (lowerName.endsWith('.png')) {
            return 'image/png';
        }
        if (lowerName.endsWith('.webp')) {
            return 'image/webp';
        }
        return fallbackType || 'image/jpeg';
    }

    async function createCoverFile(cover) {
        const url = chrome.runtime.getURL(cover.path);
        const response = await fetch(url);
        if (!response.ok) {
            throw new Error(`无法读取封面资源：${cover.path}`);
        }

        const blob = await response.blob();
        const filename = cover.filename || cover.path.split('/').pop() || 'cover.jpg';
        return new File([blob], filename, {
            type: getCoverMimeType(filename, blob.type)
        });
    }

    function setFileInputFiles(input, file) {
        const dataTransfer = new DataTransfer();
        dataTransfer.items.add(file);
        input.files = dataTransfer.files;

        input.dispatchEvent(new Event('input', { bubbles: true }));
        input.dispatchEvent(new Event('change', { bubbles: true }));
    }

    function getCoverLabelElements() {
        return Array.from(document.querySelectorAll('label, div, span, p, h1, h2, h3, h4, h5, h6'))
            .filter((element) => {
                if (!isVisible(element)) {
                    return false;
                }

                const text = normalizeText(element.textContent).replace(/^\*\s*/, '');
                if (text !== '封面') {
                    return false;
                }

                return !Array.from(element.children).some((child) => {
                    return normalizeText(child.textContent).replace(/^\*\s*/, '') === '封面';
                });
            });
    }

    function isKnownCoverCropCanvas(element) {
        if (!(element instanceof HTMLCanvasElement)) {
            return false;
        }

        const className = String(element.className || '').toLowerCase();
        return /lower-canvas|upper-canvas|crop|fabric/.test(className);
    }

    function findCoverEditorRoot(element) {
        let current = element;
        let editorRoot = null;
        for (let i = 0; i < 10 && current; i++) {
            const role = String(current.getAttribute?.('role') || '').toLowerCase();
            const ariaModal = String(current.getAttribute?.('aria-modal') || '').toLowerCase();
            const className = String(current.className || '').toLowerCase();
            const attrs = normalizeText([
                current.getAttribute?.('aria-label'),
                current.getAttribute?.('title')
            ].filter(Boolean).join(' '));
            const looksLikeOverlay = role === 'dialog' || ariaModal === 'true' ||
                /dialog|modal|popover|mask|crop|cover-editor|image-editor/.test(className);

            if (looksLikeOverlay && /封面|裁剪|预览|cover|crop/i.test(`${attrs} ${normalizeText(current.textContent)}`)) {
                // Keep walking so a footer/button wrapper cannot be mistaken for the whole editor.
                editorRoot = current;
            }
            current = current.parentElement;
        }

        return editorRoot;
    }

    function isInsideCoverEditor(element) {
        return isKnownCoverCropCanvas(element) || Boolean(findCoverEditorRoot(element));
    }

    function getCoverMediaFingerprint(element) {
        if (!element) {
            return '';
        }

        const source = normalizeText([
            element.currentSrc,
            element.getAttribute?.('src'),
            element.getAttribute?.('srcset'),
            element.getAttribute?.('data-src'),
            element.getAttribute?.('data-url'),
            window.getComputedStyle(element).backgroundImage
        ].filter(Boolean).join('|'));
        let canvasFingerprint = '';

        if (element instanceof HTMLCanvasElement) {
            try {
                canvasFingerprint = element.toDataURL('image/jpeg', 0.35);
            } catch (_error) {
                canvasFingerprint = '';
            }
        }

        const value = `${element.tagName}|${source}|${canvasFingerprint}|${element.naturalWidth || element.width || 0}x${element.naturalHeight || element.height || 0}`;
        let hash = 2166136261;
        for (let i = 0; i < value.length; i++) {
            hash ^= value.charCodeAt(i);
            hash = Math.imul(hash, 16777619);
        }
        return `${element.tagName}:${(hash >>> 0).toString(16)}`;
    }

    function createCoverPixelSignature(drawable) {
        const canvas = document.createElement('canvas');
        canvas.width = 160;
        canvas.height = 90;
        const context = canvas.getContext('2d', { willReadFrequently: true });
        if (!context) {
            return null;
        }

        try {
            context.imageSmoothingEnabled = true;
            context.imageSmoothingQuality = 'high';
            context.fillStyle = '#ffffff';
            context.fillRect(0, 0, canvas.width, canvas.height);
            context.drawImage(drawable, 0, 0, canvas.width, canvas.height);
            const pixels = context.getImageData(0, 0, canvas.width, canvas.height).data;
            const signature = [];
            // Average blocks instead of sampling single pixels: fine text and
            // texture must survive the editor's intermediate resizing.
            for (let y = 0; y < 9; y++) {
                for (let x = 0; x < 16; x++) {
                    const sums = [0, 0, 0];
                    for (let dy = 0; dy < 10; dy++) {
                        for (let dx = 0; dx < 10; dx++) {
                            const offset = ((y * 10 + dy) * canvas.width + x * 10 + dx) * 4;
                            for (let channel = 0; channel < 3; channel++) sums[channel] += pixels[offset + channel];
                        }
                    }
                    signature.push(...sums.map((sum) => sum / 100));
                }
            }
            return signature;
        } catch (_error) {
            return null;
        }
    }

    async function loadImageForSignature(source, timeout = 2500, diagnostic = {}) {
        return await new Promise((resolve) => {
            const image = new Image();
            let settled = false;
            const finish = (value) => {
                if (settled) {
                    return;
                }
                settled = true;
                clearTimeout(timer);
                resolve(value);
            };
            const timer = setTimeout(() => {
                diagnostic.reason = '图片读取超时';
                finish(null);
            }, timeout);
            image.onload = () => finish(image);
            image.onerror = () => {
                diagnostic.reason = '图片读取失败（可能是跨域限制、网络或图片解码失败）';
                finish(null);
            };
            image.crossOrigin = 'anonymous';
            image.src = source;
        });
    }

    async function getCoverFilePixelSignature(file) {
        const objectUrl = URL.createObjectURL(file);
        try {
            const image = await loadImageForSignature(objectUrl);
            return image ? createCoverPixelSignature(image) : null;
        } finally {
            URL.revokeObjectURL(objectUrl);
        }
    }

    function getBackgroundImageUrl(element) {
        const backgroundImage = window.getComputedStyle(element).backgroundImage;
        const match = String(backgroundImage || '').match(/^url\(["']?(.*?)["']?\)$/);
        return match?.[1] || '';
    }

    async function getElementPixelSignature(element, diagnostic = {}) {
        if (element instanceof HTMLCanvasElement) {
            const signature = createCoverPixelSignature(element);
            if (!signature) diagnostic.reason = '画布像素不可读';
            return signature;
        }

        if (element instanceof HTMLImageElement) {
            if (!element.complete || !element.naturalWidth || !element.naturalHeight) {
                diagnostic.reason = '主图未加载完成或尺寸为零';
                return null;
            }
            const signature = createCoverPixelSignature(element);
            if (signature) return signature;
            const image = await loadImageForSignature(element.currentSrc || element.src, 2500, diagnostic);
            const retriedSignature = image ? createCoverPixelSignature(image) : null;
            if (image && !retriedSignature) diagnostic.reason = '图片已加载但像素不可读';
            return retriedSignature;
        }

        const backgroundUrl = getBackgroundImageUrl(element);
        if (!backgroundUrl) {
            diagnostic.reason = '元素没有可读取的图片或背景图地址';
            return null;
        }

        const image = await loadImageForSignature(backgroundUrl, 2500, diagnostic);
        const signature = image ? createCoverPixelSignature(image) : null;
        if (image && !signature) diagnostic.reason = '背景图已加载但像素不可读';
        return signature;
    }

    function getCoverPixelDifference(expected, actual) {
        if (!expected || !actual || expected.length !== actual.length || expected.length === 0) {
            return null;
        }

        // A crop editor can dim its lower canvas. Compare spatial content after
        // bounded brightness correction; a changed canvas alone proves nothing.
        const expectedMean = expected.reduce((sum, value) => sum + value, 0) / expected.length;
        const actualMean = actual.reduce((sum, value) => sum + value, 0) / actual.length;
        const scale = Math.min(1.8, Math.max(0.7, expectedMean / Math.max(1, actualMean)));
        let totalDifference = 0;
        for (let i = 0; i < expected.length; i++) {
            totalDifference += Math.abs(expected[i] - Math.min(255, actual[i] * scale));
        }

        return totalDifference / expected.length;
    }

    function coverPixelSignaturesMatch(expected, actual) {
        const difference = getCoverPixelDifference(expected, actual);
        return difference !== null && difference <= 24;
    }

    function getCoverEditorMediaCandidates() {
        return Array.from(document.querySelectorAll(
            'img, canvas, [style*="background-image"], [class*="cover"], [class*="Cover"], [class*="crop"], [class*="Crop"]'
        ))
            .filter((element) => {
                if (!isVisible(element) || (!isInsideCoverEditor(element) && !isKnownCoverCropCanvas(element))) {
                    return false;
                }

                const rect = getElementRect(element);
                const hasDrawableContent = element instanceof HTMLImageElement ||
                    element instanceof HTMLCanvasElement || Boolean(getBackgroundImageUrl(element));
                return Boolean(hasDrawableContent && rect && rect.width >= 120 && rect.height >= 68);
            })
            .sort((a, b) => {
                const aRect = getElementRect(a);
                const bRect = getElementRect(b);
                return (bRect?.width || 0) * (bRect?.height || 0) -
                    (aRect?.width || 0) * (aRect?.height || 0);
            });
    }

    function getCoverEditorSnapshot() {
        const candidates = getCoverEditorMediaCandidates();
        return {
            elements: candidates,
            fingerprints: candidates.map(getCoverMediaFingerprint),
            primaryDescription: candidates[0] ? getElementDescription(candidates[0]) : '未找到裁剪预览'
        };
    }

    async function findMatchingCoverMedia(elements, targetSignature) {
        if (!targetSignature) {
            return null;
        }

        for (const element of elements) {
            const signature = await getElementPixelSignature(element);
            if (coverPixelSignaturesMatch(targetSignature, signature)) {
                return element;
            }
        }

        return null;
    }

    async function waitForCoverEditorEvidence(before, targetSignature, timeout = 5000) {
        const startedAt = Date.now();
        let latestSnapshot = getCoverEditorSnapshot();

        while (Date.now() - startedAt < timeout) {
            latestSnapshot = getCoverEditorSnapshot();
            const exactMatch = await findMatchingCoverMedia(latestSnapshot.elements, targetSignature);
            if (exactMatch) {
                return {
                    ready: true,
                    exactMatch: true,
                    snapshot: latestSnapshot
                };
            }

            await delay(120);
        }

        return {
            ready: false,
            exactMatch: false,
            snapshot: latestSnapshot
        };
    }

    function getCoverPreviewCandidates() {
        const labels = getCoverLabelElements();
        return Array.from(document.querySelectorAll(
            'img, canvas, [style*="background-image"], [class*="cover"], [class*="Cover"], [class*="poster"], [class*="thumbnail"]'
        ))
            .map((element) => {
                if (!isVisible(element) || isInsideCoverEditor(element) || isKnownCoverCropCanvas(element)) {
                    return null;
                }

                const rect = getElementRect(element);
                const backgroundUrl = getBackgroundImageUrl(element);
                const hasDrawableContent = element instanceof HTMLImageElement ||
                    element instanceof HTMLCanvasElement || Boolean(backgroundUrl);
                if (!hasDrawableContent || !rect || rect.width < 120 || rect.height < 68) {
                    return null;
                }

                const classChain = getClassChain(element, 5);
                const attrs = normalizeText([
                    element.className,
                    element.id,
                    element.getAttribute?.('alt'),
                    element.getAttribute?.('aria-label'),
                    element.getAttribute?.('title'),
                    element.getAttribute?.('src'),
                    backgroundUrl
                ].filter(Boolean).join(' ')).toLowerCase();
                const hasCoverIdentity = /cover|poster|thumbnail|封面/.test(`${classChain} ${attrs}`);
                if (labels.length === 0 && !hasCoverIdentity) {
                    return null;
                }

                const labelDistance = labels.length > 0
                    ? labels.reduce((best, label) => {
                        const labelRect = getElementRect(label);
                        if (!labelRect) {
                            return best;
                        }

                        const verticalDistance = Math.abs(rect.top - labelRect.top);
                        const horizontalPenalty = rect.right < labelRect.left ? 500 : 0;
                        return Math.min(best, verticalDistance + horizontalPenalty);
                    }, Number.POSITIVE_INFINITY)
                    : Math.max(0, rect.top);
                if (!Number.isFinite(labelDistance) || labelDistance > 650) {
                    return null;
                }

                const coverBonus = hasCoverIdentity ? -180 : 0;
                const recommendationPenalty = /recommend|system|ai-cover/.test(classChain) ? 260 : 0;
                const area = rect.width * rect.height;
                const tinyPenalty = area < 24000 ? 180 : 0;

                return {
                    element,
                    score: labelDistance + coverBonus + recommendationPenalty + tinyPenalty,
                    fingerprint: getCoverMediaFingerprint(element)
                };
            })
            .filter(Boolean)
            .sort((a, b) => a.score - b.score)
            .slice(0, 4);
    }

    function getCoverPreviewSnapshot() {
        const candidates = getCoverPreviewCandidates();
        return {
            elements: candidates.map((candidate) => candidate.element),
            fingerprints: candidates.map((candidate) => candidate.fingerprint),
            primaryDescription: candidates[0] ? getElementDescription(candidates[0].element) : '未找到主封面预览'
        };
    }

    function findCoverConfirmButton() {
        const confirmTexts = ['完成', '确定', '确认', '保存'];
        const buttons = Array.from(document.querySelectorAll('button, [role="button"], div, span'))
            .map((element) => {
                if (!isVisible(element) || !confirmTexts.includes(normalizeText(element.textContent))) {
                    return null;
                }

                const context = getAncestorText(element, 8);
                if (!/裁剪|封面|预览|cover|crop/i.test(context) || !isInsideCoverEditor(element)) {
                    return null;
                }

                const rect = getElementRect(element);
                const nativeButtonBonus = element.tagName === 'BUTTON' || element.getAttribute('role') === 'button' ? -120 : 0;
                const score = (rect ? rect.top : 0) + nativeButtonBonus;
                return { element, score };
            })
            .filter(Boolean)
            .sort((a, b) => a.score - b.score);

        return buttons[0]?.element || null;
    }

    function getVisibleCoverUploadError() {
        const elements = Array.from(document.querySelectorAll(
            '[role="alert"], [class*="toast"], [class*="message"], [class*="error"], [class*="notice"]'
        ));

        return elements
            .filter(isVisible)
            .map((element) => normalizeText(element.textContent))
            .find((text) => {
                return /封面|图片|上传/.test(text) && /失败|错误|异常|过大|格式|重试/.test(text);
            }) || '';
    }

    function isCoverEditorOpen(editorRoot) {
        if (editorRoot?.isConnected && isVisible(editorRoot)) {
            return true;
        }

        // The editor may replace its footer and button while the API request is pending.
        // A live crop surface proves that the editor itself has not completed yet.
        return getCoverEditorMediaCandidates().length > 0 || Boolean(findCoverConfirmButton());
    }

    function parseCoverUploadEventDetail(detail) {
        try {
            return typeof detail === 'string' ? JSON.parse(detail) : detail;
        } catch (_error) {
            return null;
        }
    }

    function createCoverUploadObserver() {
        const token = window.crypto?.randomUUID?.() ||
            `cover-${Date.now()}-${Math.random().toString(16).slice(2)}`;
        const results = [];
        const waiters = new Set();
        let acknowledged = false;

        const notifyWaiters = (result) => {
            for (const resolve of waiters) {
                resolve(result);
            }
            waiters.clear();
        };
        const onAck = (event) => {
            const detail = parseCoverUploadEventDetail(event.detail);
            if (detail?.token === token) {
                acknowledged = true;
            }
        };
        const onResult = (event) => {
            const detail = parseCoverUploadEventDetail(event.detail);
            if (detail?.token !== token) {
                return;
            }
            acknowledged = true;
            results.push(detail);
            notifyWaiters(detail);
        };

        window.addEventListener(COVER_UPLOAD_ACK_EVENT, onAck);
        window.addEventListener(COVER_UPLOAD_RESULT_EVENT, onResult);
        window.dispatchEvent(new CustomEvent(COVER_UPLOAD_WATCH_EVENT, {
            detail: JSON.stringify({ token })
        }));

        return {
            get acknowledged() {
                return acknowledged;
            },
            async waitForResult(timeout = 1200) {
                if (results.length > 0) {
                    return results[results.length - 1];
                }
                return await new Promise((resolve) => {
                    let settled = false;
                    const finish = (result) => {
                        if (settled) {
                            return;
                        }
                        settled = true;
                        clearTimeout(timer);
                        waiters.delete(finish);
                        resolve(result);
                    };
                    const timer = setTimeout(() => finish(null), timeout);
                    waiters.add(finish);
                });
            },
            stop() {
                window.removeEventListener(COVER_UPLOAD_ACK_EVENT, onAck);
                window.removeEventListener(COVER_UPLOAD_RESULT_EVENT, onResult);
                notifyWaiters(null);
            }
        };
    }

    function getCoverUploadResultError(result) {
        if (!result) {
            return '';
        }
        if (result.status && (result.status < 200 || result.status >= 300)) {
            return `封面接口返回 HTTP ${result.status}`;
        }
        if (result.code !== 0) {
            return `封面接口返回 code ${result.code ?? '未知'}${result.message ? `：${result.message}` : ''}`;
        }
        if (!result.hasUrl) {
            return '封面接口未返回封面地址';
        }
        return result.message || '封面接口未确认上传成功';
    }

    async function waitForCoverEditorCompletion(editorRoot, timeout = 8000) {
        const startedAt = Date.now();
        let closedSince = 0;

        while (Date.now() - startedAt < timeout) {
            const uploadError = getVisibleCoverUploadError();
            if (uploadError) {
                return {
                    closed: false,
                    uploadError
                };
            }

            if (!isCoverEditorOpen(editorRoot)) {
                closedSince ||= Date.now();
                if (Date.now() - closedSince >= 300) {
                    return {
                        closed: true,
                        uploadError: ''
                    };
                }
            } else {
                closedSince = 0;
            }

            await delay(100);
        }

        return {
            closed: false,
            uploadError: ''
        };
    }

    async function confirmCoverCropIfNeeded(targetSignature, editorBefore, fileIdentityConfirmed, onProgress = () => {}) {
        onProgress('正在等待指定封面载入裁剪器…');
        const button = await waitFor(findCoverConfirmButton, 2600, 100);
        if (!button) {
            return {
                confirmed: false,
                closed: true,
                targetPreviewMatched: false,
                editorPreviewReady: false,
                fileIdentityConfirmed
            };
        }

        const editorEvidence = await waitForCoverEditorEvidence(editorBefore, targetSignature);
        if (!editorEvidence.ready) {
            return {
                confirmed: false,
                closed: false,
                targetPreviewMatched: false,
                editorPreviewReady: false,
                fileIdentityConfirmed,
                editorSnapshot: editorEvidence.snapshot,
                error: '裁剪预览没有显示指定封面'
            };
        }

        const editorRoot = findCoverEditorRoot(button) ||
            findCoverEditorRoot(editorEvidence.snapshot.elements[0]);
        clickElement(getClickableOptionElement(button));
        onProgress('已确认裁剪，正在等待封面保存…');
        const completion = await waitForCoverEditorCompletion(editorRoot);
        return {
            confirmed: true,
            closed: completion.closed,
            targetPreviewMatched: editorEvidence.exactMatch,
            editorPreviewReady: true,
            fileIdentityConfirmed,
            editorSnapshot: editorEvidence.snapshot,
            error: completion.uploadError
        };
    }

    function getCoverResourceIdentity(value) {
        try {
            const url = new URL(value, window.location.href);
            if (!/^https?:$/.test(url.protocol) || !/(^|\.)(hdslb|biliimg)\.com$/.test(url.hostname)) return '';
            // Bilibili appends @width_height_crop.webp to the uploaded resource.
            // Keep the full archive path, not just a filename or hostname.
            return url.pathname.split('@')[0];
        } catch (_error) {
            return '';
        }
    }

    function getCoverPreviewSource(element) {
        return element?.currentSrc || element?.getAttribute?.('src') ||
            (element && getBackgroundImageUrl(element)) || '';
    }

    function describeCoverUrl(value) {
        if (!value) return '缺失';
        if (/^data:/i.test(value)) return `[内嵌图片，长度 ${value.length}]`;
        if (/^blob:/i.test(value)) return String(value).slice(0, 160);
        try {
            const url = new URL(value, window.location.href);
            // The resource path is sufficient for debugging. Do not expose
            // query tokens, credentials, or full inline image contents.
            return `${url.protocol}//${url.host}${url.pathname}`.slice(0, 600);
        } catch (_error) {
            return '[无法解析地址]';
        }
    }

    async function waitForCoverPreviewConfirmation(before, confirmation, targetSignature, uploadResult, timeout = 7500) {
        const startedAt = Date.now();
        let latestSnapshot = getCoverPreviewSnapshot();
        let checks = 0;
        let latestEvidence = null;
        const transitions = [];
        let previousState = '';
        const diagnostics = () => [
            `主预览校验：${checks} 次，耗时 ${Date.now() - startedAt}ms，等待预算 ${timeout}ms`,
            `接口图片地址：${describeCoverUrl(uploadResult?.url)}；资源路径：${getCoverResourceIdentity(uploadResult?.url) || '缺失或不支持的域名/格式'}`,
            `主预览证据：${JSON.stringify(latestEvidence)}`,
            ...latestSnapshot.elements.map((element, index) => `预览候选 ${index + 1}${index === 0 ? '（用于校验）' : ''}：${getElementDescription(element)}；图片=${describeCoverUrl(getCoverPreviewSource(element))}；资源=${getCoverResourceIdentity(getCoverPreviewSource(element)) || '无法标准化'}`),
            `状态变化（最多 8 条）：${transitions.join(' → ') || '无'}`
        ];

        // Wait only for the first verified target preview, not an additional
        // observation period. No monitor remains after this function returns.
        while (Date.now() - startedAt < timeout) {
            const uploadError = getVisibleCoverUploadError();
            if (uploadError) {
                return {
                    success: false,
                    uploadError,
                    snapshot: latestSnapshot
                };
            }

            latestSnapshot = getCoverPreviewSnapshot();
            checks += 1;
            const editorClosed = !confirmation.confirmed || confirmation.closed;
            // Only the primary cover counts; matching a recommendation cannot
            // establish the image that will be submitted with the video.
            const primary = latestSnapshot.elements[0];
            const returnedIdentity = getCoverResourceIdentity(uploadResult?.url);
            const previewSource = getCoverPreviewSource(primary);
            const sameUploadedResource = Boolean(confirmation.targetPreviewMatched && uploadResult?.ok &&
                returnedIdentity && returnedIdentity === getCoverResourceIdentity(previewSource));
            const pixelDiagnostic = {};
            const signature = !sameUploadedResource && primary
                ? await getElementPixelSignature(primary, pixelDiagnostic) : null;
            const difference = getCoverPixelDifference(targetSignature, signature);
            const matchingFinalPreview = sameUploadedResource || (difference !== null && difference <= 24);
            latestEvidence = {
                elementFound: Boolean(primary), source: describeCoverUrl(previewSource),
                resource: getCoverResourceIdentity(previewSource) || '无法标准化',
                addressMatched: sameUploadedResource,
                pixelCheck: sameUploadedResource ? '地址匹配，无需读取像素' :
                    (!primary ? '未找到主预览' : pixelDiagnostic.reason || (difference === null ? '无像素数据' : '已读取')),
                pixelDifference: difference === null ? null : Number(difference.toFixed(2)), threshold: 24,
                imageComplete: primary instanceof HTMLImageElement ? primary.complete : null,
                naturalSize: primary instanceof HTMLImageElement ? `${primary.naturalWidth}x${primary.naturalHeight}` : null
            };
            const state = JSON.stringify(latestEvidence);
            if (state !== previousState) {
                if (transitions.length < 8) transitions.push(`${Date.now() - startedAt}ms ${state}`);
                previousState = state;
            }
            const candidateReady = editorClosed && Boolean(matchingFinalPreview);

            if (!candidateReady) {
                await delay(150);
                continue;
            }

            return {
                success: true,
                uploadError: '',
                snapshot: latestSnapshot,
                exactPreviewMatched: Boolean(matchingFinalPreview),
                pagePreviewConfirmed: true,
                diagnostics: diagnostics()
            };
        }

        return {
            success: false,
            uploadError: '',
            verificationTimedOut: true,
            diagnostics: diagnostics(),
            snapshot: latestSnapshot,
            exactPreviewMatched: false,
            pagePreviewConfirmed: false
        };
    }

    async function uploadCover(cover, onProgress = () => {}) {
        if (!cover || !cover.path) {
            return {
                field: 'cover',
                success: true,
                message: '未配置封面，已跳过'
            };
        }

        const previewBefore = getCoverPreviewSnapshot();
        let input = await revealCoverFileInput();
        if (!input) {
            return {
                field: 'cover',
                success: false,
                message: '未找到封面上传入口，请手动上传封面',
                debug: getCoverUploadDebug()
            };
        }

        try {
            const file = await createCoverFile(cover);
            const targetSignature = await getCoverFilePixelSignature(file);
            if (!targetSignature) {
                throw new Error(`无法读取指定封面内容：${cover.filename || cover.path}`);
            }

            let latestVerification = null;
            let latestConfirmation = null;
            let latestInputDescription = getElementDescription(input);
            let detectedIncompleteSubmission = false;
            let detectedMissingApiUpload = false;
            let detectedApiFailure = false;
            let coverUploadBridgeReady = false;
            let latestUploadResult = null;

            for (let attempt = 1; attempt <= 2; attempt++) {
                onProgress(attempt === 1 ? '正在载入指定封面…' : '首次封面未通过校验，正在重试…');
                latestUploadResult = null;
                const uploadObserver = createCoverUploadObserver();
                const editorBefore = getCoverEditorSnapshot();
                try {
                    setFileInputFiles(input, file);
                    latestInputDescription = getElementDescription(input);
                    const selectedFile = input.files?.[0];
                    if (!selectedFile || selectedFile.name !== file.name || selectedFile.size !== file.size) {
                        latestVerification = {
                            success: false,
                            uploadError: '指定封面文件未进入上传控件',
                            snapshot: getCoverPreviewSnapshot()
                        };
                        break;
                    }

                    latestConfirmation = await confirmCoverCropIfNeeded(
                        targetSignature,
                        editorBefore,
                        true,
                        onProgress
                    );
                    latestUploadResult = await uploadObserver.waitForResult(
                        latestConfirmation.confirmed ? 1200 : 7000
                    );
                    coverUploadBridgeReady = coverUploadBridgeReady || uploadObserver.acknowledged;

                    if (latestConfirmation.error) {
                        latestVerification = {
                            success: false,
                            uploadError: latestConfirmation.error,
                            snapshot: getCoverPreviewSnapshot()
                        };
                    } else if (latestUploadResult && !latestUploadResult.ok) {
                        detectedApiFailure = true;
                        latestVerification = {
                            success: false,
                            uploadError: getCoverUploadResultError(latestUploadResult),
                            apiUploadFailed: true,
                            snapshot: getCoverPreviewSnapshot()
                        };
                    } else if (!latestUploadResult?.ok) {
                        detectedMissingApiUpload = true;
                        latestVerification = {
                            success: false,
                            uploadError: '',
                            apiUploadMissing: true,
                            snapshot: getCoverPreviewSnapshot()
                        };
                    } else if (latestConfirmation.confirmed && !latestConfirmation.closed) {
                        latestVerification = {
                            success: false,
                            uploadError: '',
                            editorStillOpen: true,
                            snapshot: getCoverPreviewSnapshot()
                        };
                    } else {
                        onProgress('封面已保存，正在确认主封面…');
                        latestVerification = await waitForCoverPreviewConfirmation(
                            previewBefore,
                            latestConfirmation,
                            targetSignature,
                            latestUploadResult
                        );
                    }
                } finally {
                    coverUploadBridgeReady = coverUploadBridgeReady || uploadObserver.acknowledged;
                    uploadObserver.stop();
                }
                detectedIncompleteSubmission = detectedIncompleteSubmission ||
                    Boolean(latestVerification.editorStillOpen);

                if (latestVerification.success) {
                    let successMessage = '已通过 B 站封面接口上传并确认页面封面';
                    if (attempt > 1 && (detectedMissingApiUpload || detectedApiFailure)) {
                        successMessage = '封面首次未完成真实上传，已自动重试并确认 B 站接口成功';
                    } else if (attempt > 1 && detectedIncompleteSubmission) {
                        successMessage = '封面首次提交未完成，已自动重试并确认编辑器提交';
                    }

                    return {
                        field: 'cover',
                        success: true,
                        message: successMessage
                    };
                }

                if (attempt === 2 || latestVerification.verificationTimedOut) {
                    break;
                }

                input = await revealCoverFileInput();
                if (!input) {
                    break;
                }
            }

            return {
                field: 'cover',
                success: false,
                message: latestVerification?.verificationTimedOut
                    ? '封面上传已完成，但未能确认主预览；未重复上传，请检查页面封面'
                    : latestVerification?.apiUploadMissing
                    ? '封面上传失败：未收到 B 站封面接口成功响应，已自动重试'
                    : (latestVerification?.uploadError
                        ? `封面上传失败：${latestVerification.uploadError}`
                        : '封面未在投稿页生效，已自动重试，请手动检查'),
                debug: [
                    `诊断版本：cover-v1.28；扩展版本：${chrome.runtime.getManifest?.().version || '未知'}；目标文件：${file.name}（${file.size} bytes，${file.type}）`,
                    `监听桥版本：${latestUploadResult?.bridgeVersion || '未知/旧版桥，请确认扩展更新后已刷新投稿页'}`,
                    `上传控件：${latestInputDescription}`,
                    `上传前：${previewBefore.primaryDescription}`,
                    `上传后：${latestVerification?.snapshot?.primaryDescription || '未找到主封面预览'}`,
                    `封面接口监听：${coverUploadBridgeReady ? '页面主上下文监听已连接' : '监听桥未响应'}`,
                    `封面接口结果：${latestUploadResult?.ok
                        ? `成功（HTTP ${latestUploadResult.status}，code 0，已返回封面地址）`
                        : (latestUploadResult
                            ? `失败（HTTP ${latestUploadResult.status || '未知'}，code ${latestUploadResult.code ?? '未知'}${latestUploadResult.message ? `，${latestUploadResult.message}` : ''}）`
                            : '未收到 /x/vu/web/cover/up 响应')}`,
                    `提交边界：${latestConfirmation?.closed ? '封面编辑器已关闭' : '封面编辑器仍处于打开或上传状态'}`,
                    `目标裁剪预览：${latestConfirmation?.targetPreviewMatched ? '像素匹配指定封面' : (latestConfirmation?.editorPreviewReady && latestConfirmation?.fileIdentityConfirmed ? '指定文件已进入控件且裁剪画布已更新' : '未确认')}`,
                    `裁剪确认：${latestConfirmation?.confirmed ? (latestConfirmation.closed ? '已点击且弹窗关闭' : '已点击但弹窗未关闭') : '未点击'}`,
                    ...(latestVerification?.diagnostics || [])
                ]
            };
        } catch (error) {
            return {
                field: 'cover',
                success: false,
                message: error && error.message ? error.message : '封面上传失败，请手动上传'
            };
        }
    }

    async function fillUploadForm(payload) {
        const results = [];
        const emitProgress = (step, message, lineType = 'notice-line') => {
            if (!payload?.runId || !chrome.runtime?.sendMessage) {
                return;
            }

            chrome.runtime.sendMessage({
                type: FILL_PROGRESS_MESSAGE_TYPE,
                runId: payload.runId,
                step,
                message,
                lineType
            }, () => {
                // Popup may close while the content script is still working.
                void chrome.runtime.lastError;
            });
        };

        const pushResult = (step, result) => {
            const existingIndex = results.findIndex((item) => item.field === result.field);
            if (existingIndex >= 0) {
                results[existingIndex] = result;
            } else {
                results.push(result);
            }
            emitProgress(step, result.message, result.success ? 'success-line' : 'warning-line');
        };

        emitProgress('title', '正在填写标题...', 'notice-line');
        pushResult('title', fillTitle(payload?.title));

        if (payload?.declaration) {
            emitProgress('declaration', '正在选择创作声明...', 'notice-line');
            pushResult('declaration', await selectFieldOption(
                '创作声明',
                payload.declaration,
                'declaration',
                `已选择创作声明：${payload.declaration}`
            ));
        }

        if (payload?.category) {
            emitProgress('category', '正在选择分区...', 'notice-line');
            pushResult('category', await selectFieldOption(
                '分区',
                payload.category,
                'category',
                `已选择分区：${payload.category}`
            ));
        }

        if (payload?.collection) {
            emitProgress('collection', '正在选择合集...', 'notice-line');
            pushResult('collection', await selectFieldOption(
                '加入合集',
                payload.collection,
                'collection',
                `已选择合集：${payload.collection}`
            ));
        }

        if (payload?.tags) {
            emitProgress('tags', '正在设置标签...', 'notice-line');
            pushResult('tags', await setTags(payload.tags));
        }

        if (payload?.cover) {
            emitProgress('cover', '正在上传封面...', 'notice-line');
            pushResult('cover', await uploadCover(payload.cover, (message) => emitProgress('cover', message)));
        }

        // Earlier successful selections can be overwritten by later page updates.
        // Re-read the display at the end; hidden selected options are not evidence.
        if (payload?.category) {
            emitProgress('category', '正在复核最终分区…');
            const readCategory = () => {
                const container = getFieldContainer('分区');
                return getSelectDisplayText(container && findClickableControl(container, '分区'));
            };
            if (readCategory() !== payload.category) {
                await selectFieldOption('分区', payload.category, 'category', `已选择分区：${payload.category}`);
            }
            let stable = true;
            const startedAt = Date.now();
            while (Date.now() - startedAt < 800) {
                if (readCategory() !== payload.category) { stable = false; break; }
                await delay(100);
            }
            pushResult('category', {
                field: 'category', success: stable,
                message: stable ? `已确认最终分区：${payload.category}` : `最终分区为 ${readCategory() || '未知'}，未确认${payload.category}，请手动检查`
            });
        }

        return {
            success: results.every((result) => result.success),
            results
        };
    }

    if (!window.__bilibiliFitnessTitleHelperInjected) {
        window.__bilibiliFitnessTitleHelperInjected = true;

        chrome.runtime.onMessage.addListener((message, sender, sendResponse) => {
            if (!message || !message.type) {
                sendResponse({
                    success: false,
                    message: '消息格式无效'
                });
                return;
            }

            try {
                if (message.type === DETECT_MESSAGE_TYPE) {
                    const candidates = collectCandidates();
                    if (candidates.length === 0) {
                        sendResponse({
                            success: false,
                            message: '未找到候选文本',
                            candidates: []
                        });
                        return;
                    }

                    sendResponse({
                        success: true,
                        candidates
                    });
                    return;
                }

                if (message.type === FILL_MESSAGE_TYPE) {
                    fillUploadForm(message.payload || {})
                        .then(sendResponse)
                        .catch((error) => {
                            sendResponse({
                                success: false,
                                message: error && error.message ? error.message : '投稿页填写失败',
                                results: []
                            });
                        });
                    return true;
                }

                sendResponse({
                    success: false,
                    message: `未知消息类型：${message.type}`
                });
            } catch (error) {
                sendResponse({
                    success: false,
                    message: error && error.message ? error.message : '投稿页脚本执行失败',
                    results: []
                });
            }
        });
    }
})();
