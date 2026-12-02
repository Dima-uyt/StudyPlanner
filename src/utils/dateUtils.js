function toDateOnly(dateInput) {
  const d = dateInput instanceof Date ? new Date(dateInput) : new Date(dateInput);
  if (Number.isNaN(d.getTime())) return null;
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');
  return `${y}-${m}-${day}`;
}

function parseTimeToMinutes(timeStr) {
  if (typeof timeStr !== 'string') return NaN;
  const match = /^([01]?\d|2[0-3]):([0-5]\d)(?::[0-5]\d)?$/.exec(timeStr.trim());
  if (!match) return NaN;
  return Number(match[1]) * 60 + Number(match[2]);
}

function normalizeTimeHHMM(timeStr) {
  const mins = parseTimeToMinutes(timeStr);
  if (Number.isNaN(mins)) return timeStr;
  const h = Math.floor(mins / 60);
  const m = mins % 60;
  return `${String(h).padStart(2, '0')}:${String(m).padStart(2, '0')}`;
}

function getIsoDayOfWeek(dateInput) {
  const d = dateInput instanceof Date ? new Date(dateInput) : new Date(dateInput);
  const day = d.getDay();
  return day === 0 ? 7 : day;
}

function getIsoWeekNumber(dateInput) {
  const d = dateInput instanceof Date ? new Date(dateInput) : new Date(dateInput);
  const utc = new Date(Date.UTC(d.getFullYear(), d.getMonth(), d.getDate()));
  const dayNum = utc.getUTCDay() || 7;
  utc.setUTCDate(utc.getUTCDate() + 4 - dayNum);
  const yearStart = new Date(Date.UTC(utc.getUTCFullYear(), 0, 1));
  return Math.ceil((((utc - yearStart) / 86400000) + 1) / 7);
}

function getWeekParity(dateInput) {
  return getIsoWeekNumber(dateInput) % 2 === 0 ? 'even_week' : 'odd_week';
}

function getStartOfWeek(dateInput) {
  const d = dateInput instanceof Date ? new Date(dateInput) : new Date(dateInput);
  const day = d.getDay();
  const diff = day === 0 ? -6 : 1 - day;
  const res = new Date(d.getFullYear(), d.getMonth(), d.getDate() + diff, 0, 0, 0, 0);
  return res;
}

function addDays(dateInput, days) {
  const d = dateInput instanceof Date ? new Date(dateInput) : new Date(dateInput);
  return new Date(d.getFullYear(), d.getMonth(), d.getDate() + days, d.getHours(), d.getMinutes(), d.getSeconds(), d.getMilliseconds());
}

function parseLocalDate(dateStr) {
  if (!dateStr) return new Date();
  if (/^\d{4}-\d{2}-\d{2}$/.test(dateStr)) {
    const [y, m, d] = dateStr.split('-').map(Number);
    return new Date(y, m - 1, d, 0, 0, 0, 0);
  }
  return new Date(dateStr);
}

module.exports = {
  toDateOnly,
  parseTimeToMinutes,
  normalizeTimeHHMM,
  getIsoDayOfWeek,
  getIsoWeekNumber,
  getWeekParity,
  getStartOfWeek,
  addDays,
  parseLocalDate,
};
