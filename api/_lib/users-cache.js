// api/_lib/users-cache.js
// Cache en memoria por sheetUrl para usuarios de Google Sheets con deduplicación in-flight y timeout

const { fetchUpstream, coalesceInFlight } = require('./upstream-fetch');

const USERS_CACHE_TTL_MS = 15 * 60 * 1000; // 15 minutos
const usersCache = new Map(); // sheetUrl -> { users, fetchedAt }

async function getCachedUsers({ sheetUrl, parseUsersCsv, forceRefresh = false } = {}) {
    if (!sheetUrl) {
        return { users: [], fromCache: false };
    }

    const now = Date.now();
    const existing = usersCache.get(sheetUrl);
    if (!forceRefresh && existing && Array.isArray(existing.users) && existing.users.length > 0 && (now - existing.fetchedAt) < USERS_CACHE_TTL_MS) {
        return { users: existing.users, fromCache: true };
    }

    const flightKey = `users:${sheetUrl}:${forceRefresh ? 'force' : 'normal'}`;
    return coalesceInFlight(flightKey, async () => {
        if (!forceRefresh) {
            const latest = usersCache.get(sheetUrl);
            if (latest && Array.isArray(latest.users) && latest.users.length > 0 && (Date.now() - latest.fetchedAt) < USERS_CACHE_TTL_MS) {
                return { users: latest.users, fromCache: true };
            }
        }

        let users = [];
        try {
            const fetchUrl = `${sheetUrl}${sheetUrl.includes('?') ? '&' : '?'}_t=${Date.now()}`;
            const response = await fetchUpstream(fetchUrl, {}, 10000);
            if (response && response.ok) {
                const csvText = await response.text();
                users = typeof parseUsersCsv === 'function' ? parseUsersCsv(csvText) : [];
                if (Array.isArray(users) && users.length > 0) {
                    usersCache.set(sheetUrl, { users, fetchedAt: Date.now() });
                }
            }
        } catch (err) {
            console.error("Error consultando Google Sheet de Usuarios:", err);
            if (existing && Array.isArray(existing.users) && existing.users.length > 0) {
                return { users: existing.users, fromCache: true };
            }
        }

        return { users, fromCache: false };
    });
}

function invalidateUsersCache() {
    usersCache.clear();
}

module.exports = {
    USERS_CACHE_TTL_MS,
    getCachedUsers,
    invalidateUsersCache
};
