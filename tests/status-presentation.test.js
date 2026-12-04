const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const root = path.resolve(__dirname, '..');
const core = fs.readFileSync(path.join(root, 'assets', 'js', '00-core.js'), 'utf8');
const map = fs.readFileSync(path.join(root, 'assets', 'js', '10-map.js'), 'utf8');
const dashboard = fs.readFileSync(path.join(root, 'assets', 'js', '20-dashboard.js'), 'utf8');
const dashboardCss = fs.readFileSync(path.join(root, 'assets', 'css', '20-dashboard.css'), 'utf8');
const domUtils = require(path.join(root, 'assets', 'js', 'utils', 'domUtils.js'));

test('los estados OMS tienen una semántica PLUZ compartida', () => {
    assert.match(core, /function getOmsStatusClass\(status\)/);
    assert.match(core, /pendiente:\s*'#E63946'/);
    assert.match(core, /ejecucion:\s*'#6CAB5E'/);
    assert.match(core, /ejecutado:\s*'#94A3B8'/);
    assert.match(core, /otros:\s*'#C1CBD6'/);
    assert.match(dashboard, /getOmsStatusColor\(s\.name\)/);
    assert.match(dashboardCss, /\.status-badge\.ejecutado\s*\{[^}]*(?:var\(--color-ejecutado[^)]*\)|#94A3B8)/is);
});

test('los tickets en ejecución muestran el vehículo detrás de su icono de falla', () => {
    assert.match(map, /const isExecution = stateClass === 'ejecucion'/);
    assert.match(map, /marker-vehicle-backdrop/);
    assert.match(map, /marker-fault-icon/);
});

test('el estado OMS Asignado tiene color, clase, orden operativo y estilos compartidos', () => {
    assert.equal(domUtils.OMS_STATUS_COLORS.asignado, '#3C5A9F');
    assert.equal(domUtils.getOmsStatusClass('Asignado'), 'asignado');
    assert.equal(domUtils.getOmsStatusClass('ASIGNADA'), 'asignado');
    assert.equal(domUtils.getOmsStatusColor('Asignado'), '#3C5A9F');
    assert.deepEqual(
        ['En Ejecución', 'Pendiente', 'Asignado'].sort(domUtils.sortOmsStatuses),
        ['Pendiente', 'Asignado', 'En Ejecución']
    );
    assert.match(core, /asignado:\s*'#3C5A9F'/);
    assert.match(dashboardCss, /\.status-badge\.asignado\s*\{[^}]*(?:var\(--pluz-blue\)|#3C5A9F)/i);
});
