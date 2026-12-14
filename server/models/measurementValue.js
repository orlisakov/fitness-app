// Preserve numeric measurements while allowing short free-text notes.
function normalizeMeasurementValue(value) {
  if (value == null) return undefined;
  if (typeof value !== "number" && typeof value !== "string") {
    throw new Error("מדידה חייבת להיות מספר או טקסט");
  }
  if (typeof value === "number") {
    if (!Number.isFinite(value)) throw new Error("מספר לא תקין");
    return value;
  }
  const text = value.trim();
  if (!text) return undefined;
  if (text.length > 200) throw new Error("ניתן להזין עד 200 תווים במדידה");
  if (/^[+-]?(?:\d+(?:[.,]\d*)?|[.,]\d+)$/.test(text)) {
    const number = Number(text.replace(",", "."));
    if (!Number.isFinite(number)) throw new Error("מספר לא תקין");
    return number;
  }
  return text;
}
module.exports = normalizeMeasurementValue;
