/** SMS arithmetic. Pure, client-safe: the blast form counts live with it.
 *
 *  GSM-7 text: 160 characters in one part, 153 per part after that. Anything
 *  outside the GSM alphabet (an em dash, an emoji, a curly quote) makes the
 *  whole message UCS-2: 70, then 67 per part. Extension characters
 *  (^ { } \ [ ] ~ | €) cost two in GSM-7. */

const GSM = new Set(
  "@£$¥èéùìòÇ\nØø\rÅåΔ_ΦΓΛΩΠΨΣΘΞÆæßÉ !\"#¤%&'()*+,-./0123456789:;<=>?¡ABCDEFGHIJKLMNOPQRSTUVWXYZÄÖÑÜ§¿abcdefghijklmnopqrstuvwxyzäöñüà",
);
const GSM_EXT = new Set("^{}\\[~]|€");

const PLAIN: [RegExp, string][] = [[/ ?[\u2013\u2014] ?/g, " - "], [/[\u2018\u2019\u02BC]/g, "'"], [/[\u201C\u201D]/g, '"'], [/\u2026/g, "..."], [/[\u00A0\u202F]/g, " "], [/\u00B7/g, "-"]];
/** The same words in the SMS alphabet: a phone keyboard's curly quote or long
 *  dash would more than double what the school pays. Every SMS goes through this. */
export const plainSms = (text: string) => PLAIN.reduce((t, [from, to]) => t.replace(from, to), text);

export function smsParts(text: string): number {
  let units = 0;
  for (const ch of text) {
    if (GSM.has(ch)) units += 1;
    else if (GSM_EXT.has(ch)) units += 2;
    else return text.length <= 70 ? 1 : Math.ceil(text.length / 67);
  }
  return units <= 160 ? 1 : Math.ceil(units / 153);
}

/** True when every character is in the GSM alphabet (160 letters an SMS). */
export function isGsm(text: string): boolean {
  for (const ch of text) if (!GSM.has(ch) && !GSM_EXT.has(ch)) return false;
  return true;
}
