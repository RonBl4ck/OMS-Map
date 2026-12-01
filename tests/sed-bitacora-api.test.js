const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

function createMockRes() {
    return {
        statusCode: 200,
        headers: {},
        body: '',
        setHeader(k, v) { this.headers[k] = v; },
        status(code) { this.statusCode = code; return this; },
        send(payload) { this.body = typeof payload === 'string' ? payload : JSON.stringify(payload); return this; },
        writeHead(code, h) { this.statusCode = code; if (h) Object.assign(this.headers, h); },
        end(payload) { if (payload) this.body = payload; return this; }
    };
}

test('api/sed-bitacora rechaza roles no admin con 403 en GET y POST', async () => {
    const handler = require('../api/sed-bitacora');
    const resGet = createMockRes();
    await handler({ method: 'GET', headers: { 'x-user-role': 'contratista' }, url: '/api/sed-bitacora' }, resGet);
    assert.equal(resGet.statusCode, 403);
    const bodyGet = JSON.parse(resGet.body);
    assert.equal(bodyGet.success, false);

    const resPost = createMockRes();
    await handler({ method: 'POST', headers: { 'x-user-role': 'contratista' }, body: { sed: '00010S', llave: 'L2' } }, resPost);
    assert.equal(resPost.statusCode, 403);
    const bodyPost = JSON.parse(resPost.body);
    assert.equal(bodyPost.success, false);
});

test('api/sed-bitacora valida SED obligatoria y al menos un dato técnico', async () => {
    const handler = require('../api/sed-bitacora');
    const resNoSed = createMockRes();
    await handler({ method: 'POST', headers: { 'x-user-role': 'admin' }, body: { llave: 'L1' } }, resNoSed);
    assert.equal(resNoSed.statusCode, 400);

    const resEmpty = createMockRes();
    await handler({ method: 'POST', headers: { 'x-user-role': 'admin' }, body: { sed: '00010S' } }, resEmpty);
    assert.equal(resEmpty.statusCode, 400);
});

test('api/sed-bitacora acumula registros en respaldo local sin sobreescribir anteriores y GET admin los devuelve', async () => {
    const handler = require('../api/sed-bitacora');
    const backupPath = path.join(process.cwd(), 'data_sed_bitacora.json');
    const hadBackup = fs.existsSync(backupPath);
    const originalContent = hadBackup ? fs.readFileSync(backupPath, 'utf-8') : null;

    try {
        if (fs.existsSync(backupPath)) fs.unlinkSync(backupPath);

        const res1 = createMockRes();
        await handler({
            method: 'POST',
            headers: { 'x-user-role': 'admin' },
            body: {
                sed: '00010S',
                alimentador: 'A-01',
                ticket: '2600111',
                llave: 'L2',
                tipoFalla: ['SECCIONADOR', 'FUSIBLE'],
                descripcion: 'Primera falla',
                scriptUrl: 'http://invalid-bitacora-test.local/exec'
            }
        }, res1);
        assert.equal(res1.statusCode, 200);
        const p1 = JSON.parse(res1.body);
        assert.equal(p1.success, true);
        assert.equal(p1.entry.sed, '00010S');
        assert.equal(p1.entry.llave, 'L2');
        assert.equal(p1.entry.tipoFalla, 'SECCIONADOR, FUSIBLE');
        assert.match(p1.entry.fecha, /^\d{4}-\d{2}-\d{2} \d{2}:\d{2}:\d{2}$/);

        const res2 = createMockRes();
        await handler({
            method: 'POST',
            headers: { 'x-user-role': 'admin' },
            body: {
                sed: '00010S',
                alimentador: 'A-01',
                ticket: '2600222',
                llave: 'L1',
                tipoFalla: ['RED MONTADA'],
                descripcion: 'Segunda falla',
                scriptUrl: 'http://invalid-bitacora-test.local/exec'
            }
        }, res2);
        assert.equal(res2.statusCode, 200);
        const p2 = JSON.parse(res2.body);
        assert.equal(p2.success, true);
        assert.equal(p2.entries.length, 2);

        // Verificar respaldo en disco
        const onDisk = JSON.parse(fs.readFileSync(backupPath, 'utf-8'));
        assert.equal(onDisk.length, 2);

        // GET admin completo
        const resGetAll = createMockRes();
        await handler({
            method: 'GET',
            headers: { 'x-user-role': 'admin' },
            url: '/api/sed-bitacora?scriptUrl=http://invalid-bitacora-test.local/exec'
        }, resGetAll);
        assert.equal(resGetAll.statusCode, 200);
        const pGetAll = JSON.parse(resGetAll.body);
        assert.equal(pGetAll.success, true);
        assert.equal(pGetAll.source, 'local');
        assert.equal(pGetAll.entries.length, 2);

        // GET admin filtrado por SED
        const resGetFiltered = createMockRes();
        await handler({
            method: 'GET',
            headers: { 'x-user-role': 'admin' },
            url: '/api/sed-bitacora?sed=sed%2000010s&scriptUrl=http://invalid-bitacora-test.local/exec'
        }, resGetFiltered);
        assert.equal(resGetFiltered.statusCode, 200);
        const pGetFiltered = JSON.parse(resGetFiltered.body);
        assert.equal(pGetFiltered.success, true);
        assert.equal(pGetFiltered.entries.length, 2);

        const resGetEmpty = createMockRes();
        await handler({
            method: 'GET',
            headers: { 'x-user-role': 'admin' },
            url: '/api/sed-bitacora?sed=99999X&scriptUrl=http://invalid-bitacora-test.local/exec'
        }, resGetEmpty);
        assert.equal(resGetEmpty.statusCode, 200);
        const pGetEmpty = JSON.parse(resGetEmpty.body);
        assert.equal(pGetEmpty.entries.length, 0);
    } finally {
        if (hadBackup) fs.writeFileSync(backupPath, originalContent, 'utf-8');
        else if (fs.existsSync(backupPath)) fs.unlinkSync(backupPath);
    }
});

test('api/config-data expone sheets_url_bitacora_sed solo para admin', async () => {
    const configDataHandler = require('../api/config-data');
    const prevEnv = process.env.SHEETS_URL_BITACORA_SED;
    process.env.SHEETS_URL_BITACORA_SED = 'https://docs.google.com/spreadsheets/d/test/pub?output=csv&gid=999';

    try {
        const resContractor = createMockRes();
        await configDataHandler({
            method: 'GET',
            url: '/api/config-data?role=contractor',
            query: { role: 'contractor' },
            headers: {}
        }, resContractor);
        const contractorData = JSON.parse(resContractor.body);
        assert.equal(contractorData.sheets_url_bitacora_sed, '');

        const resAdmin = createMockRes();
        await configDataHandler({
            method: 'GET',
            url: '/api/config-data?role=admin',
            query: { role: 'admin' },
            headers: {}
        }, resAdmin);
        const adminData = JSON.parse(resAdmin.body);
        assert.equal(adminData.sheets_url_bitacora_sed, 'https://docs.google.com/spreadsheets/d/test/pub?output=csv&gid=999');
    } finally {
        if (prevEnv === undefined) delete process.env.SHEETS_URL_BITACORA_SED;
        else process.env.SHEETS_URL_BITACORA_SED = prevEnv;
    }
});

test('api/sed-bitacora respeta entries vacío de Sheets y sincroniza el respaldo local sin devolver registros borrados', async () => {
    const handler = require('../api/sed-bitacora');
    const backupPath = path.join(process.cwd(), 'data_sed_bitacora.json');
    const hadBackup = fs.existsSync(backupPath);
    const originalContent = hadBackup ? fs.readFileSync(backupPath, 'utf-8') : null;
    const originalFetch = global.fetch;

    try {
        fs.writeFileSync(backupPath, JSON.stringify([
            {
                fecha: '2026-11-30 18:03:23',
                sed: '06353C',
                alimentador: 'I-09',
                ticket: '2600265002',
                llave: '1',
                tipoFalla: 'FUSIBLE',
                descripcion: 'ETRELECIDAD PEGRILOSA',
                usuario: 'PLUZ'
            }
        ], null, 2), 'utf-8');

        global.fetch = async () => ({
            ok: true,
            json: async () => ({ success: true, entries: [] })
        });

        const res = createMockRes();
        await handler({
            method: 'GET',
            headers: { 'x-user-role': 'admin' },
            url: '/api/sed-bitacora?scriptUrl=https://mock-sheets.local/exec'
        }, res);

        assert.equal(res.statusCode, 200);
        const body = JSON.parse(res.body);
        assert.equal(body.success, true);
        assert.equal(body.source, 'sheets');
        assert.deepEqual(body.entries, []);

        const syncedDisk = JSON.parse(fs.readFileSync(backupPath, 'utf-8'));
        assert.deepEqual(syncedDisk, []);
    } finally {
        global.fetch = originalFetch;
        if (hadBackup) fs.writeFileSync(backupPath, originalContent, 'utf-8');
        else if (fs.existsSync(backupPath)) fs.unlinkSync(backupPath);
    }
});
