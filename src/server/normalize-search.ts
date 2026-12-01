// Match the alphabet translated by public.search_normalize in migration 0500.
const accented = "ÁÀÂÃÄÅáàâãäåÉÈÊËéèêëÍÌÎÏíìîïÓÒÔÕÖóòôõöÚÙÛÜúùûüÇçÑñ";
const plain = "AAAAAAaaaaaaEEEEeeeeIIIIiiiiOOOOOoooooUUUUuuuuCcNn";
const accentedLetters = new RegExp(`[${accented}]`, "g");

export function normalizeSearch(value: string): string {
  return value.replace(accentedLetters, (letter) => plain.charAt(accented.indexOf(letter))).toLowerCase();
}
