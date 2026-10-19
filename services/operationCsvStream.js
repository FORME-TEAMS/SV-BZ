const fs = require('fs');
const crypto = require('crypto');
const { TextDecoder } = require('util');
const { fail } = require('./operationImportFormat');
// Bound a single decoded record too, including ignored columns and quoted newlines.
const MAX_RECORD = 1024 * 1024;
async function inspect(file, { checksum, maxBytes = Infinity } = {}) {
  const hash = crypto.createHash('sha256'), utf8 = new TextDecoder('utf-8', { fatal:true });
  let prefix, validUtf8 = true, bytes = 0;
  for await (const chunk of fs.createReadStream(file)) {
    bytes += chunk.length;
    if (bytes > maxBytes) throw fail('Размер файла не должен превышать 50 МБ.');
    if (!prefix) prefix = chunk.subarray(0,200);
    hash.update(chunk);
    if (validUtf8) try { utf8.decode(chunk, { stream:true }); } catch (_) { validUtf8 = false; }
  }
  if (validUtf8) try { utf8.decode(); } catch (_) { validUtf8 = false; }
  if (checksum && hash.digest('hex') !== checksum) throw fail('Файл загрузки изменился. Загрузите его заново.');
  prefix = prefix || Buffer.alloc(0);
  const encoding = prefix[0] === 0xfe && prefix[1] === 0xff ? 'utf-16be' :
    (prefix[0] === 0xff && prefix[1] === 0xfe) || prefix.includes(0) ? 'utf-16le' : validUtf8 ? 'utf-8' : 'windows-1251';
  return { encoding, bytes };
}
async function* records(file, encoding, { checksum } = {}) {
  const hash = checksum ? crypto.createHash('sha256') : null;
  const decoder = new TextDecoder(encoding);
  let record = '', quoted = false, skipLF = false;
  function* consume(text) {
    let start = 0;
    for (let i=0;i<text.length;i++) {
      const char = text[i];
      if (skipLF) { skipLF = false; if (char === '\n') { start=i+1; continue; } }
      if (char === '"') quoted = !quoted;
      if (!quoted && (char === '\r' || char === '\n')) {
        const value = record + text.slice(start,i); record=''; start=i+1; skipLF=char==='\r';
        if (value.trim()) yield value;
      }
      if (record.length + i-start > MAX_RECORD) throw fail('Строка CSV превышает 1 048 576 символов. Разделите слишком длинную запись.');
    }
    record += text.slice(start);
    if (record.length > MAX_RECORD) throw fail('Строка CSV превышает 1 048 576 символов. Разделите слишком длинную запись.');
  }
  for await (const chunk of fs.createReadStream(file)) { hash?.update(chunk); yield* consume(decoder.decode(chunk,{stream:true})); }
  if (hash && hash.digest('hex') !== checksum) throw fail('Файл загрузки изменился. Загрузите его заново.');
  yield* consume(decoder.decode());
  if (quoted) throw fail('CSV содержит незакрытую кавычку или повреждённую строку');
  if (record.trim()) yield record;
}
module.exports = { inspect, records };
