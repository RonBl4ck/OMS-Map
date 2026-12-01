import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import test from 'node:test';
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';

const require = createRequire(import.meta.url);
const here = path.dirname(fileURLToPath(import.meta.url));
const root = path.resolve(here, '..');

const CerradosService = require(path.join(root, 'assets', 'js', 'services', 'cerradosService.js'));

const sampleTecnicos = [
    {
        'día': '2026-11-30',
        'Tecnico visible': 'Juan P.',
        Skill: 'Motorizado',
        Empresa: 'COBRA',
        'Zona / SET': 'PANDO',
        'Estado de orden': 'Cerrado',
        Tickets_Detalle: JSON.stringify([
            {
                ticket: '2600300001',
                odm: '600400001',
                inicio: '30/11/2026 08:00:00',
                fin: '2026-11-30 09:30:00',
                duracion: '1h 30m',
                sed: '05108C',
                distrito: 'SAN MIGUEL',
                tipo: 'BORNES',
                estado: 'Cerrado',
                nota: 'Se reparo falso contacto en bornera 220V'
            },
            {
                ticket: '2600300002',
                odm: '600400002',
                inicio: '30/11/2026 09:40:00',
                fin: '2026-11-30 11:15:00',
                duracion: '1h 35m',
                sed: '05109C',
                distrito: 'BREÑA',
                tipo: 'OTROS',
                estado: 'Restaurado',
                nota: ''
            }
        ]),
        FECHA_ACTUALIZACION_SISTEMA: '30/11/2026 11:20:00'
    },
    {
        'día': '2026-11-30',
        'Tecnico visible': 'Luis R.',
        Skill: 'Camioneta',
        Empresa: 'LARI',
        'Zona / SET': 'ZARATE',
        'Estado de orden': 'Cerrado',
        Tickets_Detalle: JSON.stringify([
            {
                ticket: '2600300003',
                odm: '600400003',
                inicio: '30/11/2026 10:00:00',
                fin: '2026-11-30 11:45:00',
                duracion: '1h 45m',
                sed: '07593C',
                distrito: 'SAN JUAN DE LURIGANCHO',
                tipo: 'CABLE',
                estado: 'Cerrado',
                nota: 'Se reparo acometida cortada'
            }
        ]),
        FECHA_ACTUALIZACION_SISTEMA: '30/11/2026 11:50:00'
    }
];

const sampleEjecutados = [
    {
        Ticket: '2600300002',
        ODM: '600400002',
        Suministro: '1234567',
        Alimentador: 'A-12',
        'Falla Real': 'INTERRUPTOR TERMOMAGNETICO',
        'Nota específica': 'Se normalizo termico por defecto interno'
    }
];

test('buildClosedTicketsList aplana Tickets_Detalle, ordena por cierre descendente y complementa BASE_EJECUTADOS', () => {
    const result = CerradosService.buildClosedTicketsList(sampleTecnicos, sampleEjecutados);

    assert.equal(result.baseTimestamp, '30/11/2026 11:50:00');
    assert.equal(result.tickets.length, 3);

    // Orden descendente por hora de cierre (fin)
    assert.equal(result.tickets[0].ticket, '2600300003');
    assert.equal(result.tickets[0].tecnico, 'Luis R.');
    assert.equal(result.tickets[0].empresa, 'LARI');

    // Ticket 1 sin Falla Real distinta en ejecutados: tipoFallaReal toma el tipo de cierre
    const t1 = result.tickets.find(t => t.ticket === '2600300001');
    assert.ok(t1);
    assert.equal(t1.tipoFallaReal, 'BORNES');

    // Ticket 2 complementado desde BASE_EJECUTADOS (suministro, alimentador, fallaReal, nota fallback)
    const t2 = result.tickets.find(t => t.ticket === '2600300002');
    assert.ok(t2);
    assert.equal(t2.suministro, '1234567');
    assert.equal(t2.alimentador, 'A-12');
    assert.equal(t2.fallaReal, 'INTERRUPTOR TERMOMAGNETICO');
    assert.equal(t2.tipoFallaReal, 'INTERRUPTOR TERMOMAGNETICO');
    assert.equal(t2.nota, 'Se normalizo termico por defecto interno');
});

test('diffClosedSnapshots no dispara pop-up en la primera carga ni cuando la base no tiene nuevos cerrados', () => {
    const { tickets, baseTimestamp } = CerradosService.buildClosedTicketsList(sampleTecnicos, sampleEjecutados);

    // 1. Primera carga sin baseline
    const first = CerradosService.diffClosedSnapshots(null, tickets, baseTimestamp, { nowMs: 1000000 });
    assert.equal(first.hasUpdate, false);
    assert.equal(first.isInitialBaseline, true);
    assert.equal(first.newTickets.length, 0);

    // 2. Misma base sin nuevos tickets
    const baseline = CerradosService.createBaselineSnapshot(tickets, baseTimestamp, 1000000);
    const same = CerradosService.diffClosedSnapshots(baseline, tickets, baseTimestamp, { nowMs: 1300000 });
    assert.equal(same.hasUpdate, false);
    assert.equal(same.isInitialBaseline, false);
    assert.equal(same.newTickets.length, 0);
});

test('diffClosedSnapshots detecta exactamente X tickets cerrados nuevos tras nueva actualización de la base', () => {
    const initial = CerradosService.buildClosedTicketsList(sampleTecnicos, sampleEjecutados);
    const baseline = CerradosService.createBaselineSnapshot(initial.tickets, initial.baseTimestamp, 1000000);

    const updatedTecnicos = [
        ...sampleTecnicos,
        {
            'día': '2026-11-30',
            'Tecnico visible': 'Carlos M.',
            Skill: 'Camión',
            Empresa: 'COBRA',
            'Zona / SET': 'MARANGA',
            'Estado de orden': 'Cerrado',
            Tickets_Detalle: JSON.stringify([
                {
                    ticket: '2600300004',
                    odm: '600400004',
                    inicio: '30/11/2026 11:00:00',
                    fin: '2026-11-30 12:10:00',
                    duracion: '1h 10m',
                    sed: '06677C',
                    distrito: 'LA PERLA',
                    tipo: 'ACOMETIDA',
                    estado: 'Cerrado',
                    nota: 'Acometida normalizada'
                },
                {
                    ticket: '2600300005',
                    odm: '600400005',
                    inicio: '30/11/2026 11:20:00',
                    fin: '2026-11-30 12:15:00',
                    duracion: '0h 55m',
                    sed: '06678C',
                    distrito: 'SAN MIGUEL',
                    tipo: 'TAPA',
                    estado: 'Restaurado',
                    nota: 'Tapa asegurada provisional'
                }
            ]),
            FECHA_ACTUALIZACION_SISTEMA: '30/11/2026 12:20:00'
        }
    ];

    const updated = CerradosService.buildClosedTicketsList(updatedTecnicos, sampleEjecutados);
    const diff = CerradosService.diffClosedSnapshots(baseline, updated.tickets, updated.baseTimestamp, { nowMs: 1300000 });

    assert.equal(diff.hasUpdate, true);
    assert.equal(diff.timestampChanged, true);
    assert.equal(diff.newTickets.length, 2);
    assert.deepEqual(diff.newTickets.map(t => t.ticket), ['2600300005', '2600300004']);
    assert.deepEqual(diff.summaryByCompany, [{ empresa: 'COBRA', count: 2 }]);
});

test('buildClosedTicketsList unifica cierres OMS (BASE_EJECUTADOS) sin match FSM para cuadre 1:1 con Balance Diario', () => {
    const omsExtra = [
        ...sampleEjecutados,
        {
            Ticket: '2600300099',
            ODM: '600400099',
            Contratista: 'COBRA',
            SED: '09999C',
            Distrito: 'COMAS',
            'Zona / SET': 'CAUDIVILLA',
            'Hora de inicio': '30/11/2026 09:00:00',
            'Hora de restauración': '30/11/2026 10:30:00',
            'Tipo de Equipo probable de falla': 'ACOMETIDA',
            'Falla Real': 'CABLE CORTADO',
            Estado: 'Cerrado',
            'Nota específica': 'Cierre directo OMS sin parte FSM'
        }
    ];
    const result = CerradosService.buildClosedTicketsList(sampleTecnicos, omsExtra);
    assert.equal(result.tickets.length, 4);

    const omsOnly = result.tickets.find(t => t.ticket === '2600300099');
    assert.ok(omsOnly);
    assert.equal(omsOnly.source, 'OMS');
    assert.equal(omsOnly.tecnico, 'Sin técnico FSM');
    assert.equal(omsOnly.fallaOms, 'ACOMETIDA');
    assert.equal(omsOnly.fallaReal, 'CABLE CORTADO');
    assert.equal(omsOnly.diaDmy, '30/11/2026');
    assert.equal(omsOnly.finHour, 10);
});

test('Seguimiento de Cerrados está integrado en Balance Diario (solo PLUZ), con multi-selects y sin tab antiguo', () => {
    const html = fs.readFileSync(path.join(root, 'index.html'), 'utf8');
    const navJs = fs.readFileSync(path.join(root, 'assets', 'js', '50-navigation.js'), 'utf8');
    const segDiaJs = fs.readFileSync(path.join(root, 'assets', 'js', '22-seguimiento-dia.js'), 'utf8');
    const cerradosJs = fs.readFileSync(path.join(root, 'assets', 'js', '42-seguimiento-cerrados.js'), 'utf8');

    // Tab antiguo retirado de Cuadrillas & Campo
    assert.doesNotMatch(html, /id="tabCerrados"/);
    assert.doesNotMatch(html, /id="cerradosModalOverlay"/);
    // Badge movido a Métricas & Control -> Balance Diario
    assert.match(html, /id="metricasClosedBadge"/);
    assert.match(html, /id="balanceSubnavBadge"/);

    // Restricción exclusiva PLUZ en navegación y Balance Diario
    assert.match(navJs, /function showCerradosView[\s\S]*sessionStorage\.getItem\('oms_user_role'\) !== 'admin'\) return;/);
    assert.match(segDiaJs, /const cerradosAccordionHtml = isAdmin \?/);
    assert.match(segDiaJs, /initMultiSelect\(\s*'segFilterFalla'/);
    assert.match(segDiaJs, /initMultiSelect\(\s*'segFilterFallaReal'/);

    // Orden vertical: Seguimiento de Cerrados arriba de Monitor de Recurrencia 7D
    const idxCerrados = segDiaJs.indexOf('${cerradosAccordionHtml}');
    const idxRecurrence = segDiaJs.indexOf('id="segdiaRecurrenceAccordion"');
    assert.ok(idxCerrados > 0 && idxRecurrence > idxCerrados, 'Cerrados debe ir arriba de Recurrencia 7D');

    // Filtros locales exclusivos en 42-seguimiento-cerrados.js
    assert.match(cerradosJs, /tecnico:\s*'closedFilterTech'/);
    assert.match(cerradosJs, /zona:\s*'closedFilterZone'/);
    assert.match(cerradosJs, /estado:\s*'closedFilterState'/);
    assert.match(cerradosJs, /syncCerradosFromBalance/);
});

test('createBaselineSnapshot conserva más de 2000 keys sin generar falsos recién cerrados', () => {
    const manyTickets = Array.from({ length: 3500 }, (_, i) => ({
        key: `t_${i}`,
        ticket: String(2600000000 + i),
        empresa: 'COBRA'
    }));
    const baseline = CerradosService.createBaselineSnapshot(manyTickets, '30/11/2026 14:00:00', 1000000);
    assert.equal(baseline.keys.length, 3500);

    const diffSame = CerradosService.diffClosedSnapshots(baseline, manyTickets, '30/11/2026 14:00:00', { nowMs: 1200000 });
    assert.equal(diffSame.hasUpdate, false);
    assert.equal(diffSame.newTickets.length, 0);
});
