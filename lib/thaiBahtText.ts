// An amount in Thai words, as a letter writes it beside the figure:
// 1,294,974.75 → "หนึ่งล้านสองแสนเก้าหมื่นสี่พันเก้าร้อยเจ็ดสิบสี่บาทเจ็ดสิบห้าสตางค์".
// The same reading as Excel's BAHTTEXT: สิบ not หนึ่งสิบ, ยี่สิบ, and เอ็ด for
// a trailing one after anything bigger (สิบเอ็ด, หนึ่งร้อยเอ็ด, หนึ่งล้านเอ็ด).

const DIGITS = ["ศูนย์", "หนึ่ง", "สอง", "สาม", "สี่", "ห้า", "หก", "เจ็ด", "แปด", "เก้า"];
const PLACES = ["", "สิบ", "ร้อย", "พัน", "หมื่น", "แสน"];

// Up to 999,999. `more` says something bigger comes before it (a million
// group), which turns a lone trailing one into เอ็ด.
function below1m(n: number, more: boolean): string {
  const digits = String(n).split("").map(Number).reverse();
  let out = "";
  for (let place = digits.length - 1; place >= 0; place--) {
    const d = digits[place];
    if (d === 0) continue;
    if (place === 1) out += d === 1 ? "สิบ" : d === 2 ? "ยี่สิบ" : `${DIGITS[d]}สิบ`;
    else if (place === 0) out += d === 1 && (n > 1 || more) ? "เอ็ด" : DIGITS[d];
    else out += DIGITS[d] + PLACES[place];
  }
  return out;
}

function integerWords(n: number): string {
  if (n === 0) return "";
  const groups: number[] = [];
  for (let x = n; x > 0; x = Math.floor(x / 1_000_000)) groups.unshift(x % 1_000_000);
  return groups
    .map((g, i) => (g === 0 ? "" : below1m(g, i > 0)) + (i < groups.length - 1 ? "ล้าน" : ""))
    .join("");
}

export function thaiBahtText(amount: number): string {
  if (!Number.isFinite(amount)) return "";
  const negative = amount < 0;
  const satangTotal = Math.round(Math.abs(amount) * 100);
  const baht = Math.floor(satangTotal / 100);
  const satang = satangTotal % 100;
  let out = "";
  if (baht > 0) out += `${integerWords(baht)}บาท`;
  if (satang > 0) out += `${below1m(satang, false)}สตางค์`;
  else out += baht > 0 ? "ถ้วน" : "ศูนย์บาทถ้วน";
  return (negative ? "ลบ" : "") + out;
}
