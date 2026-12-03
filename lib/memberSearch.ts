// Whether what was typed in a member-number box is a name to look up rather
// than a number: it has letters (Thai or Latin) and is long enough to search
// by. Test accounts (TEST9999) are numbers, not names.
export function looksLikeName(s: string): boolean {
  const t = s.trim();
  return t.length >= 2 && /[฀-๿a-zA-Z]/.test(t) && !/^test[\w-]*$/i.test(t);
}
