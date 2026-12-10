/**
 * OMS Modal & Drawer Accessibility Helper (ModalA11y)
 * Centralizes focus trapping (Tab / Shift+Tab), background `inert` management
 * (stack-aware for nested modals), trigger focus restoration, Escape handling,
 * dialog ARIA attributes, and `aria-hidden` + `inert` synchronization.
 * UMD / Vanilla friendly.
 */
(function (root, factory) {
    const api = factory(root);
    if (typeof module === 'object' && module.exports) {
        module.exports = api;
        module.exports.default = api;
    }
    if (root) {
        root.ModalA11y = api;
        if (typeof window !== 'undefined' && window !== root) {
            window.ModalA11y = api;
        }
    }
}(typeof globalThis !== 'undefined' ? globalThis : (typeof window !== 'undefined' ? window : this), function () {
    const FOCUSABLE_SELECTOR = [
        'a[href]',
        'area[href]',
        'button:not([disabled])',
        'input:not([disabled]):not([type="hidden"])',
        'select:not([disabled])',
        'textarea:not([disabled])',
        'iframe',
        'summary',
        '[tabindex]:not([tabindex="-1"])',
        '[contenteditable="true"]'
    ].join(', ');

    const INERT_MARKER_ATTR = 'data-modal-inert';
    const activeStack = [];
    let listenersBound = false;

    function isElementVisible(el) {
        if (!el || typeof el.getAttribute !== 'function') return false;
        if (el.hasAttribute('hidden') || el.hasAttribute('inert')) return false;
        if (typeof el.closest === 'function' && el.closest('[hidden], [inert], [aria-hidden="true"]')) {
            return false;
        }
        if (typeof getComputedStyle === 'function') {
            const cs = getComputedStyle(el);
            if (cs.display === 'none' || cs.visibility === 'hidden') return false;
            if (el.offsetParent === null && cs.position !== 'fixed') {
                const rects = typeof el.getClientRects === 'function' ? el.getClientRects() : null;
                if (!rects || rects.length === 0) return false;
            }
        }
        return true;
    }

    function getFocusableElements(container) {
        if (!container || typeof container.querySelectorAll !== 'function') return [];
        const nodes = Array.from(container.querySelectorAll(FOCUSABLE_SELECTOR));
        return nodes.filter(isElementVisible);
    }

    function clearManagedInert() {
        if (typeof document === 'undefined' || typeof document.querySelectorAll !== 'function') return;
        document.querySelectorAll(`[${INERT_MARKER_ATTR}="true"]`).forEach((el) => {
            if (typeof el.removeAttribute === 'function') {
                el.removeAttribute('inert');
                el.removeAttribute(INERT_MARKER_ATTR);
            }
        });
    }

    function markSiblingsInertOutside(container, targetEl) {
        if (!container || !container.children) return;
        const children = Array.from(container.children);
        children.forEach((child) => {
            const tag = String(child.tagName || '').toUpperCase();
            if (tag === 'SCRIPT' || tag === 'STYLE' || tag === 'LINK') return;
            if (child === targetEl) return;
            if (typeof child.contains === 'function' && child.contains(targetEl)) {
                markSiblingsInertOutside(child, targetEl);
                return;
            }
            if (typeof child.hasAttribute === 'function' && !child.hasAttribute('inert')) {
                child.setAttribute('inert', '');
                child.setAttribute(INERT_MARKER_ATTR, 'true');
            }
        });
    }

    function syncBackgroundInert() {
        if (typeof document === 'undefined' || !document.body) return;
        clearManagedInert();
        if (activeStack.length === 0) return;

        const topEntry = activeStack[activeStack.length - 1];
        const topEl = topEntry && topEntry.element;
        if (!topEl) return;

        if (typeof topEl.removeAttribute === 'function') {
            topEl.removeAttribute('inert');
            topEl.removeAttribute(INERT_MARKER_ATTR);
        }
        markSiblingsInertOutside(document.body, topEl);
    }

    function resolveFocusTarget(container, initialFocus) {
        let candidate = null;
        if (typeof initialFocus === 'function') {
            candidate = initialFocus(container);
        } else if (typeof initialFocus === 'string' && container && typeof container.querySelector === 'function') {
            candidate = container.querySelector(initialFocus);
        } else if (initialFocus && typeof initialFocus.focus === 'function') {
            candidate = initialFocus;
        }
        if (candidate && typeof candidate.focus === 'function' && isElementVisible(candidate)) {
            return candidate;
        }
        const focusables = getFocusableElements(container);
        if (focusables.length > 0) return focusables[0];
        if (container && typeof container.focus === 'function') {
            if (!container.hasAttribute('tabindex')) {
                container.setAttribute('tabindex', '-1');
            }
            return container;
        }
        return null;
    }

    function focusElementSafe(el) {
        if (!el || typeof el.focus !== 'function') return;
        try {
            el.focus({ preventScroll: true });
        } catch (_) {
            try {
                el.focus();
            } catch (__) {}
        }
    }

    function ensureGlobalListeners() {
        if (listenersBound || typeof document === 'undefined' || typeof document.addEventListener !== 'function') return;
        listenersBound = true;

        document.addEventListener('keydown', (e) => {
            if (activeStack.length === 0) return;
            const topEntry = activeStack[activeStack.length - 1];
            const modalEl = topEntry && topEntry.element;
            if (!modalEl) return;

            if (e.key === 'Escape') {
                if (topEntry.closeOnEscape === false) return;
                if (typeof topEntry.canClose === 'function' && !topEntry.canClose(e)) return;
                e.preventDefault();
                if (typeof e.stopImmediatePropagation === 'function') e.stopImmediatePropagation();
                else if (typeof e.stopPropagation === 'function') e.stopPropagation();

                if (typeof topEntry.onClose === 'function') {
                    topEntry.onClose();
                } else {
                    closeModal(modalEl);
                }
                return;
            }

            if (e.key === 'Tab') {
                const focusables = getFocusableElements(modalEl);
                if (focusables.length === 0) {
                    e.preventDefault();
                    if (!modalEl.hasAttribute('tabindex')) modalEl.setAttribute('tabindex', '-1');
                    focusElementSafe(modalEl);
                    return;
                }
                const first = focusables[0];
                const last = focusables[focusables.length - 1];
                const active = document.activeElement;
                const insideModal = active && typeof modalEl.contains === 'function' && modalEl.contains(active);

                if (e.shiftKey) {
                    if (!insideModal || active === first) {
                        e.preventDefault();
                        focusElementSafe(last);
                    }
                } else if (!insideModal || active === last) {
                    e.preventDefault();
                    focusElementSafe(first);
                }
            }
        }, true);
    }

    function openModal(modalEl, options = {}) {
        if (!modalEl) return null;
        ensureGlobalListeners();

        const existingIdx = activeStack.findIndex((entry) => entry.element === modalEl);
        let trigger = null;

        if (existingIdx !== -1) {
            trigger = activeStack[existingIdx].trigger;
            activeStack.splice(existingIdx, 1);
        } else {
            const candidateTrigger = options.trigger || (typeof document !== 'undefined' ? document.activeElement : null);
            if (
                candidateTrigger &&
                candidateTrigger !== modalEl &&
                (typeof modalEl.contains !== 'function' || !modalEl.contains(candidateTrigger))
            ) {
                trigger = candidateTrigger;
            }
        }

        if (typeof modalEl.setAttribute === 'function') {
            const role = options.role || (typeof modalEl.getAttribute === 'function' && modalEl.getAttribute('role')) || 'dialog';
            modalEl.setAttribute('role', role);
            modalEl.setAttribute('aria-modal', 'true');
            if (modalEl.hasAttribute && modalEl.hasAttribute('aria-hidden')) {
                modalEl.setAttribute('aria-hidden', 'false');
            }
            if (typeof modalEl.removeAttribute === 'function') {
                modalEl.removeAttribute('inert');
                modalEl.removeAttribute(INERT_MARKER_ATTR);
            }
        }

        const entry = {
            element: modalEl,
            trigger,
            onClose: typeof options.onClose === 'function' ? options.onClose : null,
            canClose: typeof options.canClose === 'function' ? options.canClose : null,
            closeOnEscape: options.closeOnEscape !== false
        };
        activeStack.push(entry);
        syncBackgroundInert();

        const applyInitialFocus = () => {
            if (!activeStack.some((item) => item.element === modalEl)) return;
            const target = resolveFocusTarget(modalEl, options.initialFocus);
            focusElementSafe(target);
        };

        const delay = typeof options.focusDelay === 'number' && options.focusDelay > 0 ? options.focusDelay : 0;
        if (delay > 0 && typeof setTimeout === 'function') {
            setTimeout(applyInitialFocus, delay);
        } else {
            applyInitialFocus();
        }

        return entry;
    }

    function closeModal(modalEl, options = {}) {
        if (!modalEl) return false;
        const idx = activeStack.findIndex((entry) => entry.element === modalEl);
        const entry = idx !== -1 ? activeStack.splice(idx, 1)[0] : null;

        if (options.setInertOnClose && typeof modalEl.setAttribute === 'function') {
            modalEl.setAttribute('aria-hidden', 'true');
            modalEl.setAttribute('inert', '');
        }

        syncBackgroundInert();

        if (options.restoreFocus !== false && entry && entry.trigger) {
            const trigger = entry.trigger;
            const canFocusTrigger =
                typeof trigger.focus === 'function' &&
                trigger.isConnected !== false &&
                !trigger.disabled &&
                (typeof document === 'undefined' || trigger === document.body || isElementVisible(trigger));

            if (canFocusTrigger) {
                focusElementSafe(trigger);
            }
        }

        return Boolean(entry);
    }

    function setHiddenInert(el, isHidden) {
        if (!el || typeof el.setAttribute !== 'function') return;
        el.setAttribute('aria-hidden', isHidden ? 'true' : 'false');
        if (isHidden) {
            el.setAttribute('inert', '');
        } else if (typeof el.removeAttribute === 'function') {
            el.removeAttribute('inert');
        }
    }

    function hasOpenModal() {
        return activeStack.length > 0;
    }

    function getOpenModal() {
        return activeStack.length > 0 ? activeStack[activeStack.length - 1].element : null;
    }

    function _resetForTests() {
        activeStack.length = 0;
        clearManagedInert();
    }

    return {
        openModal,
        closeModal,
        setHiddenInert,
        hasOpenModal,
        getOpenModal,
        getFocusableElements,
        _resetForTests
    };
}));
