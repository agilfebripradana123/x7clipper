const EMOJI_REGEX = /\p{Extended_Pictographic}|\p{Emoji_Presentation}/gu;
const MODIFIER_REGEX = /[\u200D\uFE0F\u20E3]|[\u{1F1E6}-\u{1F1FF}]|[\u{1F3FB}-\u{1F3FF}]/gu;
const EMOTICON_REGEX = /(^|\s)(?::-?\)|:-?D|:-?\(|:'\(|;-?\)|:-?P|xD|XD|<3|T_T|\^_\^|o_o|:v)(?=\s|$|[.,!?])/g;

export function sanitizeSocialCaption(text) {
  if (typeof text !== 'string' || text.length === 0) return '';
  return text
    .replace(EMOJI_REGEX, '')
    .replace(MODIFIER_REGEX, '')
    .replace(EMOTICON_REGEX, '$1')
    .toLowerCase()
    .replace(/\s+/g, ' ')
    .trim();
}
