const test = require('node:test');
const assert = require('node:assert/strict');
const path = require('node:path');

const ROOT = path.resolve(__dirname, '..');
const svc = require(path.join(ROOT, 'assets', 'js', 'services', 'contractorSupervisionService.js'));
const viewMod = require(path.join(ROOT, 'assets', 'js', '46-contratista-view.js'));
const apiHandler = require(path.join(ROOT, 'api', 'update-contractor-status.js'));
const { createAuthToken } = require(path.join(ROOT, 'api', '_lib', 'auth-token.js'));

function createMockSessionStorage(initial = {}) {
    const data = Object.assign({}, initial);
    return {
        getItem: (k) => (Object.prototype.hasOwnProperty.call(data, k) ? data[k] : null),
        setItem: (k, v) => { data[k] = String(v); },
        removeItem: (k) => { delete data[k]; },
        clear: () => { Object.keys(data).forEach(k => delete data[k]); }
    };
}

function createMockRes() {
    let statusCode = 200;
    let rawBody = null;
    const headers = {};
    return {
        setHeader(k, v) { headers[k.toLowerCase()] = v; },
        writeHead(code, h) {
            statusCode = code;
            if (h) Object.assign(headers, h);
        },
        end(data) { rawBody = data; },
        status(code) {
            statusCode = code;
            return {
                send(data) { rawBody = data; },
                end(data) { rawBody = data; }
            };
        },
        getStatus() { return statusCode; },
        getJson() { return rawBody ? JSON.parse(rawBody) : null; }
    };
}

test('1. validateContractorClosureFields rejects future dates (2027-12-04 14:21) and accepts past/present dates', () => {
    const fixedNowMs = new Date(2026, 11, 5, 10, 0, 0).getTime();

    const futureRes = svc.validateContractorClosureFields({
        estado: 'EJECUTADO',
        tecnico: 'JUAN PEREZ',
        codigo: 'FUS-10',
        horaInicio: '2026-12-04 10:00',
        horaRestauracion: '2027-12-04 14:21',
        descargo: 'Normalizado'
    }, { nowMs: fixedNowMs });

    assert.equal(futureRes.valid, false);
    assert.equal(futureRes.invalidField, 'horaRestauracion');
    assert.equal(futureRes.message, 'La hora de restauración no puede ser una fecha futura.');

    // Also rejects future date even when requireAllFields is false (normal Save)
    const futureNonCloseRes = svc.validateContractorClosureFields({
        estado: 'EN EJECUCION',
        horaRestauracion: '2027-12-04 14:21'
    }, { requireAllFields: false, nowMs: fixedNowMs });
    assert.equal(futureNonCloseRes.valid, false);
    assert.equal(futureNonCloseRes.invalidField, 'horaRestauracion');

    // Accepts past date
    const pastRes = svc.validateContractorClosureFields({
        estado: 'EJECUTADO',
        tecnico: 'JUAN PEREZ',
        codigo: 'FUS-10',
        horaInicio: '2026-12-04 10:00',
        horaRestauracion: '2026-12-04 14:21',
        descargo: 'Normalizado'
    }, { nowMs: fixedNowMs });
    assert.deepEqual(pastRes, { valid: true });

    // Accepts present date within +2h clock tolerance
    const presentRes = svc.validateContractorClosureFields({
        estado: 'C. CAMPO',
        tecnico: 'JUAN PEREZ',
        codigo: 'FUS-10',
        horaInicio: '2026-12-05 08:00',
        horaRestauracion: '2026-12-05 11:30',
        descargo: 'Normalizado'
    }, { nowMs: fixedNowMs });
    assert.deepEqual(presentRes, { valid: true });
});

test('2. api/update-contractor-status rejects future horaRestauracion (2027-12-04 14:21) with 400', async () => {
    const alfacoToken = createAuthToken({ user: 'sup_alfaco', role: 'contractor', contractor: 'ALFACO' });
    const prevEnabled = process.env.CONTRACTOR_SUPERVISION_ENABLED;
    const prevVercel = process.env.VERCEL;
    process.env.CONTRACTOR_SUPERVISION_ENABLED = 'ALFACO';
    process.env.VERCEL = '1';

    try {
        const res = createMockRes();
        await apiHandler({
            method: 'POST',
            headers: { authorization: `Bearer ${alfacoToken}` },
            body: {
                closeOms: true,
                ticket: '2699001',
                estado: 'EJECUTADO',
                tecnico: 'CARLOS RUIZ',
                codigo: 'C-101',
                horaInicio: '2026-12-04 10:00',
                horaRestauracion: '2027-12-04 14:21',
                descargo: 'Normalizado'
            }
        }, res);

        assert.equal(res.getStatus(), 400);
        assert.equal(res.getJson().success, false);
        assert.equal(res.getJson().message, 'La hora de restauración no puede ser una fecha futura.');
    } finally {
        if (prevEnabled === undefined) delete process.env.CONTRACTOR_SUPERVISION_ENABLED;
        else process.env.CONTRACTOR_SUPERVISION_ENABLED = prevEnabled;
        if (prevVercel === undefined) delete process.env.VERCEL;
        else process.env.VERCEL = prevVercel;
    }
});

test('3. renderContractorTableCellHtml shows ⏳ Falta Cerrar OMS badge when EJECUTADO + closedOms: false and hides it when closedOms: true', () => {
    const prevStorage = globalThis.sessionStorage;
    const prevActive = globalThis.CONTRACTOR_SUPERVISION_ACTIVE;
    const prevEnabled = globalThis.CONTRACTOR_SUPERVISION_ENABLED;
    const prevMap = globalThis.contractorRecordsMap;
    const prevWin = globalThis.window;

    try {
        globalThis.sessionStorage = createMockSessionStorage({
            oms_user_role: 'contractor',
            oms_assigned_contractor: 'ALFACO'
        });
        globalThis.CONTRACTOR_SUPERVISION_ACTIVE = true;
        globalThis.CONTRACTOR_SUPERVISION_ENABLED = ['ALFACO'];
        globalThis.contractorRecordsMap = new Map();
        globalThis.window = globalThis;

        svc.addContractorLogOptimistic({
            ticket: 'TK-PENDING-OMS',
            empresa: 'ALFACO',
            estado: 'EJECUTADO',
            tecnico: 'MARIO RUIZ',
            closedOms: false
        });

        const pendingHtml = svc.renderContractorTableCellHtml({ ticket: 'TK-PENDING-OMS' });
        assert.ok(pendingHtml.includes('contr-pending-oms-badge'), 'Should include contr-pending-oms-badge class');
        assert.ok(pendingHtml.includes('⏳ Falta Cerrar OMS'), 'Should show ⏳ Falta Cerrar OMS text');

        svc.addContractorLogOptimistic({
            ticket: 'TK-CLOSED-OMS',
            empresa: 'ALFACO',
            estado: 'EJECUTADO',
            tecnico: 'MARIO RUIZ',
            closedOms: true
        });

        const closedHtml = svc.renderContractorTableCellHtml({ ticket: 'TK-CLOSED-OMS' });
        assert.ok(!closedHtml.includes('contr-pending-oms-badge'), 'Should hide pending badge when closedOms: true');
        assert.ok(!closedHtml.includes('⏳ Falta Cerrar OMS'), 'Should not render ⏳ Falta Cerrar OMS when closedOms: true');
    } finally {
        globalThis.sessionStorage = prevStorage;
        globalThis.CONTRACTOR_SUPERVISION_ACTIVE = prevActive;
        globalThis.CONTRACTOR_SUPERVISION_ENABLED = prevEnabled;
        globalThis.contractorRecordsMap = prevMap;
        globalThis.window = prevWin;
    }
});

test('4. computeContractorTechWorkload prioritizes Fecha_Registro over typo Hora_Restauracion (2027-12-04) and excludes future default targetDate', () => {
    const cierreOmsRows = [
        {
            Ticket: 'TK-TYPO-1',
            Empresa: 'ALFACO',
            Estado: 'EJECUTADO',
            Tecnico: 'LUIS MENDOZA',
            Fecha_Registro: '2026-12-04 15:14:58',
            Hora_Restauracion: '2027-12-04 14:21'
        }
    ];

    // Under 2026-12-04 it IS counted
    const wl2026 = viewMod.computeContractorTechWorkload([], {
        cierreOmsRows,
        tecnicosRecords: [],
        targetDate: '2026-12-04',
        role: 'contractor',
        assignedContractor: 'ALFACO'
    });
    assert.equal(wl2026.length, 1);
    assert.equal(wl2026[0].key, 'LUIS MENDOZA');
    assert.equal(wl2026[0].cerradosOmsHoy, 1);

    // Under 2027-12-04 it is NOT counted
    const wl2027 = viewMod.computeContractorTechWorkload([], {
        cierreOmsRows,
        tecnicosRecords: [],
        targetDate: '2027-12-04',
        role: 'contractor',
        assignedContractor: 'ALFACO'
    });
    assert.equal(wl2027.length, 0);

    // Without explicit targetDate, even if a row has ONLY a future Hora_Restauracion, default targetDate excludes future dates
    const wlDefault = viewMod.computeContractorTechWorkload([], {
        cierreOmsRows: [
            {
                Ticket: 'TK-GOOD',
                Empresa: 'ALFACO',
                Estado: 'C. CAMPO',
                Tecnico: 'CARLOS VERA',
                Fecha_Registro: '2026-12-04 10:00:00'
            },
            {
                Ticket: 'TK-FUTURE-ONLY',
                Empresa: 'ALFACO',
                Estado: 'C. CAMPO',
                Tecnico: 'FUTURE TECH',
                Hora_Restauracion: '2027-12-04 14:21'
            }
        ],
        tecnicosRecords: [],
        role: 'contractor',
        assignedContractor: 'ALFACO'
    });
    assert.equal(wlDefault.length, 1);
    assert.equal(wlDefault[0].key, 'CARLOS VERA');
});

test('5. syncEstadoSelectOptions orders natural states operationally and omits redundant ✅ Cerrado (C. Campo / Ejecutado)', () => {
    const selectEl = { value: '', innerHTML: '' };
    const shuffledStates = [
        'EJECUTADO',
        'ZETA CUSTOM',
        'DERIVADO',
        'EN SITIO',
        'C. CAMPO',
        'PENDIENTE',
        'ALFA CUSTOM',
        'IMPEDIDO',
        'EN EJECUCION (FSM)',
        'EN CAMINO',
        'ASIGNADO (FSM)',
        'EN EJECUCION'
    ];

    viewMod.syncEstadoSelectOptions(selectEl, shuffledStates, 'Todos los estados', { hasPendingOms: true });

    // Must omit redundant grouped Cerrado option
    assert.ok(!selectEl.innerHTML.includes('__CAT_CERRADO__'), 'Dropdown must omit __CAT_CERRADO__ option');
    assert.ok(!selectEl.innerHTML.includes('Cerrado (C. Campo / Ejecutado)'), 'Dropdown must omit redundant Cerrado label');

    // CAT_CERRADO remains exported and supported in getVisibleContractorEntries
    assert.equal(viewMod.CAT_CERRADO, '__CAT_CERRADO__');
    const closedFiltered = viewMod.getVisibleContractorEntries({
        recordsMap: new Map([
            ['tk-1', { latest: { ticket: 'TK-1', empresa: 'ALFACO', estado: 'C. CAMPO' } }],
            ['tk-2', { latest: { ticket: 'TK-2', empresa: 'ALFACO', estado: 'EJECUTADO' } }],
            ['tk-3', { latest: { ticket: 'TK-3', empresa: 'ALFACO', estado: 'PENDIENTE' } }]
        ]),
        role: 'contractor',
        assignedContractor: 'ALFACO',
        estadoFilter: viewMod.CAT_CERRADO,
        tdOmsRecords: []
    });
    assert.deepEqual(closedFiltered.map(r => r.ticket).sort(), ['TK-1', 'TK-2']);

    // Extract option values in rendered order
    const values = Array.from(selectEl.innerHTML.matchAll(/<option value="([^"]*)">/g), m => m[1]);
    assert.deepEqual(values, [
        '',
        '__CAT_PENDIENTE_OMS__',
        '__CAT_EN_CURSO__',
        'PENDIENTE',
        'ASIGNADO (FSM)',
        'EN CAMINO',
        'EN EJECUCION',
        'EN EJECUCION (FSM)',
        'EN SITIO',
        'IMPEDIDO',
        'DERIVADO',
        'C. CAMPO',
        'EJECUTADO',
        'ALFA CUSTOM',
        'ZETA CUSTOM'
    ]);
});
