const TIMING_MARK_PATTERN = /\[\s*(?:break|pause)\s*[:：][^\]]*\]/giu;
const SPOKEN_CHAR_PATTERN = /[\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}\p{Script=Hangul}A-Za-z0-9]/gu;
const CJK_CHAR_PATTERN = /[\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}\p{Script=Hangul}]/gu;
const LATIN_OR_NUMBER_PATTERN = /[A-Za-z0-9]/gu;

export function stripTimingMarks(text = "") {
  return String(text).replace(TIMING_MARK_PATTERN, "");
}

export function countSpokenChars(text = "") {
  return (stripTimingMarks(text).match(SPOKEN_CHAR_PATTERN) || []).length;
}

export function countSpeechUnits(text = "") {
  const clean = stripTimingMarks(text);
  return {
    cjkChars: (clean.match(CJK_CHAR_PATTERN) || []).length,
    latinOrNumberChars: (clean.match(LATIN_OR_NUMBER_PATTERN) || []).length
  };
}

export function sumTimingMarkSeconds(text = "") {
  const source = String(text);
  let total = 0;
  for (const token of source.match(TIMING_MARK_PATTERN) || []) {
    const matched = token.match(/[:：]\s*(\d+(?:\.\d+)?)/u);
    if (!matched) continue;
    const seconds = Number(matched[1]);
    if (Number.isFinite(seconds) && seconds > 0) total += seconds;
  }
  return total;
}
