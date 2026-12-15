const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const districtAlertsHandler = require('../api/district-alerts.js');
const DistrictAlertsService = require('../assets/js/services/districtAlertsService.js');
const { createAuthToken } = require('../api/_lib/auth-token.js');

const BACKUP_FILE_PATH = path.join(process.cwd(), 'data_district_alerts.json');

function createMockRes() {
    const res = {
        statusCode: 200,
        headers: {},
        body: '',
        setHeader(k, v) { this.headers[k] = v; },
        status(code) { this.statusCode = code; return this; },
        send(payload) { this.body = payload; return this; },
        writeHead(code, hdrs) { this.statusCode = code; Object.assign(this.headers, hdrs || {}); },
        end(payload) { this.body = payload || ''; return this; }
    };
    return res;
}

function createMemoryStorage() {
    const map = new Map();
    return {
        getItem(k) { return map.has(k) ? map.get(k) : null; },
        setItem(k, v) { map.set(k, String(v)); },
        removeItem(k) { map.delete(k); }
    };
}

let hadOriginalBackup = false;
let originalBackupContent = null;

test.before(() => {
    if (fs.existsSync(BACKUP_FILE_PATH)) {
        hadOriginalBackup = true;
        originalBackupContent = fs.readFileSync(BACKUP_FILE_PATH, 'utf-8');
    }
});

test.after(() => {
    districtAlertsHandler._clearDistrictAlertsCache();
    if (hadOriginalBackup) {
        fs.writeFileSync(BACKUP_FILE_PATH, originalBackupContent, 'utf-8');
    } else if (fs.existsSync(BACKUP_FILE_PATH)) {
        fs.unlinkSync(BACKUP_FILE_PATH);
    }
});

test('api/district-alerts bloquea con 403 a roles no admin (contractor y oca)', async () => {
    for (const role of ['contractor', 'oca']) {
        const token = createAuthToken({ user: `USR_${role}`, role, contractor: 'COBRA' });
        const req = {
            method: 'GET',
            url: '/api/district-alerts',
            headers: { authorization: `Bearer ${token}` }
        };
        const res = createMockRes();
        await districtAlertsHandler(req, res);
        assert.equal(res.statusCode, 403);
        const parsed = JSON.parse(res.body);
        assert.equal(parsed.success, false);
    }
});

test('api/district-alerts exige PIN maestro en POST (401 si falta o es incorrecto)', async () => {
    const adminToken = createAuthToken({ user: 'PLUZ', role: 'admin', contractor: '*' });
    const req = {
        method: 'POST',
        url: '/api/district-alerts',
        headers: {
            authorization: `Bearer ${adminToken}`,
            'x-config-pin': 'CLAVE_INCORRECTA'
        },
        body: { districts: ['RIMAC', 'LIMA'] }
    };
    const res = createMockRes();
    await districtAlertsHandler(req, res);
    assert.equal(res.statusCode, 401);
    const parsed = JSON.parse(res.body);
    assert.equal(parsed.success, false);
});

test('api/district-alerts guarda con PIN maestro, normaliza/deduplica y permite lectura GET', async () => {
    districtAlertsHandler._clearDistrictAlertsCache();
    const adminToken = createAuthToken({ user: 'PLUZ', role: 'admin', contractor: '*' });
    const pin = process.env.CONFIG_MASTER_PASSWORD || process.env.PLUZ_CONFIG_PIN || 'PLUZ_2026_PLUZ';

    const originalFetch = global.fetch;
    global.fetch = async () => ({
        ok: true,
        json: async () => ({ success: true, districts: ['RÍMAC', 'LIMA'] })
    });

    try {
        const postReq = {
            method: 'POST',
            url: '/api/district-alerts',
            headers: {
                authorization: `Bearer ${adminToken}`,
                'x-config-pin': pin
            },
            body: { districts: ['rímac', 'RIMAC', 'Lima', '  ', 'N/A'], pin }
        };
        const postRes = createMockRes();
        await districtAlertsHandler(postReq, postRes);
        assert.equal(postRes.statusCode, 200);
        const postParsed = JSON.parse(postRes.body);
        assert.equal(postParsed.success, true);
        assert.deepEqual(postParsed.districts, ['RÍMAC', 'LIMA']);

        const getReq = {
            method: 'GET',
            url: '/api/district-alerts',
            headers: { authorization: `Bearer ${adminToken}` }
        };
        const getRes = createMockRes();
        await districtAlertsHandler(getReq, getRes);
        assert.equal(getRes.statusCode, 200);
        const getParsed = JSON.parse(getRes.body);
        assert.equal(getParsed.success, true);
        assert.deepEqual(getParsed.districts, ['RÍMAC', 'LIMA']);
    } finally {
        global.fetch = originalFetch;
    }
});

test('DistrictAlertsService genera 1 alerta por distrito con ES_NUEVO_CORTE=SI, normaliza tildes y maneja singular/plural', () => {
    const records = [
        {
            Ticket: '2600285496',
            Distrito2: 'Rímac',
            ES_NUEVO_CORTE: 'SI',
            FECHA_ACTUALIZACION_ANTERIOR: '15/12/2026 15:05:43',
            FECHA_ACTUALIZACION_SISTEMA: '15/12/2026 15:08:33'
        },
        {
            Ticket: '2600285497',
            Distrito2: 'LIMA',
            ES_NUEVO_CORTE: 'SI',
            FECHA_ACTUALIZACION_ANTERIOR: '15/12/2026 15:05:43',
            FECHA_ACTUALIZACION_SISTEMA: '15/12/2026 15:08:33'
        },
        {
            Ticket: '2600285498',
            Distrito2: 'LIMA',
            ES_NUEVO_CORTE: 'SI',
            FECHA_ACTUALIZACION_ANTERIOR: '15/12/2026 15:05:43',
            FECHA_ACTUALIZACION_SISTEMA: '15/12/2026 15:08:33'
        },
        {
            Ticket: '2600285499',
            Distrito2: 'LIMA',
            ES_NUEVO_CORTE: 'NO',
            FECHA_ACTUALIZACION_ANTERIOR: '15/12/2026 15:05:43',
            FECHA_ACTUALIZACION_SISTEMA: '15/12/2026 15:08:33'
        },
        {
            Ticket: '2600285500',
            Distrito2: 'LA PERLA',
            ES_NUEVO_CORTE: 'SI',
            FECHA_ACTUALIZACION_ANTERIOR: '15/12/2026 15:05:43',
            FECHA_ACTUALIZACION_SISTEMA: '15/12/2026 15:08:33'
        }
    ];

    const alerts = DistrictAlertsService.buildDistrictAlerts(records, ['RIMAC', 'LIMA', 'COMAS']);
    assert.equal(alerts.length, 2);

    assert.equal(alerts[0].districtLabel, 'RIMAC');
    assert.equal(alerts[0].count, 1);
    assert.equal(alerts[0].message, 'Desde las 15:05 hasta las 15:08, apareció 1 pendiente en RIMAC');

    assert.equal(alerts[1].districtLabel, 'LIMA');
    assert.equal(alerts[1].count, 2);
    assert.equal(alerts[1].message, 'Desde las 15:05 hasta las 15:08, aparecieron 2 pendientes en LIMA');
});

test('DistrictAlertsService descarta pop-ups en memoria por distrito y vuelve a mostrarlos tras recarga o cambio de corte', () => {
    DistrictAlertsService.resetSessionDismissals();
    const cut1 = '15/12/2026 15:08:33';
    const cut2 = '15/12/2026 15:20:00';

    DistrictAlertsService.dismissDistrictForCut(cut1, 'RIMAC');

    const dismissedCut1 = DistrictAlertsService.getDismissedDistrictsForCut(cut1);
    assert.equal(dismissedCut1.has('RIMAC'), true);
    assert.equal(dismissedCut1.has('LIMA'), false);

    // Al cambiar el corte se reactivan todos
    const dismissedCut2 = DistrictAlertsService.getDismissedDistrictsForCut(cut2);
    assert.equal(dismissedCut2.size, 0);

    // Al recargar la página (reset de memoria), vuelve a mostrarse incluso en el mismo corte
    DistrictAlertsService.resetSessionDismissals();
    assert.equal(DistrictAlertsService.getDismissedDistrictsForCut(cut1).size, 0);
});

test('Contrato en Apps Script, index.html y 10-map.js presente', () => {
    const gas = fs.readFileSync(path.join(process.cwd(), 'scripts', 'google-apps-script-accesos.gs'), 'utf-8');
    assert.match(gas, /save_district_alerts/);
    assert.match(gas, /get_district_alerts/);
    assert.match(gas, /ALERTAS_DISTRITOS/);
    assert.match(gas, /readDistrictAlertsFromSheet/);

    const html = fs.readFileSync(path.join(process.cwd(), 'index.html'), 'utf-8');
    assert.match(html, /id="districtAlertsAdminCard"/);
    assert.match(html, /id="btnSaveDistrictAlertsConfig"/);
    assert.match(html, /id="districtAlertsCheckboxGrid"/);

    const mapJs = fs.readFileSync(path.join(process.cwd(), 'assets', 'js', '10-map.js'), 'utf-8');
    assert.match(mapJs, /FECHA_ACTUALIZACION_ANTERIOR/);
    assert.match(mapJs, /ES_NUEVO_CORTE/);
    assert.match(mapJs, /DistrictAlertsService\.evaluateAndRenderAlerts/);
    assert.match(mapJs, /focusMapOnDistrictNewTickets/);
    assert.equal((mapJs.match(/function focusMapOnDistrictNewTickets/g) || []).length, 1);
    assert.match(mapJs, /MapManager\.getMap/);
    assert.match(mapJs, /focusTicketInMap/);

    const mapCss = fs.readFileSync(path.join(process.cwd(), 'assets', 'css', '20-map-leaflet.css'), 'utf-8');
    assert.match(mapCss, /\.district-alerts-stack\s*\{[^}]*left:\s*24px;/);
});
