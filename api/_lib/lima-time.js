// api/_lib/lima-time.js
// Formateadores Intl singleton reutilizables en memoria para evitar el alto costo de CPU de instanciar
// `new Intl.DateTimeFormat` o `toLocaleString` en cada invocación de Vercel Fluid Compute.

let limaDateTimeFormatter = null;
let limaDateFormatter = null;
let limaHourFormatter = null;

try {
    limaDateTimeFormatter = new Intl.DateTimeFormat('en-CA', {
        timeZone: 'America/Lima',
        year: 'numeric',
        month: '2-digit',
        day: '2-digit',
        hour: '2-digit',
        minute: '2-digit',
        second: '2-digit',
        hour12: false
    });
    limaDateFormatter = new Intl.DateTimeFormat('en-CA', {
        timeZone: 'America/Lima',
        year: 'numeric',
        month: '2-digit',
        day: '2-digit'
    });
    limaHourFormatter = new Intl.DateTimeFormat('en-US', {
        timeZone: 'America/Lima',
        hour: '2-digit',
        hour12: false
    });
} catch (_) {}

function getPeruDateTimeString(nowDate = new Date()) {
    const target = nowDate instanceof Date ? nowDate : new Date(nowDate);
    if (limaDateTimeFormatter) {
        try {
            const parts = limaDateTimeFormatter.formatToParts(target);
            let yyyy = '', mm = '', dd = '', hh = '', min = '', ss = '';
            for (let i = 0; i < parts.length; i++) {
                const p = parts[i];
                if (p.type === 'year') yyyy = p.value;
                else if (p.type === 'month') mm = p.value;
                else if (p.type === 'day') dd = p.value;
                else if (p.type === 'hour') hh = p.value === '24' ? '00' : p.value;
                else if (p.type === 'minute') min = p.value;
                else if (p.type === 'second') ss = p.value;
            }
            if (yyyy && mm && dd) {
                return `${yyyy}-${mm}-${dd} ${hh || '00'}:${min || '00'}:${ss || '00'}`;
            }
        } catch (_) {}
    }
    const limaMs = target.getTime() - (5 * 3600000);
    const lima = new Date(limaMs);
    const pad = (n) => String(n).padStart(2, '0');
    return `${lima.getUTCFullYear()}-${pad(lima.getUTCMonth() + 1)}-${pad(lima.getUTCDate())} ${pad(lima.getUTCHours())}:${pad(lima.getUTCMinutes())}:${pad(lima.getUTCSeconds())}`;
}

function getLimaTodayStr(nowDate = new Date()) {
    const target = nowDate instanceof Date ? nowDate : new Date(nowDate);
    if (limaDateFormatter) {
        try {
            return limaDateFormatter.format(target);
        } catch (_) {}
    }
    const lima = new Date(target.getTime() - (5 * 3600000));
    const pad = (n) => String(n).padStart(2, '0');
    return `${lima.getUTCFullYear()}-${pad(lima.getUTCMonth() + 1)}-${pad(lima.getUTCDate())}`;
}

function getLimaHour(nowDate = new Date()) {
    const target = nowDate instanceof Date ? nowDate : new Date(nowDate);
    if (limaHourFormatter) {
        try {
            const parsed = Number.parseInt(limaHourFormatter.format(target), 10);
            if (Number.isFinite(parsed)) {
                return parsed === 24 ? 0 : parsed;
            }
        } catch (_) {}
    }
    return new Date(target.getTime() - (5 * 3600000)).getUTCHours();
}

module.exports = {
    getPeruDateTimeString,
    getLimaTodayStr,
    getLimaHour
};
