const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const root = path.resolve(__dirname, '..');
const domUtils = require(path.join(root, 'assets', 'js', 'utils', 'domUtils.js'));
const contractorService = require(path.join(root, 'assets', 'js', 'services', 'contractorSupervisionService.js'));
const mapSource = fs.readFileSync(path.join(root, 'assets', 'js', '10-map.js'), 'utf8');
const coreSource = fs.readFileSync(path.join(root, 'assets', 'js', '00-core.js'), 'utf8');

test('DomUtils soporta el estado Asignado por fuera (#FBC140) y orden operativo', () => {
    assert.equal(domUtils.OMS_STATUS_COLORS.asignado_fuera, '#FBC140');
    assert.equal(domUtils.getOmsStatusClass('Asignado por fuera'), 'asignado_fuera');
    assert.equal(domUtils.getOmsStatusClass('asignado_fuera'), 'asignado_fuera');
    assert.equal(domUtils.getOmsStatusColor('Asignado por fuera'), '#FBC140');
    assert.deepEqual(
        ['En Ejecución', 'Asignado', 'Asignado por fuera', 'Pendiente'].sort(domUtils.sortOmsStatuses),
        ['Pendiente', 'Asignado por fuera', 'Asignado', 'En Ejecución']
    );
    assert.match(coreSource, /asignado_fuera:\s*'#FBC140'/);
    assert.match(coreSource, /por fuera/);
});

test('ContractorSupervisionService.matchTechnicianNames aplica matching tolerante de 3 reglas', () => {
    assert.equal(typeof contractorService.matchTechnicianNames, 'function');
    assert.equal(contractorService.matchTechnicianNames('JOSE PEREZ', 'José   Pérez'), true);
    assert.equal(contractorService.matchTechnicianNames('PEREZ LOPEZ JUAN', 'JUAN PEREZ LOPEZ'), true);
    assert.equal(contractorService.matchTechnicianNames('JUAN PEREZ', 'JUAN CARLOS PEREZ LOPEZ'), true);
    assert.equal(contractorService.matchTechnicianNames('JUAN PEREZ', 'CARLOS GOMEZ'), false);
    assert.equal(contractorService.matchTechnicianNames('JUAN', 'JUAN PEREZ'), false);
});

test('ContractorSupervisionService.resolveCanonicalOperaLogName resuelve nombre canónico y fallback', () => {
    assert.equal(typeof contractorService.resolveCanonicalOperaLogName, 'function');
    const candidates = [
        { nombres: 'JUAN PEREZ LOPEZ', celular: '999888777', frente: 'NORTE', skill: 'BT' }
    ];

    const matched = contractorService.resolveCanonicalOperaLogName('PEREZ LOPEZ JUAN', candidates);
    assert.equal(matched.matched, true);
    assert.equal(matched.canonicalName, 'JUAN PEREZ LOPEZ');
    assert.equal(matched.telefono, '999888777');
    assert.equal(matched.info, 'NORTE · BT');

    const unmatched = contractorService.resolveCanonicalOperaLogName('DESCONOCIDO SAP', candidates);
    assert.equal(unmatched.matched, false);
    assert.equal(unmatched.canonicalName, 'DESCONOCIDO SAP');
    assert.equal(unmatched.telefono, '');
    assert.equal(unmatched.info, '');
});

test('ContractorSupervisionService.evaluateFsmTechnicianDiscrepancy detecta coincidencias y discrepancias', () => {
    assert.equal(typeof contractorService.evaluateFsmTechnicianDiscrepancy, 'function');

    const sameTech = contractorService.evaluateFsmTechnicianDiscrepancy(
        'T-1001',
        'JUAN PEREZ LOPEZ',
        { ticket: 'T-1001', estado: 'Asignado', tecnico_fsm: 'PEREZ LOPEZ JUAN' }
    );
    assert.equal(sameTech.hasFsmAssignment, true);
    assert.equal(sameTech.isSameTech, true);
    assert.equal(sameTech.hasDiscrepancy, false);

    const diffTech = contractorService.evaluateFsmTechnicianDiscrepancy(
        'T-1002',
        'JUAN PEREZ LOPEZ',
        { ticket: 'T-1002', estado: 'Asignado', tecnico_fsm: 'CARLOS GOMEZ' }
    );
    assert.equal(diffTech.hasFsmAssignment, true);
    assert.equal(diffTech.isSameTech, false);
    assert.equal(diffTech.hasDiscrepancy, true);
    assert.equal(diffTech.fsmTecnico, 'CARLOS GOMEZ');

    const pendingNoTech = contractorService.evaluateFsmTechnicianDiscrepancy(
        'T-1003',
        'JUAN PEREZ LOPEZ',
        { ticket: 'T-1003', estado: 'Pendiente', tecnico_fsm: '' }
    );
    assert.equal(pendingNoTech.hasFsmAssignment, false);
    assert.equal(pendingNoTech.hasDiscrepancy, false);
});

test('10-map.js extrae tecnico_fsm desde Tecnico/Técnico en processRawData y lo incluye en record', () => {
    assert.match(mapSource, /getProp\(item,\s*'Tecnico',\s*'Técnico'/);
    assert.match(mapSource, /tecnico_fsm:\s*tecnicoFsm/);
});
