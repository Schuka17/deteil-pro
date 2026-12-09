function reply(ok) {
  return ContentService.createTextOutput(JSON.stringify({ok})).setMimeType(ContentService.MimeType.JSON);
}

function doPost(e) {
  const lock = LockService.getScriptLock();
  try {
    if (!e.postData || e.postData.length > 4096) return reply(false);
    const {name, phone, service, id, consent} = JSON.parse(e.postData.contents);
    const services = ['Полировка кузова','Керамическое покрытие','Химчистка салона','Детейлинг-мойка','Нужна консультация'];
    if (typeof name !== 'string' || !name.trim() || name.length > 80 ||
        /^[=+@-]/.test(name.trim()) || /[\r\n\t]/.test(name) ||
        typeof phone !== 'string' || !/^\+?[0-9 ()-]{7,25}$/.test(phone) ||
        !/^\d{7,15}$/.test(phone.replace(/\D/g,'')) || consent !== true ||
        !services.includes(service) || typeof id !== 'string' || !/^[a-f0-9-]{36}$/i.test(id)) return reply(false);
    lock.waitLock(10000);
    const bookId = '142ypS3McasSMXWGJMcU4qqR0f79XSn7qc6rGd84S28c';
    const sheet = SpreadsheetApp.openById(bookId).getSheetByName('Заявки');
    const count = sheet.getLastRow() - 1;
    if (count && sheet.getRange(2, 6, count, 1).createTextFinder(id).matchEntireCell(true).findNext()) return reply(true);
    sheet.appendRow([new Date(), name.trim(), "'" + phone, service, 'Новая', id]);
    SpreadsheetApp.flush();
    return reply(true);
  } catch (error) {
    return reply(false);
  } finally {
    if (lock.hasLock()) lock.releaseLock();
  }
}
