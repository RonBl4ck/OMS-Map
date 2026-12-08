// api/_lib/users-cache.js
// Cache en memoria por sheetUrl para usuarios de Google Sheets (reduce latencia y CPU en Vercel Fluid)

const USERS_CACHE_TTL_MS = 3 * 60 * 1000; // 3 minutos
const usersCache = new Map(); // sheetUrl -> { users, fetchedAt }

async function getCachedUsers({ sheetUrl, parseUsersCsv, forceRefresh = false } = {}) {
    if (!sheetUrl) {
        return { users: [], fromCache: false };
    }

    const now = Date.now();
    if (!forceRefresh) {
        const cached = usersCache.get(sheetUrl);
        if (cached && Array.isArray(cached.users) && cached.users.length > 0 && (now - cached.fetchedAt) < USERS_CACHE_TTL_MS) {
            return { users: cached.users, fromCache: true };
        }
    }

    let users = [];
    try {
        const fetchUrl = `${sheetUrl}${sheetUrl.includes('?') ? '&' : '?'}_t=${Date.now()}`;
        const response = await fetch(fetchUrl);
        if (response && response.ok) {
            const csvText = await response.text();
            users = typeof parseUsersCsv === 'function' ? parseUsersCsv(csvText) : [];
            if (Array.isArray(users) && users.length > 0) {
                usersCache.set(sheetUrl, { users, fetchedAt: Date.now() });
            }
        }
    } catch (err) {
        console.error("Error consultando Google Sheet de Usuarios:", err);
    }

    return { users, fromCache: false };
}

function invalidateUsersCache() {
    usersCache.clear();
}

module.exports = {
    USERS_CACHE_TTL_MS,
    getCachedUsers,
    invalidateUsersCache
};
