const test = require('node:test');
const assert = require('node:assert/strict');
const path = require('node:path');

const ROOT = path.resolve(__dirname, '..');
const excelBulk = require(path.join(ROOT, 'assets', 'js', 'components', 'contractorExcelBulkManager.js'));

test('1. DISPATCH_ONLY_STATES exposes the 5 dispatch states and excludes closing states', () => {
    assert.deepEqual(Array.from(excelBulk.DISPATCH_ONLY_STATES), [
        'PENDIENTE',
        'EN CAMINO',
        'EN EJECUCION',
        'IMPEDIDO',
        'DERIVADO'
    ]);
    assert.ok(!excelBulk.DISPATCH_ONLY_STATES.includes('C. CAMPO'));
    assert.ok(!excelBulk.DISPATCH_ONLY_STATES.includes('EJECUTADO'));
});

test('2. parseContractorExcelLines handles tab-separated Excel paste, headers, quotes, and deduplication (latest wins)', () => {
    const raw = [
        'Ticket\tJC',
        'Incidencia\tTecnico',
        'N°\tCuadrilla',
        '',
        '  "TK-1001"\t"acho manuyama"  ',
        'TK-1002\tPérez Gómez Luis',
        'tk-1001\tROJAS SALAZAR JUAN',
        '   '
    ].join('\r\n');

    const parsed = excelBulk.parseContractorExcelLines(raw);
    assert.deepEqual(parsed, [
        { ticket: 'tk-1001', jc: 'ROJAS SALAZAR JUAN' },
        { ticket: 'TK-1002', jc: 'PÉREZ GÓMEZ LUIS' }
    ]);
});

test('3. parseContractorExcelLines supports semicolon, pipe, multi-space, single-space, and ticket-only lines', () => {
    const raw = [
        'Aviso;Jefe Cuadrilla',
        'TK-2001;Carlos Perez',
        'TK-2002 | Ana Torres',
        'TK-2003    Luis   Ramos',
        '202600456 Pedro Castillo',
        'TK-2005',
        'TK-2006\t--'
    ].join('\n');

    const parsed = excelBulk.parseContractorExcelLines(raw);
    assert.deepEqual(parsed, [
        { ticket: 'TK-2001', jc: 'CARLOS PEREZ' },
        { ticket: 'TK-2002', jc: 'ANA TORRES' },
        { ticket: 'TK-2003', jc: 'LUIS RAMOS' },
        { ticket: '202600456', jc: 'PEDRO CASTILLO' },
        { ticket: 'TK-2005', jc: '' },
        { ticket: 'TK-2006', jc: '' }
    ]);

    assert.deepEqual(excelBulk.parseContractorExcelLines(''), []);
    assert.deepEqual(excelBulk.parseContractorExcelLines('   \n\t  '), []);
});

test('4. resolveExcelItemsWithOperaLog resolves exact and token-included matches with phone and frente/skill', () => {
    const turns = [
        {
            nombres: 'ACHO MANUYAMA CARLOS',
            celular: '999111222',
            frente: 'REPARACIONES',
            skill: 'BT'
        },
        {
            jc: 'PÉREZ GÓMEZ ANA',
            celular: '988777666',
            frente: 'RECLAMOS',
            skill: 'CANASTA'
        }
    ];

    const items = [
        { ticket: 'TK-1', jc: 'PEREZ GOMEZ ANA' },       // exact match (accent-insensitive)
        { ticket: 'TK-2', jc: 'ACHO MANUYAMA' },         // all-tokens-included match
        { ticket: 'TK-3', jc: 'TECNICO EXTERNO' },       // no match
        { ticket: 'TK-4', jc: '' }                       // empty JC
    ];

    const resolved = excelBulk.resolveExcelItemsWithOperaLog(items, turns);
    assert.equal(resolved.length, 4);

    assert.deepEqual(resolved[0], {
        ticket: 'TK-1',
        jcInput: 'PEREZ GOMEZ ANA',
        resolvedJc: 'PÉREZ GÓMEZ ANA',
        tecnicoTelefono: '988777666',
        tecnicoInfo: 'RECLAMOS · CANASTA',
        matchedOperaLog: true
    });

    assert.deepEqual(resolved[1], {
        ticket: 'TK-2',
        jcInput: 'ACHO MANUYAMA',
        resolvedJc: 'ACHO MANUYAMA CARLOS',
        tecnicoTelefono: '999111222',
        tecnicoInfo: 'REPARACIONES · BT',
        matchedOperaLog: true
    });

    assert.deepEqual(resolved[2], {
        ticket: 'TK-3',
        jcInput: 'TECNICO EXTERNO',
        resolvedJc: 'TECNICO EXTERNO',
        tecnicoTelefono: '',
        tecnicoInfo: '',
        matchedOperaLog: false
    });

    assert.deepEqual(resolved[3], {
        ticket: 'TK-4',
        jcInput: '',
        resolvedJc: '',
        tecnicoTelefono: '',
        tecnicoInfo: '',
        matchedOperaLog: false
    });

    // Also supports { ok: true, rows: [...] } response shape
    const resolvedFromObj = excelBulk.resolveExcelItemsWithOperaLog([{ ticket: 'TK-5', jc: 'CARLOS ACHO' }], { ok: true, rows: turns });
    assert.equal(resolvedFromObj[0].matchedOperaLog, true);
    assert.equal(resolvedFromObj[0].resolvedJc, 'ACHO MANUYAMA CARLOS');
});

test('5. detectExcelAssignedConflicts flags different JC or empty JC on assigned tickets, ignores unassigned or same JC', () => {
    const recordsMap = new Map([
        ['tk-101', { latest: { ticket: 'TK-101', tecnico: 'CARLOS PÉREZ', estado: 'EN CAMINO' }, history: [] }],
        ['tk-102', { latest: { ticket: 'TK-102', tecnico: 'ANA TORRES', estado: 'PENDIENTE' }, history: [] }],
        ['tk-103', { latest: { ticket: 'TK-103', tecnico: '', estado: 'PENDIENTE' }, history: [] }],
        ['tk-104', { latest: { ticket: 'TK-104', tecnico: 'LUIS RAMOS', estado: 'EN EJECUCION' }, history: [] }]
    ]);

    const items = [
        { ticket: 'TK-101', resolvedJc: 'CARLOS PEREZ' },     // same JC (accent-insensitive) -> no conflict
        { ticket: 'TK-102', resolvedJc: 'MARIA LOPEZ' },      // different JC -> conflict
        { ticket: 'TK-103', resolvedJc: 'MARIA LOPEZ' },      // previously unassigned -> no conflict
        { ticket: 'TK-104', resolvedJc: '' },                 // already assigned, new JC empty -> conflict
        { ticket: 'TK-999', resolvedJc: 'MARIA LOPEZ' }       // not in map -> no conflict
    ];

    const conflicts = excelBulk.detectExcelAssignedConflicts(items, recordsMap);
    assert.deepEqual(conflicts, [
        {
            ticket: 'TK-102',
            key: 'tk-102',
            currentTecnico: 'ANA TORRES',
            currentEstado: 'PENDIENTE',
            newTecnico: 'MARIA LOPEZ'
        },
        {
            ticket: 'TK-104',
            key: 'tk-104',
            currentTecnico: 'LUIS RAMOS',
            currentEstado: 'EN EJECUCION',
            newTecnico: ''
        }
    ]);
});

test('6. buildExcelBatchEntries enriches OMS metadata from tdOmsRecordsRef/mapLocationsRef and rejects C. CAMPO / EJECUTADO', () => {
    const tdOmsRecordsRef = [
        {
            ticket: 'TK-501',
            odm: 'ODM-9001',
            sed: 'SED-1234',
            suministro: '555666',
            intervalo: '02:30'
        }
    ];
    const mapLocationsRef = [
        {
            ticket: 'TK-502',
            ODM: 'ODM-9002',
            SED: 'SED-5678',
            Suministro: '777888',
            Intervalo: '04:15'
        }
    ];

    const items = [
        {
            ticket: 'TK-501',
            resolvedJc: 'ACHO MANUYAMA CARLOS',
            tecnicoTelefono: '999111222',
            tecnicoInfo: 'REPARACIONES · BT'
        },
        {
            ticket: 'TK-502',
            resolvedJc: 'ANA TORRES',
            tecnicoTelefono: '',
            tecnicoInfo: ''
        },
        {
            ticket: 'TK-503',
            resolvedJc: ''
        }
    ];

    const entries = excelBulk.buildExcelBatchEntries({
        items,
        estado: 'en camino',
        tdOmsRecordsRef,
        mapLocationsRef
    });

    assert.equal(entries.length, 3);
    assert.deepEqual(entries[0], {
        ticket: 'TK-501',
        odm: 'ODM-9001',
        sed: 'SED-1234',
        suministro: '555666',
        intervalo: '02:30',
        estado: 'EN CAMINO',
        tecnico: 'ACHO MANUYAMA CARLOS',
        tecnicoTelefono: '999111222',
        tecnicoInfo: 'REPARACIONES · BT',
        codigo: '',
        horaRestauracion: '',
        descargo: ''
    });

    assert.deepEqual(entries[1], {
        ticket: 'TK-502',
        odm: 'ODM-9002',
        sed: 'SED-5678',
        suministro: '777888',
        intervalo: '04:15',
        estado: 'EN CAMINO',
        tecnico: 'ANA TORRES',
        tecnicoTelefono: '',
        tecnicoInfo: '',
        codigo: '',
        horaRestauracion: '',
        descargo: ''
    });

    assert.equal(entries[2].odm, '');
    assert.equal(entries[2].sed, '');
    assert.equal(entries[2].estado, 'EN CAMINO');

    // Reject closing states and invalid states
    assert.throws(
        () => excelBulk.buildExcelBatchEntries({ items, estado: 'C. CAMPO', tdOmsRecordsRef }),
        /no permitido/i
    );
    assert.throws(
        () => excelBulk.buildExcelBatchEntries({ items, estado: 'C.CAMPO', tdOmsRecordsRef }),
        /no permitido/i
    );
    assert.throws(
        () => excelBulk.buildExcelBatchEntries({ items, estado: 'EJECUTADO', tdOmsRecordsRef }),
        /no permitido/i
    );
    assert.throws(
        () => excelBulk.buildExcelBatchEntries({ items, estado: '', tdOmsRecordsRef }),
        /no permitido/i
    );
});

test('7. UI helpers are graceful no-ops in headless Node environment without DOM', () => {
    assert.equal(excelBulk.syncExcelBulkButtonsVisibility(), false);
    assert.doesNotThrow(() => excelBulk.closeContractorExcelBulkModal());
    const preview = excelBulk.updateContractorExcelPreview();
    assert.deepEqual(preview, { parsed: [], resolved: [], conflicts: [], matchedCount: 0 });
});

test('8. buildExcelBatchEntries assigns per-technician 1-based ordenRuta when assignRouteOrder is true', () => {
    const items = [
        { ticket: 'TK-701', resolvedJc: 'ACHO MANUYAMA CARLOS', tecnicoTelefono: '999111222', tecnicoInfo: 'REPARACIONES · BT' },
        { ticket: 'TK-702', resolvedJc: 'ANA TORRES', tecnicoTelefono: '', tecnicoInfo: '' },
        { ticket: 'TK-703', resolvedJc: 'ACHO MANUYAMA CARLOS', tecnicoTelefono: '999111222', tecnicoInfo: 'REPARACIONES · BT' },
        { ticket: 'TK-704', resolvedJc: 'ANA TORRES', tecnicoTelefono: '', tecnicoInfo: '' },
        { ticket: 'TK-705', resolvedJc: 'ACHO MANUYAMA CARLOS', tecnicoTelefono: '999111222', tecnicoInfo: 'REPARACIONES · BT' }
    ];

    const entries = excelBulk.buildExcelBatchEntries({
        items,
        estado: 'EN CAMINO',
        tdOmsRecordsRef: [],
        mapLocationsRef: [],
        assignRouteOrder: true
    });

    assert.equal(entries.length, 5);
    assert.deepEqual(
        entries.map((e) => ({ ticket: e.ticket, tecnico: e.tecnico, ordenRuta: e.ordenRuta })),
        [
            { ticket: 'TK-701', tecnico: 'ACHO MANUYAMA CARLOS', ordenRuta: 1 },
            { ticket: 'TK-702', tecnico: 'ANA TORRES', ordenRuta: 1 },
            { ticket: 'TK-703', tecnico: 'ACHO MANUYAMA CARLOS', ordenRuta: 2 },
            { ticket: 'TK-704', tecnico: 'ANA TORRES', ordenRuta: 2 },
            { ticket: 'TK-705', tecnico: 'ACHO MANUYAMA CARLOS', ordenRuta: 3 }
        ]
    );
});

test('9. handleSaveContractorExcelBulk awaits OperaLog turns when _cachedTurns is empty and respects #chkContractorExcelAssignRoute', async () => {
    const modPath = path.join(ROOT, 'assets', 'js', 'components', 'contractorExcelBulkManager.js');
    delete require.cache[modPath];

    let savedBatch = null;
    let loadTurnsCalls = 0;

    const elements = {
        contractorExcelTicketsInput: {
            value: 'TK-801\tacho manuyama\nTK-802\tacho manuyama'
        },
        contractorExcelBulkAlert: {
            textContent: '',
            style: { display: 'none' },
            className: ''
        },
        btnSaveContractorExcelBulk: {
            disabled: false,
            textContent: 'Guardar'
        },
        chkContractorExcelAssignRoute: {
            checked: true
        }
    };

    global.window = global;
    global.document = {
        readyState: 'complete',
        getElementById: (id) => elements[id] || null,
        addEventListener: () => {}
    };
    global.tdOmsRecords = [
        { ticket: 'TK-801', odm: 'ODM-801', sed: 'SED-1', suministro: '111', intervalo: 'BT-1' },
        { ticket: 'TK-802', odm: 'ODM-802', sed: 'SED-2', suministro: '222', intervalo: 'BT-1' }
    ];
    global.ContractorSupervisionService = {
        canEditContractorSupervision: () => true,
        loadContractorOperaLogTurns: async () => {
            loadTurnsCalls++;
            await new Promise((r) => setTimeout(r, 15));
            return {
                ok: true,
                rows: [
                    {
                        nombres: 'ACHO MANUYAMA CARLOS',
                        celular: '999111222',
                        frente: 'REPARACIONES',
                        skill: 'BT'
                    }
                ]
            };
        },
        saveContractorBatchLog: async (entries) => {
            savedBatch = entries;
            return { success: true, count: entries.length };
        }
    };

    try {
        const freshExcelBulk = require(modPath);
        assert.equal(typeof freshExcelBulk.handleSaveContractorExcelBulk, 'function');

        await freshExcelBulk.handleSaveContractorExcelBulk();

        assert.equal(loadTurnsCalls, 1);
        assert.ok(Array.isArray(savedBatch));
        assert.equal(savedBatch.length, 2);
        assert.equal(savedBatch[0].tecnico, 'ACHO MANUYAMA CARLOS');
        assert.equal(savedBatch[0].tecnicoTelefono, '999111222');
        assert.equal(savedBatch[0].tecnicoInfo, 'REPARACIONES · BT');
        assert.equal(savedBatch[0].ordenRuta, 1);
        assert.equal(savedBatch[1].ordenRuta, 2);
    } finally {
        delete global.window;
        delete global.document;
        delete global.tdOmsRecords;
        delete global.ContractorSupervisionService;
        delete require.cache[modPath];
    }
});
