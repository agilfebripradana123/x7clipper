const EMOJI_REGEX = /\p{Extended_Pictographic}|\p{Emoji_Presentation}/gu;
const MODIFIER_REGEX = /[\u200D\uFE0F\u20E3]|[\u{1F1E6}-\u{1F1FF}]|[\u{1F3FB}-\u{1F3FF}]/gu;
const EMOTICON_REGEX = /(^|\s)(?::-?\)|:-?D|:-?\(|:'\(|;-?\)|:-?P|xD|XD|<3|T_T|\^_\^|o_o|:v)(?=\s|$|[.,!?])/g;

export function sanitizeSocialCaption(text, { channelName = '', sourcePrefix = 'sc: yt', maxBodyChars = 80 } = {}) {
  if (typeof text !== 'string' || text.length === 0) return '';
  const clean = (value) => value
    .replace(EMOJI_REGEX, '').replace(MODIFIER_REGEX, '').replace(EMOTICON_REGEX, '$1')
    .toLowerCase().replace(/\s+/g, ' ').trim();
  const raw = clean(text).replace(/(?:sc|source)\s*:\s*yt(?:\s+[^\s#\n]+){1,3}/gi, ' ').replace(/\s+/g, ' ').trim();
  const hashtags = [...raw.matchAll(/#[\p{L}\p{N}_]+/gu)].map((m) => m[0]);
  let body = raw.replace(/#[\p{L}\p{N}_]+/gu, '').replace(/\s+/g, ' ').trim();
  if (body.length > maxBodyChars) body = body.slice(0, maxBodyChars).replace(/\s+\S*$/, '').trim();
  const cleanChannelName = clean(channelName).replace(/\s+/g, ' ').trim();
  const channelTag = cleanChannelName ? `#${cleanChannelName.replace(/\s+/g, '')}` : '';
  const finalTags = [...new Set(channelTag ? [channelTag, ...hashtags] : hashtags)].slice(0, 3);
  const source = cleanChannelName ? `${sourcePrefix} ${cleanChannelName}` : '';
  return [body, source, finalTags.join(' ')].filter(Boolean).join('\n');
}
