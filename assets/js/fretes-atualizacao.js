(() => {
  "use strict";
  const HOUR = 60 * 60 * 1000;

  function localTime(year, month, day, hh = 0, mm = 0, ss = 0, millis = 0) {
    if (year < 2000 || hh > 23 || mm > 59 || ss > 59) return NaN;
    const utc = Date.UTC(year, month - 1, day, hh, mm, ss, millis);
    const check = new Date(utc);
    if (check.getUTCFullYear() !== year || check.getUTCMonth() !== month - 1 ||
        check.getUTCDate() !== day) return NaN;
    // As datas operacionais sem offset usam o horário de Brasília (UTC-03).
    return utc + 3 * HOUR;
  }

  function parseTimestamp(raw) {
    if (typeof raw !== "string") return NaN;
    const text = raw.trim();
    const br = /^(\d{2})\/(\d{2})\/(\d{4}|\d{2})(?:(?:\s*,\s*|\s+)(\d{1,2}):(\d{2})(?::(\d{2}))?)?$/.exec(text);
    if (br) {
      const [, day, month, year, hh, mm, ss] = br;
      const fullYear = year.length === 2 ? 2000 + Number(year) : Number(year);
      // Só a data: não marque atraso antes de 24h do fim daquele dia.
      return hh === undefined
        ? localTime(fullYear, +month, +day, 23, 59, 59, 999)
        : localTime(fullYear, +month, +day, +hh, +mm, Number(ss ?? 0));
    }
    const iso = /^(\d{4})-(\d{2})-(\d{2})(?:[T ](\d{2}):(\d{2})(?::(\d{2})(?:\.(\d{1,3}))?)?(Z|[+-]\d{2}:?\d{2})?)?$/i.exec(text);
    if (!iso) return NaN;
    const [, year, month, day, hh, mm, ss, millis, zone] = iso;
    if (!hh) return localTime(+year, +month, +day, 23, 59, 59, 999);
    const time = localTime(+year, +month, +day, +hh, +mm, Number(ss ?? 0), Number((millis ?? "").padEnd(3, "0")));
    if (!Number.isFinite(time) || !zone) return time;
    return Date.parse(text.replace(" ", "T"));
  }

  window.NFFreteAtualizacao = Object.freeze({
    isStale(raw, status, now = Date.now()) {
      return !["SUSPENSO", "BLOQUEADO"].includes(String(status ?? "").trim().toUpperCase()) &&
        now - parseTimestamp(raw) > 24 * HOUR;
    }
  });
})();
