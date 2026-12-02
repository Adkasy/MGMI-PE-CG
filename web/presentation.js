export function parseSeedSerials(input) {
  let data;
  try { data = JSON.parse(input); }
  catch { throw new Error('Invalid JSON. Paste only the demoSerials JSON block.'); }
  if (!data || !Array.isArray(data.demoSerials) || data.demoSerials.some((row) =>
    !row || typeof row.location_code !== 'string' || !row.location_code.trim() ||
    typeof row.serial !== 'string' || !row.serial.trim())) {
    throw new Error('Expected demoSerials entries with nonempty location_code and serial strings.');
  }
  return data.demoSerials.map((row) => ({ locationCode: row.location_code.trim(), serial: row.serial.trim() }));
}

export function fillSeedSerial(serial, verifyInput, posInput) {
  // An existing POS payload must remain immutable for safe replay.
  if (posInput.readOnly || posInput.disabled || verifyInput.disabled) {
    throw new Error('Wait for processing to finish, then select a new POS transaction before changing its serial.');
  }
  verifyInput.value = serial;
  posInput.value = serial;
}

export function jsonTokens(value) {
  const source = JSON.stringify(value, null, 2) ?? 'null';
  const pattern = /"(?:\\.|[^"\\])*"|-?\d+(?:\.\d+)?(?:[eE][+-]?\d+)?|\b(?:true|false|null)\b/g;
  const tokens = [];
  let offset = 0;
  for (const match of source.matchAll(pattern)) {
    if (match.index > offset) tokens.push({ text: source.slice(offset, match.index), type: 'punctuation' });
    const text = match[0];
    const type = text.startsWith('"') ? (source.slice(match.index + text.length).trimStart().startsWith(':') ? 'key' : 'string')
      : text === 'null' ? 'null' : /^(true|false)$/.test(text) ? 'boolean' : 'number';
    tokens.push({ text, type });
    offset = match.index + text.length;
  }
  if (offset < source.length) tokens.push({ text: source.slice(offset), type: 'punctuation' });
  return tokens;
}

export function statusTone(status) {
  if (['AUTHENTIC', 'ACCEPTED'].includes(status)) return 'success';
  if (['REJECTED', 'UNKNOWN'].includes(status)) return 'danger';
  return status ? 'warning' : 'neutral';
}
