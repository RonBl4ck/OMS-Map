// api/_lib/local-config.js
// Cache en memoria para config.json keyed por ruta + mtimeMs (evita fs.readFileSync/JSON.parse repetidos)

const fs = require('fs');
const path = require('path');

const MISSING_CHECK_TTL_MS = 30 * 1000;
let cachedEntry = null; // { configPath, mtimeMs, data, checkedAt }

function readLocalConfig({ forceReload = false } = {}) {
    const configPath = path.join(process.cwd(), 'config.json');
    const now = Date.now();

    if (!forceReload && cachedEntry && cachedEntry.configPath === configPath) {
        if (cachedEntry.data === null && (now - cachedEntry.checkedAt) < MISSING_CHECK_TTL_MS) {
            return null;
        }
        try {
            const stat = fs.statSync(configPath);
            if (cachedEntry.data !== null && cachedEntry.mtimeMs === stat.mtimeMs) {
                return cachedEntry.data;
            }
            const parsed = JSON.parse(fs.readFileSync(configPath, 'utf-8'));
            cachedEntry = { configPath, mtimeMs: stat.mtimeMs, data: parsed, checkedAt: now };
            return parsed;
        } catch (_) {
            cachedEntry = { configPath, mtimeMs: 0, data: null, checkedAt: now };
            return null;
        }
    }

    try {
        const stat = fs.statSync(configPath);
        const parsed = JSON.parse(fs.readFileSync(configPath, 'utf-8'));
        cachedEntry = { configPath, mtimeMs: stat.mtimeMs, data: parsed, checkedAt: now };
        return parsed;
    } catch (_) {
        cachedEntry = { configPath, mtimeMs: 0, data: null, checkedAt: now };
        return null;
    }
}

function _clearLocalConfigCache() {
    cachedEntry = null;
}

module.exports = {
    readLocalConfig,
    _clearLocalConfigCache
};
