function normalizeReportMachineNumber(value = '') {
  const raw = String(value || '').trim();
  const compact = raw.replace(/\s+/g, '').replace(',', '.').replace(/\.0+$/, '');
  const digits = compact.replace(/\D+/g, '');
  if (digits && digits.length >= compact.replace(/[^a-zа-я0-9]/gi, '').length) return digits.replace(/^0+(?=\d)/, '');
  return compact.toLowerCase();
}

function duplicateMachinePattern(number) {
  const space = '[[:space:]]*';
  const decimalZero = `[.,]${space}0(${space}0)*${space}`;
  if (/^\d+$/.test(number)) {
    const digits = number.split('').join(space);
    return `^${space}(0${space})*${digits}${space}(${decimalZero})?$`;
  }
  const escaped = number.split('').map(char => char.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')).join(space);
  return `^${space}${escaped}(${decimalZero})?$`;
}
module.exports = { normalizeReportMachineNumber, duplicateMachinePattern };
