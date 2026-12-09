const menuButton = document.querySelector('.menu-toggle');
const nav = document.querySelector('.nav');

menuButton.addEventListener('click', () => {
  const opened = nav.classList.toggle('open');
  menuButton.setAttribute('aria-expanded', String(opened));
  menuButton.textContent = opened ? '×' : '☰';
});

nav.querySelectorAll('a').forEach(link => {
  link.addEventListener('click', () => {
    nav.classList.remove('open');
    menuButton.setAttribute('aria-expanded', 'false');
    menuButton.textContent = '☰';
  });
});

document.querySelectorAll('a[href^="#"]').forEach(link => {
  link.addEventListener('click', event => {
    const target = document.querySelector(link.getAttribute('href'));
    if (target) {
      event.preventDefault();
      target.scrollIntoView({ behavior: 'smooth' });
    }
  });
});

const form = document.getElementById('lead-form');
const feedback = document.getElementById('form-status');
const submit = form.querySelector('button[type="submit"]');
const endpoint = form.dataset.endpoint;
let requestId;
form.addEventListener('input', () => { requestId = undefined; });
form.addEventListener('submit', async event => {
  event.preventDefault();
  if (submit.disabled || !form.reportValidity()) return;
  if (!endpoint) {
    feedback.textContent = 'Приём заявок временно недоступен.';
    return;
  }
  const fields = Object.fromEntries(new FormData(form));
  fields.consent = form.querySelector('input[type="checkbox"]').checked;
  requestId ||= crypto.randomUUID();
  fields.id = requestId;
  submit.disabled = true;
  feedback.textContent = 'Отправляем заявку…';
  try {
    const response = await fetch(endpoint, {
      method: 'POST',
      body: JSON.stringify(fields),
      signal: AbortSignal.timeout(30000)
    });
    if (!response.ok || !(await response.json()).ok) throw new Error('Unconfirmed');
    if (requestId === fields.id) {
      form.reset();
      requestId = undefined;
    }
    feedback.textContent = 'Спасибо! Заявка принята.';
  } catch {
    feedback.textContent = 'Не удалось подтвердить запись. Проверьте имя и телефон и повторите отправку.';
  } finally {
    submit.disabled = false;
  }
});
