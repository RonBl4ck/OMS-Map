// api/_lib/upstream-fetch.js
// Utilidades compartidas para reducir Active CPU y evitar timeouts de 300s en Vercel Fluid Compute:
// 1. fetchUpstream: aplica AbortController con timeout explícito para evitar funciones colgadas esperando a GAS/Sheets.
// 2. coalesceInFlight: deduplica peticiones concurrentes idénticas (singleflight) evitando estampidas de caché.

const inFlightTasks = new Map();

async function fetchUpstream(url, options = {}, timeoutMs = 15000) {
    const fetchFn = typeof global.fetch === 'function' ? global.fetch : fetch;
    if (!timeoutMs || timeoutMs <= 0 || typeof AbortController === 'undefined') {
        return fetchFn(url, options);
    }

    const controller = new AbortController();
    let timedOut = false;
    const timer = setTimeout(() => {
        timedOut = true;
        controller.abort();
    }, timeoutMs);
    if (timer && typeof timer.unref === 'function') {
        timer.unref();
    }

    try {
        const mergedOptions = options && options.signal
            ? options
            : Object.assign({}, options, { signal: controller.signal });
        return await fetchFn(url, mergedOptions);
    } catch (err) {
        if (timedOut || (err && err.name === 'AbortError')) {
            const timeoutErr = new Error(`Upstream timeout after ${timeoutMs}ms`);
            timeoutErr.name = 'UpstreamTimeoutError';
            timeoutErr.code = 'UPSTREAM_TIMEOUT';
            throw timeoutErr;
        }
        throw err;
    } finally {
        clearTimeout(timer);
    }
}

function coalesceInFlight(key, taskFn) {
    if (!key) return Promise.resolve().then(taskFn);
    const existing = inFlightTasks.get(key);
    if (existing) {
        return existing;
    }
    const promise = Promise.resolve()
        .then(taskFn)
        .finally(() => {
            if (inFlightTasks.get(key) === promise) {
                inFlightTasks.delete(key);
            }
        });
    inFlightTasks.set(key, promise);
    return promise;
}

function _clearInFlightTasks() {
    inFlightTasks.clear();
}

module.exports = {
    fetchUpstream,
    coalesceInFlight,
    _clearInFlightTasks
};
