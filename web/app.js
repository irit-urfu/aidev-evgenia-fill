const root = document.querySelector('#app');
const api = '/api/v1/trips';
const state = { view: 'list', trips: [], trip: null, places: [], date: '', mode: 'new', loading: false, saving: false, error: '', affected: [], fields: {}, retry: null, requestedTripId: '', searchQuery: '' };

function html(value) {
  return String(value ?? '').replace(/[&<>"']/g, char => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[char]);
}

function dateLabel(value) {
  if (!value) return '';
  return new Intl.DateTimeFormat('ru-RU', { day: 'numeric', month: 'long', year: 'numeric', timeZone: 'UTC' }).format(new Date(`${value}T12:00:00Z`));
}

function dateShort(value) {
  return new Intl.DateTimeFormat('ru-RU', { day: 'numeric', month: 'short', timeZone: 'UTC' }).format(new Date(`${value}T12:00:00Z`));
}

function errorHtml() {
  if (!state.error) return '';
  const visits = state.affected.length ? `<ul>${state.affected.map(item => `<li>${html(dateLabel(item.date))} · ${html(item.placeName)}</li>`).join('')}</ul>` : '';
  return `<div class="alert" role="alert">${html(state.error)}${visits}${state.retry ? '<div><button class="btn btn-secondary btn-small" type="button" data-action="retry-action">Повторить</button></div>' : ''}</div>`;
}

function header(kicker, title, lead = '') {
  return `<p class="kicker">${html(kicker)}</p><h1>${html(title)}</h1>${lead ? `<p class="lead">${html(lead)}</p>` : ''}`;
}

function tripResults() {
  if (!state.trips.length) return `<div class="empty"><div class="empty-icon">✳</div><h2>Пока нет поездок</h2><p class="meta">Создайте поездку, чтобы распределить места по дням</p><button class="btn btn-primary" data-action="new-trip">Новая поездка</button></div>`;
  const query = state.searchQuery.trim().toLocaleLowerCase('ru-RU');
  const matches = state.trips.filter(item => item.name.toLocaleLowerCase('ru-RU').includes(query));
  if (!matches.length) return `<div class="empty"><h2>Поездки не найдены</h2><p class="meta">Попробуйте другое название или сбросьте поиск</p><button type="button" class="btn btn-secondary" data-action="clear-search">Сбросить поиск</button></div>`;
  return `<div class="trip-grid">${matches.map(item => `<div class="card trip-card"><span class="badge">Поездка</span><h3>${html(item.name)}</h3><p class="meta">${html(item.destination || 'Без направления')} · ${html(dateShort(item.startDate))} — ${html(dateShort(item.endDate))}</p><div class="trip-card-actions"><button type="button" class="btn btn-quiet" data-action="open" data-id="${html(item.id)}">Открыть план →</button><button type="button" class="btn btn-danger btn-small" data-action="delete-trip" data-id="${html(item.id)}" aria-label="Удалить поездку ${html(item.name)}">Удалить</button></div></div>`).join('')}</div>`;
}

function tripsPage() {
  const search = state.trips.length ? `<div class="field trip-search-field"><label for="trip-search">Поиск поездок</label><input id="trip-search" class="input" type="search" value="${html(state.searchQuery)}" placeholder="Название поездки" autocomplete="off"></div>` : '';
  const content = state.error
    ? `${errorHtml()}<button class="btn btn-secondary" data-action="reload">Повторить</button>`
    : `<div class="page-top"><div><h2>Мои поездки</h2><p class="meta">Все ваши планы в текущей сессии</p></div>${search}</div><div id="trip-results">${tripResults()}</div>`;
  return `<div class="hero"><div>${header('Ваши путешествия', 'Путешествие начинается с плана', 'Соберите места по дням, расставьте их в нужном порядке и возвращайтесь к плану в любой момент текущей сессии.')}<button class="btn btn-primary" data-action="new-trip">+ Новая поездка</button></div><div class="hero-art" aria-hidden="true"><span class="large-star">✳</span></div></div>${content}`;
}

function tripForm() {
  const editing = state.view === 'edit';
  const values = { ...(editing ? state.trip : { name: '', destination: '', startDate: '', endDate: '' }), ...state.fields };
  return `<div class="form-panel"><button class="btn btn-quiet" data-action="cancel">← Назад</button>${header(editing ? 'Настройки поездки' : 'Новая поездка', editing ? 'Редактировать поездку' : 'Куда отправимся?', editing ? 'Измените данные, сохранив уже запланированные посещения.' : 'Укажите название и даты — список дней появится автоматически.')}<div class="card"><form id="trip-form">${errorHtml()}<div class="field"><label for="trip-name">Название поездки (обязательно)</label><input class="input" id="trip-name" name="name" required maxlength="160" value="${html(values.name)}" placeholder="Выходные в Казани"></div><div class="field"><label for="trip-destination">Направление (необязательно)</label><input class="input" id="trip-destination" name="destination" maxlength="160" value="${html(values.destination)}" placeholder="Казань"></div><div class="field-grid"><div class="field"><label for="trip-start">Дата начала</label><input class="input" id="trip-start" name="startDate" type="date" required value="${html(values.startDate)}"></div><div class="field"><label for="trip-end">Дата окончания</label><input class="input" id="trip-end" name="endDate" type="date" required value="${html(values.endDate)}"></div></div><div class="form-actions"><button class="btn btn-primary" type="submit" ${state.saving ? 'disabled' : ''}>${state.saving ? 'Сохраняем…' : editing ? 'Сохранить изменения' : 'Создать поездку'}</button><button class="btn btn-secondary" type="button" data-action="cancel">Отмена</button></div></form></div></div>`;
}

function visitsForDay() {
  return state.trip.days.find(day => day.date === state.date)?.visits ?? [];
}

function tripPage() {
  const trip = state.trip;
  const visits = visitsForDay();
  const placeById = new Map(state.places.map(place => [place.id, place]));
  const days = trip.days.map(day => `<button type="button" class="day-button" data-action="day" data-date="${html(day.date)}" ${day.date === state.date ? 'aria-current="date"' : ''}>${html(dateShort(day.date))} <span class="meta">(${day.visits.length})</span></button>`).join('');
  const entries = visits.map((visit, index) => {
    const place = placeById.get(visit.placeId) || { name: 'Место' };
    return `<li class="visit-item"><span class="visit-number">${index + 1}</span><div class="visit-info"><h3>${html(place.name)}</h3>${place.address ? `<div class="meta">${html(place.address)}</div>` : ''}</div><div class="visit-actions"><button type="button" class="btn btn-secondary btn-small" aria-label="Выше: ${html(place.name)}" data-action="up" data-id="${html(visit.id)}" ${index === 0 || state.saving ? 'disabled' : ''}>↑ Выше</button><button type="button" class="btn btn-secondary btn-small" aria-label="Ниже: ${html(place.name)}" data-action="down" data-id="${html(visit.id)}" ${index === visits.length - 1 || state.saving ? 'disabled' : ''}>↓ Ниже</button><button type="button" class="btn btn-danger btn-small" aria-label="Удалить посещение: ${html(place.name)}" data-action="delete" data-id="${html(visit.id)}" ${state.saving ? 'disabled' : ''}>Удалить</button></div></li>`;
  }).join('');
  return `<button class="btn btn-quiet" data-action="back">← Все поездки</button><div class="plan-header"><div>${header('План поездки', trip.name, `${trip.destination ? `${trip.destination} · ` : ''}${dateLabel(trip.startDate)} — ${dateLabel(trip.endDate)}`)}</div><button class="btn btn-secondary" data-action="edit">Редактировать поездку</button></div>${errorHtml()}<div class="plan-layout"><aside class="card plan-sidebar" aria-label="Выбор дня"><h2>Дни поездки</h2><div class="days">${days}</div></aside><section class="card plan-main" aria-label="Маршрут дня"><div class="section-head"><div><p class="kicker">Маршрут дня</p><h2>На ${html(dateLabel(state.date))}</h2></div><button class="btn btn-primary" data-action="add">+ Добавить место</button></div>${entries ? `<ol class="visit-list">${entries}</ol>` : `<div class="empty"><div class="empty-icon">✳</div><h3>Пока нет мест на этот день</h3><p class="meta">Добавьте первое место в маршрут</p><button class="btn btn-primary" data-action="add">Добавить место</button></div>`}</section></div>`;
}

function visitForm() {
  const values = state.fields;
  const available = state.places.length > 0;
  const options = state.places.map(place => `<option value="${html(place.id)}" ${values.placeId === place.id ? 'selected' : ''}>${html(place.name)}${place.address ? ` · ${html(place.address)}` : ''}</option>`).join('');
  return `<div class="form-panel"><button class="btn btn-quiet" data-action="cancel">← К маршруту</button>${header('Маршрут дня', 'Добавить место', `Выберите день и создайте новое место или используйте уже сохранённое.`)}<div class="card"><form id="visit-form">${errorHtml()}<div class="field"><label for="visit-date">День посещения</label><select class="input" id="visit-date" name="date">${state.trip.days.map(day => `<option value="${html(day.date)}" ${day.date === (values.date || state.date) ? 'selected' : ''}>${html(dateLabel(day.date))}</option>`).join('')}</select></div><div class="field-title">Как добавить место</div><div class="radio-row"><label class="radio-label"><input type="radio" name="mode" value="new" ${state.mode === 'new' ? 'checked' : ''}>Новое место</label><label class="radio-label"><input type="radio" name="mode" value="existing" ${state.mode === 'existing' ? 'checked' : ''} ${!available ? 'disabled' : ''}>Выбрать существующее</label></div>${state.mode === 'existing' && available ? `<div class="field"><label for="place-choice">Сохранённое место</label><select class="input" id="place-choice" name="placeId" required>${options}</select></div>` : `<div class="field"><label for="place-name">Название места (обязательно)</label><input class="input" id="place-name" name="name" value="${html(values.name)}" required placeholder="Казанский кремль"></div><div class="field"><label for="place-address">Адрес (необязательно)</label><input class="input" id="place-address" name="address" value="${html(values.address)}" placeholder="Казань, Кремлёвская улица, 2"></div>`}<div class="form-actions"><button type="submit" class="btn btn-primary" ${state.saving ? 'disabled' : ''}>${state.saving ? 'Добавляем…' : 'Добавить посещение'}</button><button type="button" class="btn btn-secondary" data-action="cancel">Отмена</button></div></form></div></div>`;
}

function render() {
  root.innerHTML = state.view === 'plan' && (!state.trip || state.error === 'Не удалось загрузить план') && !state.loading ? `<div class="form-panel">${header('Ошибка загрузки', 'Не удалось загрузить план', 'Проверьте подключение и попробуйте ещё раз.')}${errorHtml()}<button class="btn btn-secondary" data-action="retry-trip">Повторить</button></div>` : state.loading ? `<p class="loading" role="status">${state.view === 'plan' ? 'Загружаем план…' : 'Загружаем поездки…'}</p>` : state.view === 'list' ? tripsPage() : state.view === 'new' || state.view === 'edit' ? tripForm() : state.view === 'add' ? visitForm() : tripPage();
}

async function request(path, method = 'GET', body) {
  const response = await fetch(path, { method, credentials: 'same-origin', ...(body === undefined ? {} : { headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) }) });
  if (response.status === 204) return undefined;
  const data = await response.json();
  if (!response.ok) {
    const error = new Error(data.error?.message || 'Не удалось сохранить изменения');
    error.details = data.error || {};
    throw error;
  }
  return data;
}

async function loadTrips() {
  state.view = 'list'; state.loading = true; state.error = ''; render();
  try { state.trips = (await request(api)).trips; }
  catch { state.error = 'Не удалось загрузить поездки'; }
  finally { state.loading = false; render(); }
}

async function loadTrip(id) {
  state.requestedTripId = id; state.view = 'plan'; state.loading = true; state.error = ''; state.retry = null; render();
  try {
    const [trip, places] = await Promise.all([request(`${api}/${id}`), request(`${api}/${id}/places`)]);
    state.trip = trip;
    state.places = places.places;
    if (!trip.days.some(day => day.date === state.date)) state.date = trip.days[0]?.date || '';
  } catch { state.error = 'Не удалось загрузить план'; }
  finally { state.loading = false; render(); }
}

async function saveTrip(form) {
  const fields = Object.fromEntries(new FormData(form));
  state.fields = fields;
  if (!fields.name.trim()) { state.error = 'Введите название поездки'; render(); return; }
  if (fields.endDate < fields.startDate) { state.error = 'Дата окончания не может быть раньше даты начала'; render(); return; }
  state.saving = true; state.error = ''; state.affected = []; render();
  try {
    const editing = state.view === 'edit';
    const trip = await request(editing ? `${api}/${state.trip.id}` : api, editing ? 'PATCH' : 'POST', fields);
    state.fields = {};
    await loadTrip(trip.id);
  } catch (error) {
    state.error = error.message || 'Не удалось сохранить изменения';
    state.affected = error.details?.affectedVisits || [];
  } finally { state.saving = false; render(); }
}

async function saveVisit(form) {
  const fields = Object.fromEntries(new FormData(form));
  state.fields = fields;
  if (state.mode === 'new' && !fields.name.trim()) { state.error = 'Введите название места'; render(); return; }
  state.saving = true; state.error = ''; render();
  try {
    const payload = state.mode === 'new'
      ? { date: fields.date, place: { name: fields.name, address: fields.address } }
      : { date: fields.date, placeId: fields.placeId };
    await request(`${api}/${state.trip.id}/visits`, 'POST', payload);
    state.date = fields.date; state.fields = {};
    await loadTrip(state.trip.id);
  } catch (error) { state.error = error.message || 'Не удалось добавить место'; }
  finally { state.saving = false; render(); }
}

async function moveVisit(id, direction) {
  const ids = visitsForDay().map(visit => visit.id);
  const at = ids.indexOf(id);
  const next = at + direction;
  if (at < 0 || next < 0 || next >= ids.length) return;
  [ids[at], ids[next]] = [ids[next], ids[at]];
  state.saving = true; state.error = ''; state.retry = null; render();
  try { await request(`${api}/${state.trip.id}/days/${state.date}/visits/order`, 'PUT', { visitIds: ids }); await loadTrip(state.trip.id); }
  catch { state.error = 'Не удалось изменить порядок'; state.retry = { action: 'move', id, direction }; }
  finally { state.saving = false; render(); }
}

async function deleteVisit(id) {
  if (!window.confirm('Удалить это посещение из маршрута? Место останется доступно.')) return;
  state.saving = true; state.error = ''; render();
  try { await request(`${api}/${state.trip.id}/visits/${id}`, 'DELETE'); await loadTrip(state.trip.id); }
  catch { state.error = 'Не удалось удалить посещение'; state.retry = { action: 'delete', id }; }
  finally { state.saving = false; render(); }
}

async function deleteTrip(id) {
  const trip = state.trips.find(item => item.id === id);
  if (!trip) return;
  if (!window.confirm(`Удалить поездку «${trip.name}»? Все места и посещения будут удалены без возможности восстановления.`)) return;
  state.saving = true; state.error = ''; state.retry = null; render();
  try { await request(`${api}/${id}`, 'DELETE'); await loadTrips(); }
  catch { state.error = 'Не удалось удалить поездку'; state.retry = { action: 'delete-trip', id }; }
  finally { state.saving = false; render(); }
}

root.addEventListener('click', event => {
  const button = event.target.closest('[data-action]');
  if (!button || state.saving) return;
  const { action, id, date } = button.dataset;
  if (action === 'reload' || action === 'back') void loadTrips();
  if (action === 'clear-search') { state.searchQuery = ''; render(); root.querySelector('#trip-search')?.focus(); }
  if (action === 'retry-trip') void loadTrip(state.requestedTripId);
  if (action === 'retry-action' && state.retry) { const retry = state.retry; state.retry = null; if (retry.action === 'move') void moveVisit(retry.id, retry.direction); if (retry.action === 'delete') void deleteVisit(retry.id); if (retry.action === 'delete-trip') void deleteTrip(retry.id); }
  if (action === 'new-trip') { state.view = 'new'; state.error = ''; state.fields = {}; render(); }
  if (action === 'open') { state.date = ''; void loadTrip(id); }
  if (action === 'day') { state.date = date; state.error = ''; state.retry = null; render(); }
  if (action === 'edit') { state.view = 'edit'; state.error = ''; state.affected = []; state.fields = {}; render(); }
  if (action === 'add') { state.view = 'add'; state.mode = 'new'; state.error = ''; state.fields = {}; render(); }
  if (action === 'cancel') { state.error = ''; state.fields = {}; state.view = state.trip && (state.view === 'edit' || state.view === 'add') ? 'plan' : 'list'; render(); }
  if (action === 'up' || action === 'down') void moveVisit(id, action === 'up' ? -1 : 1);
  if (action === 'delete') void deleteVisit(id);
  if (action === 'delete-trip') void deleteTrip(id);
});

root.addEventListener('input', event => {
  if (event.target.id !== 'trip-search') return;
  state.searchQuery = event.target.value;
  const results = root.querySelector('#trip-results');
  if (results) results.innerHTML = tripResults();
});

root.addEventListener('change', event => {
  if (event.target.name === 'mode') { state.mode = event.target.value; state.error = ''; state.fields = {}; render(); }
});

root.addEventListener('submit', event => {
  event.preventDefault();
  if (state.saving) return;
  if (event.target.id === 'trip-form') void saveTrip(event.target);
  if (event.target.id === 'visit-form') void saveVisit(event.target);
});

void loadTrips();
