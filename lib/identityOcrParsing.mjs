const DATE_MONTHS = {
  jan: 1,
  january: 1,
  feb: 2,
  february: 2,
  mar: 3,
  march: 3,
  apr: 4,
  april: 4,
  may: 5,
  jun: 6,
  june: 6,
  jul: 7,
  july: 7,
  aug: 8,
  august: 8,
  sep: 9,
  sept: 9,
  september: 9,
  oct: 10,
  october: 10,
  nov: 11,
  november: 11,
  dec: 12,
  december: 12,
};

// A UMID may bear either issuer's logo. A separate agency ID title still
// conflicts. Preserve the existing public type and signed-token label.
const UMID_TITLE = /\b(?:U\.?\s*M\.?\s*I\.?\s*D|unified\s+multi[ -]?purpose\s+(?:ID|identification(?: card)?))\b/i;
const SSS_TITLE = /\bsocial\s+security\s+system\b|^S\.?S\.?S\.?(?:[ -]+(?:ID|identification(?: card)?|card)\b|$)/im;
const GSIS_TITLE = /\bgovernment\s+service\s+insurance\s+system\b|^G\.?S\.?I\.?S\.?(?:[ -]+(?:ID|identification(?: card)?|e[ -]?card)\b|$)/im;

function socialProfile(headings) {
  if (headings.some((side) => UMID_TITLE.test(side))) {
    if (headings.some((side) => /^(?:SSS|GSIS)[ -]+(?:ID(?: CARD)?|IDENTIFICATION CARD|E-?CARD)$/im.test(side))) return '';
    return 'umid';
  }
  const sss = headings.some((side) => SSS_TITLE.test(side));
  const gsis = headings.some((side) => GSIS_TITLE.test(side));
  if (sss === gsis) return '';
  return sss ? 'sss' : 'gsis';
}

const SUPPORTED_ID_RULES = [
  {
    type: 'philsys',
    label: 'Philippine National ID (PhilSys)',
    patterns: [
      /\bphil\s*sys\b(?![ \t]+(?:no\b|number))/i,
      /\bphilippine\s+(?:identification\s+(?:card|system)|national\s+id)\b/i,
      /\bphil\s*id\b|\bpambansang\s+pagkakakilanlan\b/i,
      /\b(?:republic of the philippines|republika ng pilipinas)\b[\s\S]{0,100}\bnational\s+id\b/i,
    ],
  },
  {
    type: 'drivers_license',
    label: "Driver's License",
    patterns: [
      /\bdriver['’]?s?\s+licen[cs]e\b/i,
      /\blisens[iy]a\s+(?:ng|sa)\s+(?:pagmamaneho|tsuper|drayber)\b/i,
      /\bland transportation office\b[\s\S]{0,600}\b(?:license|DL)\s*(?:no\.?|number|#)/i,
    ],
  },
  {
    type: 'pwd',
    label: 'PWD ID',
    patterns: [
      /^(?:persons?\s+with\s+disabilit(?:y|ies)|taong\s+may\s+kapansanan)\b/im,
      /\b(?:PWD|persons?\s+with\s+disabilit(?:y|ies))[ -]+(?:ID|identification card)\b/i,
      /^\s*P\.?\s*W\.?\s*D\b\.?(?=[ -]*(?:ID|identification|card|no\b|number)|\s*$)/im,
    ],
  },
  {
    type: 'senior_citizen',
    label: 'Senior Citizen ID',
    patterns: [
      /^(?:office (?:of|for) (?:the )?)?senior\s+citizens?\b/im,
      /\bsenior citizens?[ -]+(?:ID|identification card)\b/i,
      /^OSCA\b(?=[ :#.]|$)/im,
    ],
  },
  {
    type: 'solo_parent',
    label: 'Solo Parent ID',
    patterns: [
      /^solo[\s-]+parents?\b/im,
      /\bsolo[ -]+parents?[ -]+(?:ID|identification card)\b/i,
      /^SPIC\b(?=[ :#.]|$)/im,
    ],
  },
  {
    type: 'passport',
    label: 'Philippine Passport',
    patterns: [/\b(?:passport|pasaporte)\b/i, /^P\s*<\s*PHL/im],
    issuer: /\b(?:Philippine passport|Republic of the Philippines|Republika ng Pilipinas|PHL)\b|^P\s*<\s*PHL/im,
  },
  {
    type: 'umid_sss_gsis',
    label: 'UMID / SSS / GSIS ID',
    patterns: [UMID_TITLE, SSS_TITLE, GSIS_TITLE],
  },
  {
    type: 'voters',
    label: "Voter's ID",
    patterns: [
      /\bvoter['’]?s?\s+(?:identification(?: card)?|ID)\b/i,
      /\b(?:commission on elections|comelec|komisyon sa mga halalan)\b[\s\S]{0,600}\bV\.?\s*I\.?\s*N\b/i,
      /\b(?:kard|ID) ng botante\b/i,
    ],
  },
  {
    type: 'prc',
    label: 'PRC ID',
    patterns: [
      /\bprofessional\s+(?:regulation commission|identification card)\b/i,
      /^P\.?R\.?C\.? (?:ID|PIC|professional identification card)\b/im,
    ],
  },
];

const UNSUPPORTED_ID_PATTERNS = [
  { label: 'Postal ID', pattern: /\bpostal identification\b|\bpostal id\b/i },
  { label: 'Barangay ID', pattern: /\bbarangay (?:identification|id)\b/i },
  { label: 'Barangay Certificate', pattern: /\bcertificate of residency\b|\bbarangay certificate\b/i },
];

function cleanLine(value) {
  return String(value || '')
    .replace(/[|]/g, 'I')
    .replace(/\s+/g, ' ')
    .trim();
}

export function normalizeIdentityName(value) {
  return String(value || '')
    .normalize('NFKD')
    .replace(/[\u0300-\u036f]/g, '')
    .toUpperCase()
    .replace(/[^A-Z\s]/g, ' ')
    .replace(/\b(?:JR|SR|II|III|IV)\b/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

function nameTokens(value) {
  return new Set(normalizeIdentityName(value).split(' ').filter((token) => token.length > 1));
}

export function namesMatch(extractedName, profile = {}) {
  const extracted = nameTokens(extractedName);
  const firstTokens = [...nameTokens(profile.firstName)];
  const lastTokens = [...nameTokens(profile.lastName)];
  if (!extracted.size || !firstTokens.length || !lastTokens.length) return false;
  return firstTokens.every((token) => extracted.has(token)) && lastTokens.every((token) => extracted.has(token));
}


export function identityTextMatchesProfileName(rawText, profile = {}) {
  return namesMatch(rawText, profile);
}

export function identityTextContainsBirthDate(rawText, expectedBirthDate) {
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(String(expectedBirthDate || '').trim());
  if (!match) return false;
  const [, year, month, day] = match;
  const text = String(rawText || '');
  return (
    new RegExp(`\\b${year}\\D{0,5}${month}\\D{0,5}${day}\\b`).test(text) ||
    new RegExp(`\\b${day}\\D{0,5}${month}\\D{0,5}${year}\\b`).test(text)
  );
}

function toIsoDate(year, month, day) {
  const y = Number(year);
  const m = Number(month);
  const d = Number(day);
  if (y < 1900 || y > new Date().getFullYear() || m < 1 || m > 12 || d < 1 || d > 31) return '';
  const date = new Date(Date.UTC(y, m - 1, d));
  if (date.getUTCFullYear() !== y || date.getUTCMonth() !== m - 1 || date.getUTCDate() !== d) return '';
  return `${String(y).padStart(4, '0')}-${String(m).padStart(2, '0')}-${String(d).padStart(2, '0')}`;
}

export function parseIdentityDate(value) {
  const text = cleanLine(value).replace(/[,]/g, ' ');
  let match = text.match(/\b(19\d{2}|20\d{2})[-/.](0?[1-9]|1[0-2])[-/.]([0-2]?\d|3[01])\b/);
  if (match) return toIsoDate(match[1], match[2], match[3]);

  match = text.match(/\b([0-2]?\d|3[01])[-/.](0?[1-9]|1[0-2])[-/.](19\d{2}|20\d{2})\b/);
  if (match) return toIsoDate(match[3], match[2], match[1]);

  match = text.match(
    /\b([0-2]?\d|3[01])\s+(JAN(?:UARY)?|FEB(?:RUARY)?|MAR(?:CH)?|APR(?:IL)?|MAY|JUN(?:E)?|JUL(?:Y)?|AUG(?:UST)?|SEP(?:T|TEMBER)?|OCT(?:OBER)?|NOV(?:EMBER)?|DEC(?:EMBER)?)\s+(19\d{2}|20\d{2})\b/i,
  );
  if (match) return toIsoDate(match[3], DATE_MONTHS[match[2].toLowerCase()], match[1]);

  match = text.match(
    /\b(JAN(?:UARY)?|FEB(?:RUARY)?|MAR(?:CH)?|APR(?:IL)?|MAY|JUN(?:E)?|JUL(?:Y)?|AUG(?:UST)?|SEP(?:T|TEMBER)?|OCT(?:OBER)?|NOV(?:EMBER)?|DEC(?:EMBER)?)\s+([0-2]?\d|3[01])\s+(19\d{2}|20\d{2})\b/i,
  );
  if (match) return toIsoDate(match[3], DATE_MONTHS[match[1].toLowerCase()], match[2]);
  return '';
}

function valueAfterLabel(lines, labelPattern, { maxLookahead = 1 } = {}) {
  for (let index = 0; index < lines.length; index += 1) {
    const line = lines[index];
    const match = line.match(labelPattern);
    if (!match) continue;
    const sameLine = cleanLine(match.groups?.value || match[1] || '');
    if (sameLine) return sameLine;
    for (let offset = 1; offset <= maxLookahead; offset += 1) {
      const candidate = cleanLine(lines[index + offset]);
      if (candidate && !/^(?:name|surname|last name|given names?|first name|date of birth|birth date|id no|license no)\b/i.test(candidate)) {
        return candidate;
      }
    }
  }
  return '';
}

function sanitizeName(value) {
  return cleanLine(value)
    .replace(/^(?:NAME|FULL NAME|SURNAME|LAST NAME|GIVEN NAMES?|FIRST NAME)\s*[:.-]?\s*/i, '')
    .replace(/\b(?:SEX|NATIONALITY|DATE OF BIRTH|BIRTH DATE|DOB|ADDRESS)\b.*$/i, '')
    .replace(/[^A-Za-zÀ-ÿ' .,-]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

function sanitizeIdNumber(value) {
  const candidate = cleanLine(value)
    .replace(/^(?:ID|CARD|LICENSE|LICENCE|PASSPORT|REGISTRATION|CRN|SSS|GSIS|PCN)\s*(?:NO|NUMBER|#)?\s*[:.-]?\s*/i, '')
    .split(/\s{2,}/)[0]
    .replace(/[^A-Za-z0-9-]/g, '');
  return /[0-9]/.test(candidate) && candidate.length >= 5 ? candidate.toUpperCase() : '';
}

// PhilID and LGU cards have distinct grouping and prefix rules.
// A beneficiary's sector is never a document type.
const CARD_PROFILES = {
  philsys: {
    label: /^(?:P\.?\s*C\.?\s*N|(?:PHIL\s*SYS|(?:PHILIPPINE\s+)?NATIONAL\s+ID|PHIL\s*ID)(?:\s+CARD)?)\b/i,
    grouped: /^\d{4}(?:[- ]\d{4}){3}$/,
    groups: /^(\d{4})(\d{4})(\d{4})(\d{4})$/,
  },
  pwd: {
    label: /^(?:P\.?\s*W\.?\s*D|PDAO|PERSONS?\s+WITH\s+DISABILIT(?:Y|IES))(?:[ -]+(?:ID|CARD))?\b/i,
    prefix: /^(?:PWD|PDAO)(?=[- \d])/,
    grouped: /^\d{2}[- ]\d{4}[- ]\d{3}[- ]\d{7}$/,
    groups: /^(\d{2})(\d{4})(\d{3})(\d{7})$/,
  },
  senior_citizen: {
    label: /^(?:OSCA|SCID|SC|SENIOR\s+CITIZENS?)(?:[ -]+(?:ID|CARD))?\b/i,
    prefix: /^(?:OSCA|SCID|SC)(?=[- \d])/,
  },
  solo_parent: {
    label: /^(?:SPIC|SP|SOLO[ -]+PARENTS?)(?:[ -]+(?:ID|CARD|REG(?:ISTRATION)?))?\b/i,
    prefix: /^(?:SPIC|SP)(?=[- \d])/,
  },
};

const NUMBER_LABEL = /^(?:NO\.?|NUMBER|NUMERO|BLG\.?|BILANG|#)(?=$|[\s:.#-]|\d)/i;
const GENERAL_ID_LABEL = /^(?:(?:I\.?\s*D\.?(?:\s+CARD)?|CARD)\s*(?:NO\.?|NUMBER|#|BLG\.?)|(?:NUMERO|BILANG|BLG\.?)\s+(?:NG\s+)?ID\b)/i;
const OTHER_NUMBER_LABEL = /\b(?:loan|voucher|invoice|receipt|ref(?:erence)?|transaction|tracking|application|serial|control|account|bank|credit|debit|payment|atm|mobile|tel(?:ephone)?|contact|phone|hotline|tin|tax|psn|address|qr|barcode|zip|postal|member(?:ship)?)\b/i;
const OTHER_PERSON = /\b(?:dependents?|children|child|guardian|caregiver|representative|spouse|contact person|emergency contact|name of (?:the )?(?:mother|father|parent)|(?:mother|father)(?:['’]s)? name|in case of emergency|person to (?:contact|notify)|tax claimant|mga anak|tagapag-alaga|benepisyaryo ng pamilya|beneficiar(?:y|ies)|in case of accident|sa oras ng kagipitan|pangalan ng (?:ina|ama|asawa|tagapag-alaga|kinatawan|anak)|name of (?:employer|nominee)|authorized signatory)\b/i;

function cardLines(text) {
  return text.split(/\n+/).map((line) => line
    .replace(/[０-９]/g, (digit) => String(digit.charCodeAt(0) - 0xff10))
    .replace(/[‐‑‒–—−﹣－]/g, '-')
    .replace(/：/g, ':')
    .replace(/^last\s*name[ ,/]+first\s*name[ ,/]+middle\s*name\b\s*[:.-]?\s*/i, 'Name: ')
    .replace(/^(?:SEX|KASARIAN)\s*[:.-]?\s*(?:M|F|MALE|FEMALE)\s+(?=(?:DATE OF BIRTH|BIRTH DATE|DOB|PETSA NG KAPANGANAKAN)\b)/i, '')
    .replace(/\bI\.\s*D\b\.?/gi, 'ID')
    .replace(/\s+/g, ' ')
    .trim()).filter(Boolean);
}

function numberField(line, profile) {
  const general = line.match(GENERAL_ID_LABEL);
  const specific = line.match(profile.label);
  if (!general && !specific) return null;
  let rest = line.slice((general || specific)[0].length).trim().replace(/^\.\s*/, '');
  const marker = rest.match(NUMBER_LABEL);
  if (marker) rest = rest.slice(marker[0].length).trim();
  // A title such as "PWD ID" alone does not label the following line.
  if (!general && !marker && !/^P\.?\s*C\.?\s*N\b/i.test(line) && !/^[:#]/.test(rest)) return null;
  return rest.replace(/^[.:#-]\s*/, '').trim();
}

function readCardNumber(value, profile, labeled) {
  const number = value.toUpperCase().replace(/\s*-\s*/g, '-');
  if (profile.groups && (profile.grouped.test(number) || (labeled && /^\d{16}$/.test(number)))) {
    const digits = number.replace(/[- ]/g, '');
    return digits.replace(profile.groups, '$1-$2-$3-$4');
  }
  if (!profile.prefix) return ''; // PhilSys requires a complete 16-digit card number.

  // Locally issued cards may have a printed series, LGU code or issue year.
  // Never truncate longer values or infer letters or digits from OCR lookalikes.
  const prefix = number.match(profile.prefix)?.[0];
  if (prefix) {
    const serial = number.slice(prefix.length).replace(/^[- ]/, '');
    if (/^(?:[A-Z]{2,6}[- ])?(?:(?:19|20)\d{2}[- ])?\d{4,8}$/.test(serial)) {
      return number.replace(/ /g, '-');
    }
    return '';
  }
  if (!labeled) return '';
  // A generic LGU series must not reinterpret another document's prefix.
  if (Object.values(CARD_PROFILES).some((card) => card.prefix?.test(number))) return '';
  if (/^(?:PCN|CRN|SSS|GSIS|UMID|PRC|LTO)-/.test(number)) return '';
  // Accept an explicit LGU series and year only under a number label.
  if (/^[A-Z]{2,5}-(?:19|20)\d{2}-\d{4,8}$/.test(number) && !OTHER_NUMBER_LABEL.test(number)) {
    return number;
  }
  if (/^(?:19|20)\d{2}(?:0[1-9]|1[0-2])(?:[0-2]\d|3[01])$/.test(number)) return '';
  if (/^\d{5,10}$/.test(number) || /^(?:19|20)\d{2}-\d{4,8}$/.test(number)) return number;
  return '';
}

function extractCardNumber(sides, rule) {
  const profile = CARD_PROFILES[rule.type];
  const candidates = new Set();
  let anchored = false;
  let malformed = false;
  for (const lines of sides) {
    const identifiedSide = rule.patterns.some((pattern) => pattern.test(lines.join('\n')));
    for (let i = 0; i < lines.length; i += 1) {
      const value = numberField(lines[i], profile);
      const labeled = value !== null;
      const previous = lines[i - 1] || '';
      if ((!labeled || GENERAL_ID_LABEL.test(lines[i])) && OTHER_NUMBER_LABEL.test(previous)) continue;
      // Only look ahead on the same side and only after an actual number label.
      const candidate = labeled ? (value || lines[i + 1] || '') : lines[i];
      const number = readCardNumber(candidate, profile, labeled);
      if (number) {
        // A bare value on an unclassified side may contradict the other side,
        // but cannot establish the number by itself.
        candidates.add(number);
        if (identifiedSide || labeled) anchored = true;
      } else if (labeled && /\d/.test(candidate)) {
        malformed = true;
      }
    }
  }
  return anchored && candidates.size === 1 && !malformed ? [...candidates][0] : '';
}

const HOLDER_LABELS = {
  last: /^(?:APELYIDO|SURNAME|LAST\s*NAME)\b/i,
  first: /^(?:MGA\s+PANGALAN|GIVEN\s*NAMES?|FIRST\s*NAME|PANGALANG\s+IBINIGAY)\b/i,
  full: /^(?:BUONG\s+PANGALAN|PANGALAN(?: NG BOTANTE)?|FULL\s*NAME|NAME(?: OF (?:THE )?VOTER)?)\b/i,
  birth: /^(?:PETSA\s+NG\s+KAPANGANAKAN|ARAW\s+NG\s+KAPANGANAKAN|DATE\s*OF\s*BIRTH|BIRTH\s*DATE|D\.?O\.?B)\b/i,
};
const FILIPINO_MONTHS = {
  enero: 'jan', pebrero: 'feb', marso: 'mar', abril: 'apr', mayo: 'may', hunyo: 'jun',
  hulyo: 'jul', agosto: 'aug', setyembre: 'sep', oktubre: 'oct', nobyembre: 'nov', disyembre: 'dec',
};

function holderDate(value, order) {
  // Respect an explicit layout hint without swapping an ambiguous date to
  // make it match Step 2. Unhinted values retain the existing date convention.
  if (order) {
    const parts = value.replace(/ /g, '').match(/^(\d{1,4})[./-](\d{1,2})[./-](\d{1,4})$/);
    if (!parts) return '';
    const [, a, b, c] = parts;
    if (order === 'YYYY') return a.length === 4 && c.length <= 2 ? toIsoDate(a, b, c) : '';
    if (c.length !== 4 || a.length > 2) return '';
    return order === 'MM' ? toIsoDate(c, a, b) : toIsoDate(c, b, a);
  }
  if (/\b(?:issu(?:e|ed|ance)|expir\w*|valid(?:ity)?|renewal|registration|registered|pagkakaloob|pagkakabigay|pagkawalang bisa|pagpaparehistro|address|tirahan|precinct)\b/i.test(value)) return '';
  if ((value.match(/\b(?:19|20)\d{2}\b/g) || []).length !== 1) return '';
  const text = value.toLowerCase()
    .replace(/\s*([./-])\s*/g, '$1')
    .replace(/\b[a-z]+\b/g, (word) => Object.hasOwn(FILIPINO_MONTHS, word) ? FILIPINO_MONTHS[word] : word);
  return parseIdentityDate(text);
}

function holderField(line) {
  for (const [field, label] of Object.entries(HOLDER_LABELS)) {
    const match = line.match(label);
    if (!match) continue;
    // Apelyido / Last Name, Date of Birth (Petsa ng Kapanganakan), etc.
    let value = line.slice(match[0].length).trim();
    if (field === 'birth') {
      const hint = value.match(/^:?\s*\(?(MM[./-]DD[./-]YYYY|DD[./-]MM[./-]YYYY|YYYY[./-]MM[./-]DD)\)?\s*:?\s*/i);
      if (hint) return { field, order: hint[1].toUpperCase().split(/[./-]/)[0], value: value.slice(hint[0].length) };
    }
    if (field === 'full' && /^[/|(]\s*(?:GIVEN NAMES?|FIRST NAME)\b/i.test(value)) {
      return { field: 'first', value: value.replace(/^[/|(]\s*(?:GIVEN NAMES?|FIRST NAME)\)?\s*[:.-]?\s*/i, '') };
    }
    if (/^[/|(]/.test(value)) {
      value = value.slice(1).trim().replace(label, '').replace(/^\)/, '').trim();
    }
    if (field === 'full' && /^\b(?:last name|surname)\b.*\b(?:first name|given names?)\b/i.test(value)) {
      return { field, value: '' };
    }
    return { field, value: value.replace(/^[.:-]\s*/, '') };
  }
  return null;
}

function extractHolder(sides, profile) {
  let hasNameLabel = false;
  const names = new Map();
  const dates = new Set();
  for (const lines of sides) {
    const first = new Set();
    const last = new Set();
    for (let i = 0; i < lines.length; i += 1) {
      const entry = holderField(lines[i]);
      if (!entry) continue;
      if (entry.field !== 'birth') hasNameLabel = true;
      const value = entry.value || lines[i + 1];
      if (!value || holderField(value)) continue;
      if (entry.field === 'birth') {
        const date = holderDate(value, entry.order);
        if (date) dates.add(date);
        continue;
      }
      if (/\d|\b(?:MIDDLE NAME|GITNANG APELYIDO|NATIONALITY|ADDRESS|SIGNATURE|SEX|MAYOR|DATE ISSUED|TIRAHAN|TANGGAPAN|ISSUING AUTHORITY)\b/i.test(value)) continue;
      const name = sanitizeName(value);
      if (!normalizeIdentityName(name)) continue;
      if (entry.field === 'first') first.add(name);
      if (entry.field === 'last') last.add(name);
      if (entry.field === 'full' && nameTokens(name).size >= 2) names.set(normalizeIdentityName(name), name);
    }
    if (first.size === 1 && last.size === 1) {
      const name = [...first][0] + ' ' + [...last][0];
      names.set(normalizeIdentityName(name), name);
    }
    if (first.size > 1 || last.size > 1) return { fullName: '', birthDate: '' };
  }
  // Some LGUs print just the holder's name under the photo. Never rebuild
  // a name from unrelated lines or override a labeled name that did not match.
  if (!hasNameLabel) {
    const otherField = /\b(?:address|tirahan|issued|signature|signatory|mayor|officer|chairman|chairperson|registrar|employer|place of birth)\b/i;
    for (const [i, line] of sides[0].entries()) {
      if (otherField.test(line) || otherField.test(sides[0][i - 1] || '')) continue;
      if (/^[A-Za-zÀ-ÿ' .,-]+$/.test(line) && namesMatch(line, profile)) names.set(normalizeIdentityName(line), line);
    }
  }
  return {
    fullName: names.size === 1 ? [...names.values()][0] : '',
    birthDate: dates.size === 1 ? [...dates][0] : '',
  };
}

// These identifiers require a specific document title and their own field labels.
// Keep the entire value as text so leading zeroes and check digits survive.
const DOCUMENT_NUMBERS = {
  voters: {
    label: /^(?:V\.?\s*I\.?\s*N\.?|(?:VOTER['’]?S? (?:ID|IDENTIFICATION)|ID)\s*(?:NO\.?|NUMBER|#)|(?:NUMERO|BILANG|BLG\.?) NG BOTANTE)(?=$|[ .:#-]|\d)/i,
    standalone: /^\d{4}-\d{4}[A-Z]-[A-L]\d{4}[A-Z]{3}$/,
    read(value, label) {
      // Keep the original fixture's explicitly labeled local ID separate from
      // the three-part VIN. A partial VIN or a precinct cannot supply it.
      if (/^ID\b/i.test(label || '') && /^\d{4}-\d{4}$/.test(value)) return value;
      const match = value.match(/^(\d{4})[- ]?(\d{4}[A-Z])[- ]?([A-L](?:0[1-9]|[12]\d|3[01])\d{2}[A-Z]{3})$/);
      return match ? match.slice(1).join('-') : '';
    },
  },
  prc: {
    label: /^(?:(?:PRC\s+)?(?:REG(?:ISTRATION)?\.?|LICEN[CS]E|PIC)\s*(?:NO\.?|NUMBER|#|BLG\.?)|PRC (?:NO\.?|NUMBER)|(?:NUMERO|BILANG|BLG\.?) NG REHISTRO)(?=$|[ .:#-]|\d)/i,
    read(value) {
      const digits = value.replace(/ /g, '');
      return /^\d{7}$/.test(digits) ? digits : '';
    },
  },

  // CRN, SS number and GSIS ID have distinct lengths. A GSIS Business
  // Partner number, bank card number or SSS loan reference cannot substitute.
  umid: {
    label: /^(?:C\.?\s*R\.?\s*N\.?(?:\s*(?:NO\.?|NUMBER|#))?|COMMON\s+REFERENCE\s+(?:NO\.?|NUMBER|#)|UMID\s+(?:CRN|NO\.?|NUMBER)|NUMERO NG UMID)(?=$|[ .:#-]|\d)/i,
    standalone: /^\d{4}-\d{7}-\d$/,
    read(value) {
      const match = value.match(/^(\d{4})[- ]?(\d{7})[- ]?(\d)$/);
      return match ? match.slice(1).join('-') : '';
    },
  },
  sss: {
    label: /^(?:(?:S\.?\s*S\.?(?:\s*S\.?)?|SOCIAL SECURITY)(?: ID)?\s*(?:NO\.?|NUMBER|#|BLG\.?)|SSN|(?:NUMERO|BILANG|BLG\.?) (?:NG )?SSS?)(?=$|[ .:#-]|\d)/i,
    standalone: /^\d{2}-\d{7}-\d$/,
    read(value) {
      const match = value.match(/^(\d{2})[- ]?(\d{7})[- ]?(\d)$/);
      return match ? match.slice(1).join('-') : '';
    },
  },
  gsis: {
    label: /^(?:G\.?S\.?I\.?S\.?(?: ID)?\s*(?:NO\.?|NUMBER|#|BLG\.?)|(?:NUMERO|BILANG|BLG\.?) (?:NG )?GSIS ID)(?=$|[ .:#-]|\d)/i,
    read(value) {
      const digits = value.replace(/ /g, '');
      return /^\d{11}$/.test(digits) ? digits : '';
    },
  },

  passport: {
    label: /^(?:(?:PASSPORT|PASAPORTE)\s*(?:NO\.?|NUMBER|#|BLG\.?)|(?:BLG\.?|NUMERO|BILANG)\s+(?:NG\s+)?PASAPORTE)/i,
    read(value) {
      const code = value.replace(/ /g, '');
      return /^(?:[A-Z]\d{7}[A-Z]|[A-Z]{2}\d{7})$/.test(code) ? code : '';
    },
  },
  drivers_license: {
    label: /^(?:(?:(?:DRIVER['’]?S?\s+)?LICEN[CS]E|DL|LISENS[IY]A)\s*(?:NO\.?|NUMBER|#|BLG\.?)|(?:BLG\.?|NUMERO|BILANG)\s+(?:NG\s+)?LISENS[IY]A)/i,
    read(value) {
      const match = value.match(/^([A-Z] ?\d{2})[- ]?(\d{2})[- ]?(\d{6})$/);
      return match ? [match[1].replace(' ', ''), match[2], match[3]].join('-') : '';
    },
    standalone: /^[A-Z]\d{2}-\d{2}-\d{6}$/,
  },
};

// On PRC cards registration and validity dates may share a row with the
// registration number. Only the printed first column is an identifier.
function professionalRows(lines) {
  return lines.map((line, i) => {
    if (!/^reg(?:istration)?\.? (?:no\.?|number) (?:registration date|date of registration)(?: valid until)?$/i.test(line)) return line;
    const row = lines[i + 1]?.match(/^(\d{7})(?: \d{1,4}[./-]\d{1,2}[./-]\d{1,4}){1,2}$/);
    return row ? 'Registration No: ' + row[1] : line;
  });
}

// LTO prints several headings above a single row of values. Read only the
// matching column, never a date from a later issuance or expiry section.
function licenseRows(lines) {
  return lines.map((line, i) => {
    if (/^(?:nationality\s+)?(?:sex\s+)?date of birth(?:\s+weight\b.*)?$/i.test(line)) {
      let j = i + 1;
      if (/^(?:PHL|FILIPINO)$/i.test(lines[j])) j++;
      if (/^[MFX]$/i.test(lines[j])) j++;
      const date = lines[j]?.match(/^(?:(?:PHL|FILIPINO) )?(?:[MFX] )?(\d{4} *[./-] *\d{1,2} *[./-] *\d{1,2})(?: \d{1,3}(?:\.\d+)?){0,2}$/i);
      if (date) return 'Date of Birth: ' + date[1];
    }
    if (/^(?:DL|licen[cs]e) (?:no\.?|number) (?:expiration|expiry) date(?: agency code)?$/i.test(line)) {
      const row = lines[i + 1] || '';
      return 'License No: ' + row.replace(/ +\d{4} *[./-] *\d{1,2} *[./-] *\d{1,2}(?: +[A-Z]\d{2})?$/i, '');
    }
    return line;
  });
}

// ICAO TD3 positions 1-9 and 14-19 on the second row have separate check
// digits. The two-digit year can corroborate a printed DOB, never supply it.
function mrzDigit(value) {
  const weights = [7, 3, 1];
  let sum = 0;
  for (let i = 0; i < value.length; i++) {
    sum += parseInt(value[i], 36) * weights[i % 3];
  }
  return String(sum % 10);
}

function readPassportRows(lines, holder, candidates) {
  for (let i = 0; i + 1 < lines.length; i++) {
    const top = lines[i].replace(/ /g, '').toUpperCase();
    if (!/^P<PHL[A-Z<]{39}$/.test(top)) continue;
    const row = lines[i + 1].replace(/ /g, '').toUpperCase();
    if (!/^[A-Z0-9]{9}\dPHL\d{7}[MFX<]\d{7}[A-Z0-9<]{15}\d$/.test(row)) continue;
    const number = DOCUMENT_NUMBERS.passport.read(row.slice(0, 9));
    const birth = row.slice(13, 19);
    if (!number || mrzDigit(number) !== row[9] || mrzDigit(birth) !== row[19]) return false;
    candidates.add(number);
    const [family, given] = top.slice(5).split('<<');
    if (family && given && holder.fullName) {
      const printed = nameTokens(holder.fullName);
      const encoded = nameTokens(family + ' ' + given);
      if ([...printed].some((token) => !encoded.has(token))) holder.fullName = '';
    }
    if (holder.birthDate && holder.birthDate.slice(2).replace(/-/g, '') !== birth) holder.birthDate = '';
  }
  return true;
}

function extractDocumentNumber(sides, rule, format, holder) {
  const candidates = new Set();
  let anchored = false;
  for (const lines of sides) {
    const identified = rule.patterns.some((pattern) => pattern.test(lines.join('\n')));
    if (rule.type === 'passport') {
      if (!readPassportRows(lines, holder, candidates)) return '';
      if (candidates.size) anchored = true;
    }
    for (let i = 0; i < lines.length; i++) {
      const label = lines[i].match(format.label);
      let value = lines[i];
      if (label) {
        value = value.slice(label[0].length).trim();
        // Repeated English/Filipino labels can share one value.
        if (/^[/|]/.test(value)) value = value.slice(1).trim().replace(format.label, '');
        value = value.replace(/^[. :#-]+/, '');
        const index = value ? i : i + 1;
        value ||= lines[index] || '';
        // OCR may wrap an explicitly hyphenated identifier on this same side.
        const continuation = lines[index + 1] || '';
        if (value.endsWith('-') && /^[A-Z0-9-]+$/i.test(continuation)) value += continuation;
      }
      value = value.toUpperCase().replace(/\s*-\s*/g, '-');
      if (!label) {
        if (!format.standalone?.test(value)) continue;
        const previous = lines[i - 1] || '';
        if (OTHER_NUMBER_LABEL.test(previous) || /\b(?:BP|business partner|precinct|CRN|SSN|VIN|employer|tirahan)\b|(?:\bno\.?|\bnumber|#)\s*:?$/i.test(previous)) continue;
      }
      const number = format.read(value, label?.[0]);
      if (!number) {
        if (label && /\d/.test(value)) return '';
        continue;
      }
      candidates.add(number);
      // Only a voter card's own side can establish the legacy ID No.
      // format. A number on an unrelated reverse cannot establish it.
      const legacyVoterId = rule.type === 'voters' && /^\d{4}-\d{4}$/.test(number);
      if (identified || (label && !legacyVoterId)) anchored = true;
    }
  }
  return anchored && candidates.size === 1 ? [...candidates][0] : '';
}

function extractCardFields(sides, rule, profile, documentProfile) {
  // Do not borrow names, dates or numbers from dependent/guardian tables.
  const holderSides = sides.map((lines) => {
    const end = lines.findIndex((line) => OTHER_PERSON.test(line));
    const primary = end < 0 ? lines : lines.slice(0, end);
    if (rule.type === 'drivers_license') return licenseRows(primary);
    if (rule.type === 'prc') return professionalRows(primary);
    return primary;
  });
  const holder = extractHolder(holderSides, profile);
  const format = DOCUMENT_NUMBERS[documentProfile];
  const idNumber = format
    ? extractDocumentNumber(holderSides, rule, format, holder)
    : extractCardNumber(holderSides, rule);
  return { ...holder, idNumber };
}

function extractOptionalFields(lines) {
  const nationality = valueAfterLabel(lines, /^(?:NATIONALITY|CITIZENSHIP)\s*[:.-]?\s*(?<value>.*)$/i);
  const sex = valueAfterLabel(lines, /^(?:SEX|GENDER)\s*[:.-]?\s*(?<value>.*)$/i);
  const address = valueAfterLabel(lines, /^ADDRESS\s*[:.-]?\s*(?<value>.*)$/i, { maxLookahead: 2 });
  const expiryRaw = valueAfterLabel(
    lines,
    /^(?:DATE\s*OF\s*EXPIRY|EXPIRY\s*DATE|EXPIRATION\s*DATE|VALID\s*UNTIL)\s*[:.-]?\s*(?<value>.*)$/i,
  );
  return {
    ...(nationality ? { nationality } : {}),
    ...(sex ? { sex } : {}),
    ...(address ? { address } : {}),
    ...(parseIdentityDate(expiryRaw) ? { expiryDate: parseIdentityDate(expiryRaw) } : {}),
  };
}

export function maskIdNumber(value) {
  const normalized = sanitizeIdNumber(value);
  if (!normalized) return '';
  const visible = normalized.replace(/-/g, '').slice(-4);
  return `${'*'.repeat(Math.max(4, normalized.replace(/-/g, '').length - 4))}${visible}`;
}

export function parsePhilippineIdentityText(rawText, reverseText = '', profile = {}) {
  const sides = [rawText, reverseText].map((side) => String(side || '').replace(/\r/g, '\n').trim());
  const text = sides.filter(Boolean).join('\n');
  const lines = text.split(/\n+/).map(cleanLine).filter(Boolean);
  const normalized = sides.map(cardLines);
  const headings = normalized.map((side) => side.join('\n'));
  const unsupported = UNSUPPORTED_ID_PATTERNS.find(({ pattern }) => pattern.test(headings.join('\n')));
  if (unsupported) {
    return { supported: false, unsupportedLabel: unsupported.label, idType: null, fields: {}, missingFields: [] };
  }

  const matches = SUPPORTED_ID_RULES.filter(({ patterns }) =>
    patterns.some((pattern) => headings.some((side) => pattern.test(side))),
  );
  const rule = matches[0];
  const missingIssuer = rule?.issuer && !headings.some((side) =>
    rule.issuer.test(side) && rule.patterns.some((pattern) => pattern.test(side)),
  );
  const documentProfile = rule?.type === 'umid_sss_gsis' ? socialProfile(headings) : rule?.type;
  const otherForm = headings.some((side) =>
    /^(?:TIN|taxpayer identification|philhealth|philippine health insurance) (?:ID|identification card|card)\b/im.test(side) ||
    /^(?:(?:SSS|GSIS|LTO|PRC|COMELEC) )?(?:application form|registration form|personal record|statement of account|contribution history|loan statement|official receipt|certificate of registration|voter['’]?s certification)\b/im.test(side),
  );
  if (matches.length !== 1 || missingIssuer || otherForm || !(CARD_PROFILES[documentProfile] || DOCUMENT_NUMBERS[documentProfile])) {
    return { supported: false, unsupportedLabel: '', idType: null, fields: {}, missingFields: [] };
  }

  const identity = extractCardFields(normalized, rule, profile, documentProfile);
  const fields = { ...identity, ...extractOptionalFields(lines) };
  const missingFields = [
    !fields.fullName && 'fullName',
    !fields.idNumber && 'idNumber',
    !fields.birthDate && 'birthDate',
  ].filter(Boolean);

  return {
    supported: true,
    idType: rule.type,
    idTypeLabel: rule.label,
    documentProfile,
    holderOnly: true,
    fields,
    missingFields,
  };
}

export function missingIdentityMessage({ idType, missingFields }) {
  if (missingFields.length === 1 && missingFields[0] === 'idNumber') {
    const guidance = idType === 'philsys'
      ? 'Check that all four groups of digits on the front are visible.'
      : 'Check that the full number is visible and both images are of the same ID.';
    return "We couldn't identify a single complete ID number. " + guidance + ' If it is visible, ask barangay staff for help.';
  }
  const labels = { fullName: 'full name', idNumber: 'ID number', birthDate: 'date of birth' };
  const fields = missingFields.map((key) => labels[key]).join(' and ');
  return "We couldn't identify the cardholder's " + fields + '. Check both sides of the ID. If the details are visible, ask barangay staff for help.';
}

export const SUPPORTED_ID_TYPES = SUPPORTED_ID_RULES.map(({ type, label }) => ({ type, label }));
