const test = require('node:test');
const assert = require('node:assert/strict');
const SedBitacoraService = require('../assets/js/services/sedBitacoraService');

test('normalizeBitacoraSed limpia prefijos SED, espacios y valores vacíos o N/A', () => {
  assert.equal(SedBitacoraService.normalizeBitacoraSed('SED 00010s'), '00010S');
  assert.equal(SedBitacoraService.normalizeBitacoraSed('  sed-00010s  '), '00010S');
  assert.equal(SedBitacoraService.normalizeBitacoraSed('SED: 00123a'), '00123A');
  assert.equal(SedBitacoraService.normalizeBitacoraSed(''), '');
  assert.equal(SedBitacoraService.normalizeBitacoraSed(null), '');
  assert.equal(SedBitacoraService.normalizeBitacoraSed(undefined), '');
  assert.equal(SedBitacoraService.normalizeBitacoraSed('N/A'), '');
  assert.equal(SedBitacoraService.normalizeBitacoraSed('n/a'), '');
  assert.equal(SedBitacoraService.normalizeBitacoraSed('--'), '');
  assert.equal(SedBitacoraService.normalizeBitacoraSed('-'), '');
});

test('setSedBitacoraEntries indexa por SED normalizada y ordena de más reciente a más antiguo', () => {
  SedBitacoraService.setSedBitacoraEntries([
    { fecha: '2026-10-03 09:10:00', sed: 'SED 00010S', ticket: '2600142005', llave: 'L1', tipoFalla: 'RED MONTADA', descripcion: 'Antigua' },
    { fecha: '2026-11-18 14:22:00', sed: '00010s', ticket: '2600198412', llave: 'L2', tipoFalla: 'SECCIONADOR', descripcion: 'Reciente' },
    { fecha: '2026-11-20 08:00:00', sed: '00099A', ticket: '2600200001', llave: 'L3', tipoFalla: 'FUSIBLE', descripcion: 'Otra SED' }
  ]);

  const list = SedBitacoraService.getSedBitacoraForSed('00010S');
  assert.equal(list.length, 2);
  assert.equal(list[0].ticket, '2600198412');
  assert.equal(list[1].ticket, '2600142005');
  assert.equal(SedBitacoraService.getSedBitacoraCount('00010S'), 2);
  assert.equal(SedBitacoraService.getSedBitacoraCount('SED 00010s'), 2);
  assert.equal(SedBitacoraService.getSedBitacoraCount('99999X'), 0);
  assert.equal(SedBitacoraService.getSedBitacoraCount('N/A'), 0);
});

test('appendSedBitacoraLocal inserta el nuevo registro sin borrar los anteriores manteniendo orden más reciente primero', () => {
  SedBitacoraService.setSedBitacoraEntries([
    { fecha: '2026-11-18 14:22:00', sed: '00010S', ticket: '2600198412', llave: 'L2', tipoFalla: 'SECCIONADOR', descripcion: 'Previo' }
  ]);

  SedBitacoraService.appendSedBitacoraLocal({
    fecha: '2026-11-30 17:15:00',
    sed: 'sed 00010s',
    ticket: '2600263821',
    llave: 'L4',
    tipoFalla: 'FUSIBLE',
    descripcion: 'Nuevo registro'
  });

  const list = SedBitacoraService.getSedBitacoraForSed('00010S');
  assert.equal(list.length, 2);
  assert.equal(list[0].llave, 'L4');
  assert.equal(list[0].ticket, '2600263821');
  assert.equal(list[1].ticket, '2600198412');
});

test('getCustomBitacoraScriptUrl y setCustomBitacoraScriptUrl funcionan con localStorage y de forma segura sin él', () => {
  const originalLocalStorage = globalThis.localStorage;
  try {
    // Sin localStorage (entorno Node puro)
    delete globalThis.localStorage;
    assert.equal(SedBitacoraService.getCustomBitacoraScriptUrl(), '');
    assert.doesNotThrow(() => SedBitacoraService.setCustomBitacoraScriptUrl('https://script.google.com/macros/s/test/exec'));
    assert.equal(SedBitacoraService.getCustomBitacoraScriptUrl(), '');

    // Con mock de localStorage
    const store = new Map();
    globalThis.localStorage = {
      getItem: (k) => (store.has(k) ? store.get(k) : null),
      setItem: (k, v) => store.set(k, String(v)),
      removeItem: (k) => store.delete(k)
    };

    SedBitacoraService.setCustomBitacoraScriptUrl('  https://script.google.com/macros/s/custom/exec  ');
    assert.equal(store.get('oms_bitacora_sed_script_url'), 'https://script.google.com/macros/s/custom/exec');
    assert.equal(SedBitacoraService.getCustomBitacoraScriptUrl(), 'https://script.google.com/macros/s/custom/exec');

    SedBitacoraService.setCustomBitacoraScriptUrl('   ');
    assert.equal(store.has('oms_bitacora_sed_script_url'), false);
    assert.equal(SedBitacoraService.getCustomBitacoraScriptUrl(), '');
  } finally {
    if (typeof originalLocalStorage === 'undefined') {
      delete globalThis.localStorage;
    } else {
      globalThis.localStorage = originalLocalStorage;
    }
  }
});

test('loadSedBitacoraFromApi y saveSedBitacoraEntry usan headers de auth, scriptUrl y actualizan el estado', async () => {
  const originalFetch = globalThis.fetch;
  const originalLocalStorage = globalThis.localStorage;
  const originalSessionStorage = globalThis.sessionStorage;

  const localStore = new Map();
  const sessionStore = new Map([
    ['oms_auth_token', 'tok_test_123'],
    ['oms_user_role', 'admin']
  ]);

  globalThis.localStorage = {
    getItem: (k) => (localStore.has(k) ? localStore.get(k) : null),
    setItem: (k, v) => localStore.set(k, String(v)),
    removeItem: (k) => localStore.delete(k)
  };
  globalThis.sessionStorage = {
    getItem: (k) => (sessionStore.has(k) ? sessionStore.get(k) : null),
    setItem: (k, v) => sessionStore.set(k, String(v)),
    removeItem: (k) => sessionStore.delete(k)
  };

  const calls = [];
  globalThis.fetch = async (url, options = {}) => {
    calls.push({ url, options });
    if (!options.method || options.method === 'GET') {
      return {
        ok: true,
        async json() {
          return {
            success: true,
            source: 'sheets',
            entries: [
              { fecha: '2026-11-18 14:22:00', sed: '00010S', ticket: '2600198412', llave: 'L2', tipoFalla: 'SECCIONADOR', descripcion: 'Inicial' }
            ]
          };
        }
      };
    }
    const body = JSON.parse(options.body || '{}');
    return {
      ok: true,
      async json() {
        return {
          success: true,
          syncedToSheets: true,
          message: 'Guardado',
          entry: {
            fecha: '2026-11-30 18:00:00',
            sed: body.sed,
            alimentador: body.alimentador,
            ticket: body.ticket,
            llave: body.llave,
            tipoFalla: Array.isArray(body.tipoFalla) ? body.tipoFalla.join(', ') : body.tipoFalla,
            descripcion: body.descripcion,
            usuario: 'PLUZ'
          }
        };
      }
    };
  };

  try {
    SedBitacoraService.setCustomBitacoraScriptUrl('https://script.google.com/macros/s/override/exec');
    const loaded = await SedBitacoraService.loadSedBitacoraFromApi(true);
    assert.equal(loaded.length, 1);
    assert.equal(SedBitacoraService.isSedBitacoraLoaded(), true);
    assert.match(calls[0].url, /\/api\/sed-bitacora\?role=admin/);
    assert.match(calls[0].url, /scriptUrl=https%3A%2F%2Fscript\.google\.com/);
    assert.equal(calls[0].options.headers['Authorization'], 'Bearer tok_test_123');
    assert.equal(calls[0].options.headers['X-User-Role'], 'admin');

    const statusBefore = SedBitacoraService.getSedBitacoraStatus();
    assert.equal(statusBefore.loaded, true);
    assert.equal(statusBefore.source, 'sheets');
    assert.equal(statusBefore.totalEntries, 1);
    assert.equal(statusBefore.customUrl, 'https://script.google.com/macros/s/override/exec');

    const saved = await SedBitacoraService.saveSedBitacoraEntry({
      sed: 'SED 00010s',
      alimentador: 'A1',
      ticket: '2600999',
      llave: 'L5',
      tipoFalla: ['FUSIBLE'],
      descripcion: 'Cambio de fusible'
    });
    assert.equal(saved.success, true);
    assert.equal(calls[1].url, '/api/sed-bitacora');
    assert.equal(calls[1].options.method, 'POST');
    assert.equal(calls[1].options.headers['Authorization'], 'Bearer tok_test_123');
    assert.equal(calls[1].options.headers['X-User-Role'], 'admin');
    const sentBody = JSON.parse(calls[1].options.body);
    assert.equal(sentBody.sed, '00010S');
    assert.equal(sentBody.scriptUrl, 'https://script.google.com/macros/s/override/exec');

    assert.equal(SedBitacoraService.getSedBitacoraCount('00010S'), 2);
    assert.equal(SedBitacoraService.getSedBitacoraForSed('00010S')[0].llave, 'L5');
  } finally {
    globalThis.fetch = originalFetch;
    if (typeof originalLocalStorage === 'undefined') delete globalThis.localStorage;
    else globalThis.localStorage = originalLocalStorage;
    if (typeof originalSessionStorage === 'undefined') delete globalThis.sessionStorage;
    else globalThis.sessionStorage = originalSessionStorage;
  }
});

test('getAllSedBitacoraEntries y getSedBitacoraGroupedBySed agrupan por SED ordenando más reciente primero', () => {
  SedBitacoraService.setSedBitacoraEntries([
    { fecha: '2026-10-03 09:10:00', sed: '00010S', alimentador: 'T-13', ticket: '26001', llave: 'L1', tipoFalla: 'RED MONTADA, FUSIBLE', descripcion: 'Nota 1' },
    { fecha: '2026-11-28 14:20:00', sed: '04074A', alimentador: 'M-21', ticket: '26003', llave: 'L2', tipoFalla: 'FUSIBLE', descripcion: 'Nota 3' },
    { fecha: '2026-11-30 18:10:00', sed: 'SED 00010s', alimentador: '', ticket: '26002', llave: 'L1', tipoFalla: 'SECCIONADOR, FUSIBLE', descripcion: 'Nota 2' }
  ]);

  const all = SedBitacoraService.getAllSedBitacoraEntries();
  assert.equal(all.length, 3);
  assert.equal(all[0].ticket, '26002');
  assert.equal(all[1].ticket, '26003');
  assert.equal(all[2].ticket, '26001');

  // Verificar que retorna una copia (mutarla no altera el estado interno)
  all.pop();
  assert.equal(SedBitacoraService.getAllSedBitacoraEntries().length, 3);

  const groups = SedBitacoraService.getSedBitacoraGroupedBySed();
  assert.equal(groups.length, 2);

  assert.equal(groups[0].sed, '00010S');
  assert.equal(groups[0].alimentador, 'T-13');
  assert.equal(groups[0].count, 2);
  assert.equal(groups[0].latest.ticket, '26002');
  assert.equal(groups[0].entries.length, 2);
  assert.equal(groups[0].entries[0].ticket, '26002');
  assert.equal(groups[0].entries[1].ticket, '26001');
  assert.deepEqual(groups[0].tiposFalla.slice().sort(), ['FUSIBLE', 'RED MONTADA', 'SECCIONADOR']);

  assert.equal(groups[1].sed, '04074A');
  assert.equal(groups[1].alimentador, 'M-21');
  assert.equal(groups[1].count, 1);
  assert.equal(groups[1].latest.ticket, '26003');
  assert.deepEqual(groups[1].tiposFalla, ['FUSIBLE']);
});
