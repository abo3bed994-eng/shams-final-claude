// Codes used by the «المحتسب» accounting program. A material code there is the
// fabric code followed directly by the colour code, e.g. 1354 + 002 = 1354002.
// Codes are digits only; Arabic-Indic digits typed on Arabic keyboards are
// converted so "١٣٥٤" is saved as "1354".
export function normalizeMuhtasebCode(value: string): string {
  return value
    .replace(/[\u0660-\u0669]/g, (d) => String(d.charCodeAt(0) - 0x0660))
    .replace(/[\u06F0-\u06F9]/g, (d) => String(d.charCodeAt(0) - 0x06f0))
    .replace(/[^0-9]/g, "");
}
