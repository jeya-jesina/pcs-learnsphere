export const CHAT_PII_RESTRICTION_MESSAGE =
  'Personal information sharing is not allowed in this chat. For your privacy and security, sharing phone numbers, email addresses, or other personal contact details is restricted.';

const RESTRICTED_ROLES = new Set(['student', 'trainer']);

const IGNORED_HANDLES = new Set([
  'app',
  'route',
  'override',
  'decorator',
  'staticmethod',
  'classmethod',
  'property',
  'dataclass',
  'component',
  'autowired',
  'getmapping',
  'postmapping',
  'media',
  'import',
  'keyframes',
  'tailwind',
  'layer',
  'apply',
  'param',
  'return',
  'throws',
  'deprecated',
  'echo',
  'pytest',
  'fixture',
  'test',
  'everyone',
  'all',
  'here',
  'channel',
  'true',
  'false',
  'null',
  'none',
  'undefined',
  'not',
  'empty',
  'working',
  'open',
  'closed',
  'ready',
  'valid',
  'invalid',
  'required',
  'optional',
]);

const EMAIL_PATTERNS = [
  /\bmailto\s*:/i,
  /[a-z0-9._%+-]+@[a-z0-9.-]+\.[a-z]{2,}(?!\s*\()/i,
  /[a-z0-9._%+-]+\s*(?:\[\s*at\s*\]|\(\s*at\s*\)|\{\s*at\s*\})\s*[a-z0-9.-]+\s*(?:\[\s*dot\s*\]|\(\s*dot\s*\)|\{\s*dot\s*\}|\.)\s*[a-z]{2,}/i,
  /[a-z0-9._%+-]+\s+at\s+(?:gmail|yahoo|outlook|hotmail|icloud|protonmail|proton|zoho|live|aol|rediffmail|ymail|gmx|mail)(?:\s*(?:dot|\.)\s*(?:com|in|org|net|edu|gov|co|io|ai|uk|us|info|me|biz))+/i,
];

const EMAIL_CODE_LOCAL_WORDS = new Set([
  'use', 'uses', 'using', 'with', 'via', 'try', 'add', 'write', 'call', 'see', 'like', 'decorator', 'annotation',
]);

function containsEmail(text) {
  if (EMAIL_PATTERNS.some((p) => p.test(text))) return true;
  const spacedRegex = /(?<![a-z0-9._%+-])[a-z0-9._%+-]+\s*@\s*[a-z0-9.-]+\s*\.\s*[a-z]{2,}(?!\s*\()/gi;
  let match;
  while ((match = spacedRegex.exec(text)) !== null) {
    const local = (match[0].split('@')[0] || '').trim().toLowerCase();
    if (EMAIL_CODE_LOCAL_WORDS.has(local)) continue;
    return true;
  }
  return false;
}

const SOCIAL_LINK_PATTERNS = [
  /\btel\s*:/i,
  /\bskype\s*:/i,
  /\b(?:wa\.me|api\.whatsapp\.com|chat\.whatsapp\.com|t\.me|telegram\.me|telegram\.dog)\//i,
  /\b(?:instagram\.com|instagr\.am|facebook\.com|fb\.com|fb\.me|m\.me|snapchat\.com|discord\.gg|discord\.com\/users|linkedin\.com\/in|twitter\.com|x\.com)\//i,
];

const DIRECT_CONTACT_PATTERNS = [
  /\b(?:personal\s+contact(?:\s+info(?:rmation)?|\s+details?|\s+number|\s+no\.?|\s+email|\s+mail|\s+id)?|my\s+personal\s+(?:details?|info(?:rmation)?|number|phone|mobile|cell|email|mail|id|address|whatsapp|insta|instagram|telegram|handle|username))\b/i,
  /\b(?:contact|reach|message|msg|text|sms|ping|call|ring|dial|mail|email|dm|pm|inbox|whatsapp|whats\s*app|wats\s*app)\s+me\s+(?:personally|directly|privately|offline|outside)\b/i,
  /\b(?:whatsapp|whats\s*app|wats\s*app|what'?s\s*app)\s+me\b/i,
  /\b(?:contact|reach|message|msg|text|sms|ping|call|ring|mail|email|dm|pm|add|follow|find|connect(?:\s+with)?|chat(?:\s+with)?)\s+me\s+(?:on|at|via)\s+(?:my\s+)?(?:whatsapp|whats\s*app|wats\s*app|what'?s\s*app|telegram|insta(?:gram)?|snap(?:chat)?|facebook|fb|linkedin|twitter|discord|skype|phone|mobile|cell|email|mail|gmail|personal\b)/i,
  /\b(?:my\s+(?:phone|mobile|mob|cell|whatsapp|whats\s*app|wats\s*app|contact|alternate|alt|home|office|secondary|backup)\s*(?:no\.?|num(?:ber)?|id)?\s*(?:is|:|=|-)|my\s+number\s*(?:is|:|=|-))/i,
  /\b(?:alternate|alt)\s+(?:phone|mobile|contact|number|no\.?)\b/i,
  /\b(?:my\s+(?:email|e-mail|mail|gmail|yahoo|outlook)\s*(?:id|address|addr)?\s*(?:is|:|=|-)|(?:email|e-mail|mail)\s+me\s+(?:at|on|to)\b|send\s+(?:me\s+)?an?\s+(?:email|e-mail|mail|dm|pm|whatsapp|text|sms)\b)/i,
  /\b(?:dm|pm|inbox|ping)\s+me\b/i,
  /\b(?:my\s+)?(?:whatsapp|whats\s*app|wats\s*app|instagram|insta|telegram|snapchat|snap|facebook|fb|linkedin|twitter|discord|skype)\s+(?:id|handle|username|user\s*name|no\.?|number|num|contact|profile|account|link)\b/i,
  /\b(?:my\s+(?:whatsapp|whats\s*app|wats\s*app|instagram|insta|telegram|snapchat|snap|facebook|fb|linkedin|twitter|discord|skype)|on\s+(?:my\s+)?(?:whatsapp|whats\s*app|wats\s*app))\b/i,
  /\b(?:call|ring|dial|text|sms)\s+me\s*(?:at|on|@|:)?\s*\+?\d/i,
  /\bcontact\s+me\s+(?:at|on)\s*\+?\d/i,
  /\b(?:here\s+is|this\s+is|below\s+is)\s+my\s+(?:personal|contact|phone|mobile|number|email|mail|whatsapp|insta(?:gram)?|telegram|address)\b/i,
  /\b(?:phone|mobile|whatsapp|contact)\s+number\s*(?:is|:|=)\s*\S+/i,
];

const SOCIAL_HANDLE_PATTERNS = [
  /\b(?:instagram|insta|telegram|tg|snapchat|snap|facebook|fb|linkedin|twitter|discord|skype)\s*(?:id|handle|username|user\s*name)?\s*(?:is|:|=|at|-)\s*@?[a-z][a-z0-9._-]{2,31}\b/gi,
  /\bx\s+(?:handle|id|username)\s*(?:is|:|=|-)\s*@?[a-z][a-z0-9._-]{2,31}\b/gi,
  /\bmy\s+(?:handle|username|user\s*name|insta(?:gram)?|telegram|tg|snap(?:chat)?|twitter|x|discord|skype|fb|facebook|linkedin)\s*(?:id|handle|username)?\s*(?:is|:|=|-)\s*@?[a-z][a-z0-9._-]{2,31}\b/gi,
  /\b(?:follow|add|dm|pm|ping|text|msg|message|contact|reach|find)\s+(?:me\s+)?(?:at|on|@)?\s*@[a-z][a-z0-9._]{2,31}\b/gi,
];

const RESIDENTIAL_ADDRESS_PATTERNS = [
  /\b(?:my\s+(?:home|residential|personal|current|permanent)\s+address|residential\s+address|home\s+address|personal\s+address|my\s+address\s*(?:is|:|=)|here\s+is\s+my\s+address|i\s+live\s+at|staying\s+at\s+(?:flat|house|door|plot|no\.?|#))\b/i,
  /\b(?:flat|apt|apartment|house|h\.?\s*no|door|d\.?\s*no|plot|villa|bungalow|quarter|room)\s*(?:no\.?|number|#)?\s*[:-]?\s*[a-z0-9-/]+.{0,60}\b(?:street|st\.?|road|rd\.?|nagar|colony|layout|avenue|ave\.?|lane|ln\.?|sector|phase|block|enclave|residency|apartments?|towers?|extension|extn|cross|main)\b/i,
  /\b(?:no\.?|#)\s*\d+[a-z-/]*\s*,?\s*[a-z0-9\s]{2,45}\b(?:street|st\.?|road|rd\.?|nagar|colony|layout|avenue|ave\.?|lane|ln\.?|cross|main|sector|phase)\b/i,
  /\b(?:pin\s*code|pincode|postal\s*code|zip\s*code)\s*[:-]?\s*\d{5,6}\b/i,
  /\b(?:street|road|nagar|colony|layout|avenue|lane|sector|phase|enclave|residency|apartments?)\b.{0,50}\b[1-9]\d{5}\b/i,
];

export function isChatPiiRestrictedRole(role) {
  return RESTRICTED_ROLES.has(String(role || '').toLowerCase());
}

function containsSocialHandle(text) {
  for (const pattern of SOCIAL_HANDLE_PATTERNS) {
    pattern.lastIndex = 0;
    let match;
    while ((match = pattern.exec(text)) !== null) {
      const hm = match[0].match(/@([a-z][a-z0-9._]{2,31})/i);
      if (hm) {
        const handle = hm[1].toLowerCase();
        if (IGNORED_HANDLES.has(handle) || handle.includes('app.')) {
          continue;
        }
      }
      return true;
    }
  }
  return false;
}

function containsPhoneNumber(text) {
  const sanitized = text
    .replace(/\b\d{4}[-/]\d{1,2}[-/]\d{1,2}\b/g, ' ')
    .replace(/\b\d{1,2}[-/]\d{1,2}[-/]\d{2,4}\b/g, ' ')
    .replace(/\b\d{1,2}:\d{2}(?::\d{2})?\b/g, ' ');

  const intlMatches = sanitized.match(/(?<!\w)\+\d{1,3}[\s.\-()]*(?:\d[\s.\-()]*){7,13}\d(?!\d)/g) || [];
  for (const candidate of intlMatches) {
    const digits = candidate.replace(/\D/g, '');
    if (digits.length >= 8 && digits.length <= 15) return true;
  }

  if (/(?<!\d)(?:(?:0|91)[\s.\-()]*)?[6-9](?:[\s.\-()]*\d){9}(?!\d)/.test(sanitized)) {
    return true;
  }

  const groupMatches = sanitized.match(/(?<!\d)\(?\d{2,5}\)?(?:[\s.-]+\(?\d{2,6}\)?){1,5}(?!\d)/g) || [];
  for (const candidate of groupMatches) {
    const digits = candidate.replace(/\D/g, '');
    if (digits.length >= 9 && digits.length <= 15) return true;
  }

  if (/(?<!\d)\d{9,15}(?!\d)/.test(sanitized)) {
    return true;
  }

  if (/\b(?:phone|mobile|mob|number|no\.?|num|cell|call|whatsapp|wa|contact|alt|alternate|ring|reach|text|sms|dial|ph)\b.{0,25}(?:\d[\s.\-()]*){7,15}/i.test(sanitized)) {
    return true;
  }

  if (/\b(?:(?:zero|one|two|three|four|five|six|seven|eight|nine|oh)[\s,-]+){6,}(?:zero|one|two|three|four|five|six|seven|eight|nine|oh)\b/i.test(sanitized)) {
    return true;
  }

  return false;
}

export function containsPersonalInformation(rawText) {
  if (typeof rawText !== 'string') return false;
  const text = rawText.replace(/[\u200B-\u200D\uFEFF\u00AD]+/g, '').replace(/\s+/g, ' ').trim();
  if (!text) return false;

  if (containsEmail(text)) return true;
  if (SOCIAL_LINK_PATTERNS.some((p) => p.test(text))) return true;
  if (DIRECT_CONTACT_PATTERNS.some((p) => p.test(text))) return true;
  if (containsSocialHandle(text)) return true;
  if (RESIDENTIAL_ADDRESS_PATTERNS.some((p) => p.test(text))) return true;
  if (containsPhoneNumber(text)) return true;

  return false;
}

export function containsAnyPersonalInformation(values) {
  return Array.isArray(values) && values.some((v) => typeof v === 'string' && containsPersonalInformation(v));
}
