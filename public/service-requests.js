let serviceCatalog;
let serviceCatalogPromise;
let serviceInboxType;
let serviceInboxVersion = 0;

async function loadMasterDirectory() {
  const box = byId('masterDirectory');
  if (!box) return;
  try {
    const data = await requestJson('/api/master-directory');
    if (data.error) throw new Error(data.error);
    box.innerHTML = data.masters?.length ? data.masters.map((m, i) => `
      <div class="itemCard"><h3>${escapeHtml(m.name)}</h3>
      <p>${escapeHtml(m.specialty)} · ${escapeHtml(m.region)}</p>
      <p>${escapeHtml(m.experience)}</p><p>${escapeHtml(m.description)}</p>
      <button type="button" class="btn ghost small" onclick="showMasterContact(${i})">Telefon</button>
      <p id="masterContact_${i}"></p></div>`).join('') : '<p>Ustalar hali kiritilmagan.</p>';
    window.masterDirectoryKeys = (data.masters || []).map(m => m.source_key);
  } catch (e) { box.textContent = e.message || 'Katalogni yuklab bo‘lmadi.'; }
}

async function showMasterContact(i) {
  if (!requireRegisteredUser('Telefonni ko‘rish uchun tizimga kiring.', 'marketplace-all')) return;
  const key = window.masterDirectoryKeys?.[i];
  if (!key) return;
  try {
    const data = await requestJson('/api/master-directory/' + encodeURIComponent(key) + '/contact');
    if (data.error) throw new Error(data.error);
    byId('masterContact_' + i).textContent = data.phone;
  } catch (e) { showToast(e.message || 'Telefonni yuklab bo‘lmadi.', false); }
}

async function getServiceCatalog() {
  if (serviceCatalog) return serviceCatalog;
  if (!serviceCatalogPromise) serviceCatalogPromise = requestJson('/api/service-catalog').then(data => {
    if (data.error) throw new Error(data.error);
    serviceCatalog = data;
    return data;
  }).finally(() => { serviceCatalogPromise = null; });
  return serviceCatalogPromise;
}

function serviceOptions(id, items, placeholder) {
  const el = byId(id);
  if (!el) return;
  const old = el.value;
  el.replaceChildren(new Option(placeholder, ''), ...items.map(x => new Option(x.name, String(x.id))));
  if (items.some(x => String(x.id) === old)) el.value = old;
}

function serviceRoots(type) {
  return (serviceCatalog?.categories || []).filter(x => x.request_type === type && x.parent_id == null);
}
function updateServiceChoices() {
  serviceOptions('srCategory', serviceRoots(byId('srType')?.value), 'Sinfni tanlang');
  updateServiceWork();
}
function updateServiceWork() {
  const id = byId('srCategory')?.value;
  serviceOptions('srWork', (serviceCatalog?.categories || []).filter(x => id && String(x.parent_id) === id), 'Turni tanlang');
}

function serviceRequestCard(r, inbox = false) {
  const id = Number(r.id);
  return `<div class="itemCard"><span class="status ${r.status === 'open' ? 'ok' : 'warn'}">${r.status === 'open' ? 'Ochiq' : 'Yopilgan'}</span>
    <h3>${escapeHtml(r.service_categories?.name || '')} · ${escapeHtml(r.work?.name || '')}</h3>
    <p>${r.request_type === 'master' ? 'Usta' : 'Material'} · ${escapeHtml(r.service_regions?.name || '')}</p>
    <p>Hajm: ${escapeHtml(String(r.volume))} ${escapeHtml(r.service_units?.name || '')}</p>
    <p>${escapeHtml(r.contact_name || '')} · <a href="tel:${escapeHtml(r.contact_phone || '')}">${escapeHtml(r.contact_phone || '')}</a></p>
    ${r.details ? `<p>${escapeHtml(r.details)}</p>` : ''}
    ${!inbox && r.status === 'open' && Number.isSafeInteger(id) ? `<button type="button" class="btn ghost small" onclick="closeServiceRequest(${id})">Arizani yopish</button>` : ''}</div>`;
}

async function loadServiceRequestPage() {
  const mine = byId('srMine');
  try {
    const catalog = await getServiceCatalog();
    updateServiceChoices();
    serviceOptions('srRegion', catalog.regions, 'Regionni tanlang');
    serviceOptions('srUnit', catalog.units, 'Birlikni tanlang');
    if (!byId('srName').value) byId('srName').value = currentUser?.name || '';
    if (!byId('srPhone').value) byId('srPhone').value = currentUser?.phone || '';
    if (!currentUser) { mine.textContent = 'Arizalarni ko‘rish uchun tizimga kiring.'; return; }
    const data = await requestJson('/api/service-requests/mine');
    if (data.error) throw new Error(data.error);
    mine.innerHTML = data.requests?.length ? data.requests.map(r => serviceRequestCard(r)).join('') : '<p>Hali ariza yo‘q.</p>';
  } catch (e) { if (mine) mine.textContent = e.message || 'Arizalarni yuklab bo‘lmadi.'; }
}

async function submitServiceRequest(event) {
  event.preventDefault();
  if (!requireRegisteredUser('Ariza yuborish uchun tizimga kiring.', 'tenders')) return;
  const button = setButtonBusy('srSubmit', 'Yuborilmoqda...');
  const status = byId('srFormStatus');
  try {
    const data = await postJson('/api/service-requests', {
      type: byId('srType').value, categoryId: byId('srCategory').value, workId: byId('srWork').value,
      regionId: byId('srRegion').value, unitId: byId('srUnit').value, volume: byId('srVolume').value,
      name: byId('srName').value, phone: byId('srPhone').value, details: byId('srDetails').value
    });
    if (data.error) throw new Error(data.error);
    status.textContent = 'Ariza yuborildi.';
    byId('srVolume').value = '';
    byId('srDetails').value = '';
    await loadServiceRequestPage();
  } catch (e) { status.textContent = e.message || 'Arizani yuborib bo‘lmadi.'; }
  finally { if (button) { button.disabled = false; button.textContent = 'Ariza yuborish'; } }
}

async function closeServiceRequest(id) {
  try {
    const data = await requestJson(`/api/service-requests/${id}/close`, { method: 'PATCH' });
    if (data.error) throw new Error(data.error);
    await loadServiceRequestPage();
  } catch (e) { showToast(e.message || 'Arizani yopib bo‘lmadi.', false); }
}

async function loadServiceInbox() {
  const box = byId('srInbox');
  if (!box || !currentUser) return;
  const version = ++serviceInboxVersion;
  try {
    const catalog = await getServiceCatalog();
    const category = byId('srInboxCategory')?.value || '';
    const work = byId('srInboxWork')?.value || '';
    const region = byId('srInboxRegion')?.value || '';
    const params = new URLSearchParams();
    if (category) params.set('categoryId', category);
    if (work) params.set('workId', work);
    if (region) params.set('regionId', region);
    const data = await requestJson('/api/service-requests/inbox?' + params);
    if (version !== serviceInboxVersion) return;
    if (data.error) throw new Error(data.error);
    serviceInboxType = data.type;
    serviceOptions('srInboxCategory', serviceRoots(data.type), 'Barcha sinflar');
    serviceOptions('srInboxRegion', catalog.regions, 'Barcha regionlar');
    serviceOptions('srInboxWork', catalog.categories.filter(x => x.request_type === data.type && x.parent_id != null && (!category || String(x.parent_id) === category)), 'Barcha turlar');
    box.innerHTML = data.requests?.length ? data.requests.map(r => serviceRequestCard(r, true)).join('') : '<p>Bu filtr bo‘yicha ariza yo‘q.</p>';
  } catch (e) { if (version === serviceInboxVersion) box.textContent = e.message || 'Arizalarni yuklab bo‘lmadi.'; }
}
