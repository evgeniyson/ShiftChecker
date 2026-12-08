const fmt = new Intl.NumberFormat('ru-RU', { maximumFractionDigits: 0 });

/** 48 200 ₽ (неразрывные пробелы, без копеек). */
export function rub(n: number): string {
  const v = Math.round(n);
  return `${fmt.format(v === 0 ? 0 : v)} ₽`;
}

/** Сумма без знака рубля: 48 200 */
export function num(n: number): string {
  const v = Math.round(n);
  return fmt.format(v === 0 ? 0 : v);
}

/** +4 800 / −1 200 */
export function signed(n: number): string {
  const v = Math.round(n);
  if (v === 0) return '0';
  return (v > 0 ? '+' : '−') + fmt.format(Math.abs(v));
}

/** Компактно для ячеек: 4,8к · 12к · 950 */
export function compact(n: number): string {
  const v = Math.round(n);
  if (Math.abs(v) < 1000) return String(v);
  const k = v / 1000;
  const s = Math.abs(k) < 10 ? k.toFixed(1).replace(/\.0$/, '') : String(Math.round(k));
  return s.replace('.', ',') + 'к';
}

export function afterTax(gross: number, enabled: boolean, percent: number): number {
  return enabled ? gross * (1 - percent / 100) : gross;
}
