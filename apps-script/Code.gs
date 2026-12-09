// Run once from Extensions > Apps Script in the destination spreadsheet.
function setup() {
  const book = SpreadsheetApp.getActiveSpreadsheet();
  const sheet = book.getSheetByName('Заявки') || book.insertSheet('Заявки');
  if (sheet.getLastRow() === 0) {
    sheet.appendRow(['Дата и время', 'Имя', 'Телефон', 'Услуга', 'Статус', 'ID заявки']);
    sheet.getRange('A1:F1').setBackground('#172020').setFontColor('#f6d590').setFontWeight('bold');
    sheet.setFrozenRows(1);
    sheet.getRange('A2:A').setNumberFormat('dd.MM.yyyy HH:mm:ss');
    sheet.getRange('B2:F').setNumberFormat('@');
    [180, 190, 170, 240, 130, 315].forEach((width, i) => sheet.setColumnWidth(i+1, width));
  }
  PropertiesService.getScriptProperties().setProperty('BOOK_ID', book.getId());
}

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
    const bookId = PropertiesService.getScriptProperties().getProperty('BOOK_ID');
    const sheet = SpreadsheetApp.openById(bookId).getSheetByName('Заявки');
    const count = sheet.getLastRow() - 1;
    if (count && sheet.getRange(2, 6, count, 1).createTextFinder(id).matchEntireCell(true).findNext()) return reply(true);
    sheet.appendRow([new Date(), name.trim(), phone, service, 'Новая', id]);
    SpreadsheetApp.flush();
    return reply(true);
  } catch (error) {
    return reply(false);
  } finally {
    if (lock.hasLock()) lock.releaseLock();
  }
}
