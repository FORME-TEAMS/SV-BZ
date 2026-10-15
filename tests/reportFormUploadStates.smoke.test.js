const assert = require('assert');
const fs = require('fs');

const html = fs.readFileSync('public/report-form.html', 'utf8');
const js = fs.readFileSync('public/report-form.js', 'utf8');
const css = fs.readFileSync('public/style.css', 'utf8');

assert.ok(html.includes('accept="image/*,.heic,.heif"'));
assert.ok(html.includes('multiple'));
assert.ok(!html.includes('multiple required'));
assert.ok(html.includes('id="fileName"'));
assert.ok(html.includes('role="status" aria-live="polite"'));
assert.ok(html.includes('rf-dropzone'));
assert.ok(html.includes('rf-requirements'));
assert.ok(js.includes('Фото помещения'));
assert.ok(js.includes('Обработан'));
assert.ok(css.includes('.rf-modern-wrap'));
assert.ok(css.includes('.rf-progress-ring'));
assert.ok(css.includes('Report form hero: title/description first, progress underneath'));
assert.ok(css.includes('.rf-hero .rf-progress-card{grid-column:1/-1'));
assert.ok(css.includes('.rf-dropzone'));
assert.ok(js.includes('function validatePhotos(fileList)'));
assert.ok(js.includes('updateVoblerMode'));
assert.ok(js.includes('Причина / комментарий *'));
assert.ok(js.includes('function mergePhotoSelection(currentFiles, nextFiles)'));
assert.ok(js.includes('selectedReportPhotos = validation.files'));
assert.ok(js.includes('Можно прикрепить не больше'));
assert.ok(js.includes('можно загружать только изображения JPG, PNG, WEBP, GIF, HEIC или HEIF'));
assert.ok(js.includes('фото больше 50 МБ'));
assert.ok(js.includes("setMessage('⏳ Отправляем...', 'loading')"));
assert.ok(js.includes("const successText = result.deduplicated"));
assert.ok(js.includes('Сохранена заявка №${result.submissionId}'));
assert.ok(js.includes("setMessage(successText, 'success')"));
assert.ok(js.includes("fileName.textContent = 'Файлы не выбраны'"));
assert.ok(js.includes('renderSelectedPhotos();'));
assert.ok(css.includes('.rf-msg.is-error'));
assert.ok(css.includes('.rf-msg.is-loading'));
assert.ok(css.includes('.rf-msg.is-success'));
assert.ok(css.includes('.error-field'));

console.log('reportFormUploadStates.smoke.test.js passed');

