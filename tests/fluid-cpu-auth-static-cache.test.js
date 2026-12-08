const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const root = path.resolve(__dirname, '..');

function createMockRes() {
    let statusCode = 200;
    let body = null;
    const headers = {};
    return {
        res: {
            setHeader(k, v) { headers[String(k).toLowerCase()] = v; },
            writeHead(code, extraHeaders) {
                statusCode = code;
                if (extraHeaders && typeof extraHeaders === 'object') {
                    for (const [k, v] of Object.entries(extraHeaders)) {
                        headers[String(k).toLowerCase()] = v;
                    }
                }
            },
            end(data) { body = data ? JSON.parse(data) : null; },
            status(code) {
                statusCode = code;
                return {
                    send(data) { body = typeof data === 'string' ? JSON.parse(data) : data; },
                    end(data) { body = data ? JSON.parse(data) : null; }
                };
            }
        },
        getStatus: () => statusCode,
        getBody: () => body,
        getHeaders: () => headers
    };
}

const SAMPLE_USERS_CSV = [
    'usuario,password,contratista,rol,estado',
    'PLUZ,pass-pluz,*,admin,activo',
    'COBRA,pass-cobra,COBRA,contractor,activo'
].join('\n');

test('1) get-users-admin?public=1 sets CDN Cache-Control and fetches Google Sheet once across 2 consecutive calls', async () => {
    const { invalidateUsersCache } = require('../api/_lib/users-cache');
    const getUsersAdminHandler = require('../api/get-users-admin');

    const prevSheetUrl = process.env.SHEETS_URL_USERS;
    const originalFetch = global.fetch;
    let fetchCount = 0;

    process.env.SHEETS_URL_USERS = 'https://docs.google.com/spreadsheets/d/e/test-users/pub?output=csv';
    invalidateUsersCache();

    global.fetch = async () => {
        fetchCount += 1;
        return {
            ok: true,
            status: 200,
            async text() { return SAMPLE_USERS_CSV; }
        };
    };

    try {
        const call1 = createMockRes();
        await getUsersAdminHandler({
            method: 'GET',
            url: '/api/get-users-admin?public=1',
            query: { public: '1' },
            headers: {}
        }, call1.res);

        assert.equal(call1.getStatus(), 200);
        assert.equal(call1.getBody().success, true);
        assert.equal(call1.getHeaders()['cache-control'], 'public, s-maxage=300, stale-while-revalidate=3600');
        assert.equal(call1.getBody().profiles.length, 2);

        const call2 = createMockRes();
        await getUsersAdminHandler({
            method: 'GET',
            url: '/api/get-users-admin?public=1',
            query: { public: '1' },
            headers: {}
        }, call2.res);

        assert.equal(call2.getStatus(), 200);
        assert.equal(call2.getBody().success, true);
        assert.equal(call2.getHeaders()['cache-control'], 'public, s-maxage=300, stale-while-revalidate=3600');
        assert.equal(fetchCount, 1, 'Second consecutive call should reuse cached users without re-fetching');
    } finally {
        invalidateUsersCache();
        global.fetch = originalFetch;
        if (prevSheetUrl === undefined) delete process.env.SHEETS_URL_USERS;
        else process.env.SHEETS_URL_USERS = prevSheetUrl;
    }
});

test('2) get-users-admin admin mode (POST with PIN) sets private no-store Cache-Control header', async () => {
    const { invalidateUsersCache } = require('../api/_lib/users-cache');
    const getUsersAdminHandler = require('../api/get-users-admin');

    const prevSheetUrl = process.env.SHEETS_URL_USERS;
    const originalFetch = global.fetch;
    const masterPin = process.env.CONFIG_MASTER_PASSWORD || process.env.PLUZ_CONFIG_PIN || 'PLUZ_2026_PLUZ';

    process.env.SHEETS_URL_USERS = 'https://docs.google.com/spreadsheets/d/e/test-users-admin/pub?output=csv';
    invalidateUsersCache();

    global.fetch = async () => ({
        ok: true,
        status: 200,
        async text() { return SAMPLE_USERS_CSV; }
    });

    try {
        const mock = createMockRes();
        await getUsersAdminHandler({
            method: 'POST',
            headers: {},
            body: { pin: masterPin }
        }, mock.res);

        assert.equal(mock.getStatus(), 200);
        assert.equal(mock.getBody().success, true);
        assert.ok(Array.isArray(mock.getBody().users));
        assert.equal(mock.getHeaders()['cache-control'], 'private, no-cache, no-store, must-revalidate');
    } finally {
        invalidateUsersCache();
        global.fetch = originalFetch;
        if (prevSheetUrl === undefined) delete process.env.SHEETS_URL_USERS;
        else process.env.SHEETS_URL_USERS = prevSheetUrl;
    }
});

test('3) login reuses cached users across 2 consecutive successful logins (1 fetch)', async () => {
    const { invalidateUsersCache } = require('../api/_lib/users-cache');
    const loginHandler = require('../api/login');

    const prevSheetUrl = process.env.SHEETS_URL_USERS;
    const originalFetch = global.fetch;
    let fetchCount = 0;

    process.env.SHEETS_URL_USERS = 'https://docs.google.com/spreadsheets/d/e/test-login-cache/pub?output=csv';
    invalidateUsersCache();

    global.fetch = async () => {
        fetchCount += 1;
        return {
            ok: true,
            status: 200,
            async text() { return SAMPLE_USERS_CSV; }
        };
    };

    try {
        const login1 = createMockRes();
        await loginHandler({
            method: 'POST',
            headers: {},
            body: { user: 'COBRA', password: 'pass-cobra' }
        }, login1.res);

        assert.equal(login1.getStatus(), 200);
        assert.equal(login1.getBody().success, true);
        assert.equal(login1.getBody().user, 'COBRA');

        const login2 = createMockRes();
        await loginHandler({
            method: 'POST',
            headers: {},
            body: { user: 'PLUZ', password: 'pass-pluz' }
        }, login2.res);

        assert.equal(login2.getStatus(), 200);
        assert.equal(login2.getBody().success, true);
        assert.equal(login2.getBody().user, 'PLUZ');
        assert.equal(fetchCount, 1, 'Two valid logins should only trigger 1 Sheets fetch');
    } finally {
        invalidateUsersCache();
        global.fetch = originalFetch;
        if (prevSheetUrl === undefined) delete process.env.SHEETS_URL_USERS;
        else process.env.SHEETS_URL_USERS = prevSheetUrl;
    }
});

test('4) login cache-miss-on-auth-failure refreshes cache on mismatch and succeeds with new password', async () => {
    const { invalidateUsersCache } = require('../api/_lib/users-cache');
    const loginHandler = require('../api/login');

    const prevSheetUrl = process.env.SHEETS_URL_USERS;
    const originalFetch = global.fetch;
    let fetchCount = 0;

    process.env.SHEETS_URL_USERS = 'https://docs.google.com/spreadsheets/d/e/test-login-refresh/pub?output=csv';
    invalidateUsersCache();

    const UPDATED_USERS_CSV = [
        'usuario,password,contratista,rol,estado',
        'PLUZ,pass-pluz,*,admin,activo',
        'COBRA,new-pass-cobra,COBRA,contractor,activo'
    ].join('\n');

    global.fetch = async () => {
        fetchCount += 1;
        return {
            ok: true,
            status: 200,
            async text() {
                return fetchCount === 1 ? SAMPLE_USERS_CSV : UPDATED_USERS_CSV;
            }
        };
    };

    try {
        // Prime cache with old password
        const initialLogin = createMockRes();
        await loginHandler({
            method: 'POST',
            headers: {},
            body: { user: 'COBRA', password: 'pass-cobra' }
        }, initialLogin.res);

        assert.equal(initialLogin.getStatus(), 200);
        assert.equal(fetchCount, 1);

        // Now login with updated password while cache still holds old password
        const refreshedLogin = createMockRes();
        await loginHandler({
            method: 'POST',
            headers: {},
            body: { user: 'COBRA', password: 'new-pass-cobra' }
        }, refreshedLogin.res);

        assert.equal(refreshedLogin.getStatus(), 200, 'Login should succeed after automatic forceRefresh on cache mismatch');
        assert.equal(refreshedLogin.getBody().success, true);
        assert.equal(refreshedLogin.getBody().user, 'COBRA');
        assert.equal(fetchCount, 2, 'Should have triggered a second fetch to refresh cache');
    } finally {
        invalidateUsersCache();
        global.fetch = originalFetch;
        if (prevSheetUrl === undefined) delete process.env.SHEETS_URL_USERS;
        else process.env.SHEETS_URL_USERS = prevSheetUrl;
    }
});

test('5) update-users invalidates users cache so subsequent read fetches fresh data', async () => {
    const { invalidateUsersCache } = require('../api/_lib/users-cache');
    const getUsersAdminHandler = require('../api/get-users-admin');
    const updateUsersHandler = require('../api/update-users');

    const prevSheetUrl = process.env.SHEETS_URL_USERS;
    const originalFetch = global.fetch;
    const configPath = path.join(root, 'config.json');
    const hadConfig = fs.existsSync(configPath);
    const originalConfig = hadConfig ? fs.readFileSync(configPath, 'utf8') : null;
    const masterPin = process.env.CONFIG_MASTER_PASSWORD || process.env.PLUZ_CONFIG_PIN || 'PLUZ_2026_PLUZ';

    let sheetFetchCount = 0;
    process.env.SHEETS_URL_USERS = 'https://docs.google.com/spreadsheets/d/e/test-update-invalidate/pub?output=csv';
    invalidateUsersCache();

    global.fetch = async (url, opts) => {
        if (opts && opts.method === 'POST') {
            return {
                ok: true,
                status: 200,
                async text() { return JSON.stringify({ success: true }); }
            };
        }
        sheetFetchCount += 1;
        return {
            ok: true,
            status: 200,
            async text() { return SAMPLE_USERS_CSV; }
        };
    };

    try {
        // 1. Prime cache
        const read1 = createMockRes();
        await getUsersAdminHandler({
            method: 'GET',
            url: '/api/get-users-admin?public=1',
            query: { public: '1' },
            headers: {}
        }, read1.res);
        assert.equal(read1.getStatus(), 200);
        assert.equal(sheetFetchCount, 1);

        // 2. Call update-users
        const updateRes = createMockRes();
        await updateUsersHandler({
            method: 'POST',
            headers: {},
            body: {
                pin: masterPin,
                users: [
                    { user: 'PLUZ', password: 'new-password', role: 'admin', contractor: '*' }
                ]
            }
        }, updateRes.res);
        assert.equal(updateRes.getStatus(), 200);
        assert.equal(updateRes.getBody().success, true);

        // 3. Read again -> cache was invalidated, so fetch count must increment to 2
        const read2 = createMockRes();
        await getUsersAdminHandler({
            method: 'GET',
            url: '/api/get-users-admin?public=1',
            query: { public: '1' },
            headers: {}
        }, read2.res);
        assert.equal(read2.getStatus(), 200);
        assert.equal(sheetFetchCount, 2, 'update-users must invalidate users cache');
    } finally {
        invalidateUsersCache();
        global.fetch = originalFetch;
        if (prevSheetUrl === undefined) delete process.env.SHEETS_URL_USERS;
        else process.env.SHEETS_URL_USERS = prevSheetUrl;
        if (hadConfig) {
            fs.writeFileSync(configPath, originalConfig, 'utf8');
        } else if (fs.existsSync(configPath)) {
            fs.unlinkSync(configPath);
        }
    }
});

test('6) sed-layers caches GET (1 fetch for 2 calls), bypasses on ?force=1, and invalidates on POST', async () => {
    const sedLayersHandler = require('../api/sed-layers');
    const localBackupPath = path.join(root, 'data_sed_layers.json');
    const hadLocalBackup = fs.existsSync(localBackupPath);
    const prevLocalContent = hadLocalBackup ? fs.readFileSync(localBackupPath, 'utf8') : null;
    const originalFetch = global.fetch;

    let getFetchCount = 0;
    let postFetchCount = 0;
    let currentLayers = [
        { name: 'DAN', seds: ['03033A', '04512B'], usuario: 'PLUZ' }
    ];

    global.fetch = async (_url, opts) => {
        const parsedBody = opts && opts.body ? JSON.parse(opts.body) : {};
        if (parsedBody.action === 'get_sed_layers') {
            getFetchCount += 1;
            return {
                ok: true,
                status: 200,
                async json() { return { success: true, layers: currentLayers }; }
            };
        }
        postFetchCount += 1;
        return {
            ok: true,
            status: 200,
            async json() { return { success: true, message: 'Saved' }; }
        };
    };

    try {
        assert.equal(typeof sedLayersHandler._clearSedLayersCache, 'function', 'sed-layers must export _clearSedLayersCache');
        sedLayersHandler._clearSedLayersCache();

        // 1. First GET -> hits GAS
        const get1 = createMockRes();
        await sedLayersHandler({
            method: 'GET',
            url: '/api/sed-layers',
            headers: { 'x-user-role': 'admin' }
        }, get1.res);
        assert.equal(get1.getStatus(), 200);
        assert.equal(get1.getBody().layers.length, 1);
        assert.equal(getFetchCount, 1);

        // 2. Second GET -> served from cache (no extra GAS fetch)
        const get2 = createMockRes();
        await sedLayersHandler({
            method: 'GET',
            url: '/api/sed-layers',
            headers: { 'x-user-role': 'admin' }
        }, get2.res);
        assert.equal(get2.getStatus(), 200);
        assert.equal(get2.getBody().layers.length, 1);
        assert.equal(getFetchCount, 1, 'Second GET should reuse in-memory cache');

        // 3. GET with ?force=1 -> bypasses cache and hits GAS
        currentLayers = [
            { name: 'DAN', seds: ['03033A', '04512B'], usuario: 'PLUZ' },
            { name: 'NORTE', seds: ['09999X'], usuario: 'PLUZ' }
        ];
        const getForced = createMockRes();
        await sedLayersHandler({
            method: 'GET',
            url: '/api/sed-layers?force=1',
            query: { force: '1' },
            headers: { 'x-user-role': 'admin' }
        }, getForced.res);
        assert.equal(getForced.getStatus(), 200);
        assert.equal(getForced.getBody().layers.length, 2);
        assert.equal(getFetchCount, 2, '?force=1 should bypass cache');

        // 4. POST saves layers and invalidates cache
        const postRes = createMockRes();
        await sedLayersHandler({
            method: 'POST',
            headers: { 'x-user-role': 'admin' },
            body: {
                role: 'admin',
                layers: [{ name: 'SUR', seds: ['07777Y'] }]
            }
        }, postRes.res);
        assert.equal(postRes.getStatus(), 200);
        assert.equal(postFetchCount, 1);

        // 5. Subsequent GET must hit GAS again because POST invalidated cache
        currentLayers = [{ name: 'SUR', seds: ['07777Y'], usuario: 'PLUZ' }];
        const getAfterPost = createMockRes();
        await sedLayersHandler({
            method: 'GET',
            url: '/api/sed-layers',
            headers: { 'x-user-role': 'admin' }
        }, getAfterPost.res);
        assert.equal(getAfterPost.getStatus(), 200);
        assert.equal(getAfterPost.getBody().layers[0].name, 'SUR');
        assert.equal(getFetchCount, 3, 'GET after POST should fetch fresh data from GAS');
    } finally {
        if (typeof sedLayersHandler._clearSedLayersCache === 'function') {
            sedLayersHandler._clearSedLayersCache();
        }
        global.fetch = originalFetch;
        if (hadLocalBackup) {
            fs.writeFileSync(localBackupPath, prevLocalContent, 'utf8');
        } else if (fs.existsSync(localBackupPath)) {
            fs.unlinkSync(localBackupPath);
        }
    }
});
