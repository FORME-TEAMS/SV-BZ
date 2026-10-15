const { photoNames } = require('./reportFormDuplicateFiles');
async function rememberPhotoReferences(executor, id, record) {
  const names = photoNames(record);
  if (!names.length) return;
  await executor.query(`INSERT IGNORE INTO report_form_photo_references (filename, submission_id) VALUES ${names.map(() => '(?, ?)').join(', ')}`, names.flatMap(name => [name, id]));
}
async function backfillPhotoReferences(pool, size = 100) {
  const connection = await pool.getConnection();
  try {
    await connection.beginTransaction();
    const [[state]] = await connection.query("SELECT cursor_id, completed FROM report_form_photo_reference_state WHERE id = 1 FOR UPDATE");
    if (state.completed) { await connection.commit(); return true; }
    const [rows] = await connection.query('SELECT id, photos_json, form_lists_snapshot_json FROM report_form_submissions WHERE id > ? ORDER BY id LIMIT ? FOR UPDATE', [state.cursor_id, size]);
    for (const row of rows) await rememberPhotoReferences(connection, row.id, row);
    const completed = rows.length < size;
    await connection.query('UPDATE report_form_photo_reference_state SET cursor_id = ?, completed = ? WHERE id = 1', [rows.length ? rows.at(-1).id : state.cursor_id, completed ? 1 : 0]);
    await connection.commit(); return completed;
  } catch (error) { await connection.rollback(); throw error; }
  finally { connection.release(); }
}
module.exports = { rememberPhotoReferences, backfillPhotoReferences };
