let serviceCatalog;
let serviceCatalogPromise;
let serviceInboxType;
let serviceInboxVersion = 0;

let masterDirectoryCache = null;
let masterDirectoryPending = null;
function getMasterDirectory() {
  if (masterDirectoryCache) return Promise.resolve(masterDirectoryCache);
  if (!masterDirectoryPending) masterDirectoryPending = requestJson('/api/master-directory')
    .then(data => {
      if (data.error || !Array.isArray(data.masters)) throw new Error(data.error || 'Katalog yuklanmadi.');
      masterDirectoryCache = data.masters;
      window.masterDirectoryKeys = data.masters.map(m => m.source_key);
      return masterDirectoryCache;
    }).catch(() => []).finally(() => { masterDirectoryPending = null; });
  return masterDirectoryPending;
}

function normalizeMasterText(value) {
  return String(value || '').toLowerCase().replace(/[‘’ʻ'`]/g, '').replace(/[^\p{L}\p{N}]+/gu, ' ').trim();
}
function filterMasterDirectory(list, filters) {
  const { q, city, catId, itemId, pMin, pMax, unit } = filters;
  const kind = inputValue('mpFilterMasterKind', 'all');
  const exp = Number(inputValue('mpFilterExp', '0'));
  const category = (marketplaceCatalog.categories || []).find(c => String(c.id) === String(catId));
  const item = (marketplaceCatalog.items || []).find(i => String(i.id) === String(itemId));
  const patterns = {
    'master-devor-qurish': /gisht|devor|blok|terish|qurilish/,
    'master-poydevor-beton': /beton|poydevor|fundament|monolit/,
    'master-santexnika': /santex|quvur|kanalizatsiya/,
    'master-elektr': /elektr|kabel|yoritish/,
    'master-tom': /tom|krovlya/,
    'master-pardozlash': /pardoz|malyar|suvoq|boyash|oboy|shpaklyovka|gipsokarton|laminat/,
    'master-kafel': /kafel|plitka/,
    'master-isitish': /isitish|radiator/,
    'master-deraza-eshik': /deraza|eshik/,
    'master-ventilyatsiya': /ventilyats|konditsioner/,
    'master-fasad-tashqi': /fasad|tashqi|travertin/,
    'master-yogoch': /yogoch|taxta|karkas/
  };
  return list.filter(m => {
    const hay = normalizeMasterText([m.name,m.specialty,m.description,m.region,m.experience].join(' '));
    if (q && !normalizeMasterText(q).split(' ').every(w => hay.includes(w))) return false;
    if (city !== 'all' && !normalizeMasterText(m.region).includes(normalizeMasterText(city))) return false;
    if (kind === 'brigade' || Number((String(m.experience).match(/\d+/) || [0])[0]) < exp) return false;
    if (pMin || pMax || (unit && unit !== 'all')) return false;
    if (category && patterns[category.slug] && !patterns[category.slug].test(hay)) return false;
    if (item && !normalizeMasterText(item.name).split(' ').filter(w => w.length > 3).some(w => hay.includes(w.slice(0, Math.max(4, w.length - 2))))) return false;
    return true;
  });
}
function renderDirectoryMasterCard(m) {
  const i = masterDirectoryCache.indexOf(m);
  const initial = escapeHtml(String(m.name || '?').trim().charAt(0).toUpperCase());
  return `<article class="directoryMasterCard">
    <div class="directoryMasterHead"><span class="directoryMasterInitial">${initial}</span>
      <div><h3>${escapeHtml(m.name)}</h3><div class="directoryMasterRole">${escapeHtml(m.specialty)}</div></div></div>
    <div class="directoryMasterFacts"><span>${escapeHtml(m.region)}</span><span>${escapeHtml(m.experience)} tajriba</span></div>
    <p class="directoryMasterDesc">${escapeHtml(m.description)}</p>
    <div class="directoryMasterFoot"><span class="directoryMasterStatus">Ma’lumotnoma</span>
      <button type="button" onclick="showMasterContact(${i})">Telefon</button></div>
    <p id="masterContact_${i}" class="directoryMasterContact" aria-live="polite"></p>
  </article>`;
}

async function showMasterContact(i) {
  if (!requireRegisteredUser('Telefonni ko‘rish uchun tizimga kiring.', 'marketplace-all')) return;
  const key = window.masterDirectoryKeys?.[i];
  if (!key) return;
  try {
    const data = await requestJson('/api/master-directory/' + encodeURIComponent(key) + '/contact');
    if (data.error) throw new Error(data.error);
    const contact = byId('masterContact_' + i);
    if (!contact) return;
    const link = document.createElement('a');
    link.textContent = data.phone;
    link.href = 'tel:' + String(data.phone).replace(/[^+\d]/g, '');
    contact.replaceChildren(link);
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

let serviceMineRequests = [];
let serviceMineFilter = 'all';
let currentServiceStep = 1;

function selectedOptionText(id) {
  const el = byId(id);
  if (!el || el.selectedIndex < 0) return '';
  return el.options[el.selectedIndex]?.text || '';
}

function setServiceStep(step) {
  const target = Math.max(1, Math.min(3, Number(step || 1)));
  const status = byId('srFormStatus');
  if (status) { status.className = 'srFormStatus'; status.textContent = ''; }

  if (target >= 2) {
    if (!byId('srCategory')?.value || !byId('srWork')?.value) {
      if (status) {
        status.className = 'srFormStatus err';
        status.textContent = 'Avval asosiy sinf va ish/material turini tanlang.';
      }
      return;
    }
  }
  if (target >= 3) {
    const vol = Number(byId('srVolume')?.value || 0);
    if (!byId('srRegion')?.value || !byId('srUnit')?.value || !Number.isFinite(vol) || vol <= 0) {
      if (status) {
        status.className = 'srFormStatus err';
        status.textContent = 'Hudud, hajm (0 dan katta) va o‘lchov birligini kiriting.';
      }
      return;
    }
  }

  currentServiceStep = target;
  [1, 2, 3].forEach(n => {
    byId(`srStep${n}`)?.classList.toggle('hidden', n !== target);
  });
  document.querySelectorAll('#srStepsBar .srStepItem').forEach(btn => {
    const s = Number(btn.dataset.srstep || 1);
    btn.classList.toggle('active', s === target);
    btn.classList.toggle('done', s < target);
  });

  const sub = byId('srStepSubtitle');
  if (sub) {
    sub.textContent = target === 1
      ? '1-qadam: Kerakli ish yoki material turini belgilang'
      : target === 2
        ? '2-qadam: Hudud, maydon yoki miqdorni kiriting'
        : '3-qadam: Aloqa ma’lumotlarini tasdiqlab yuboring';
  }

  const typeTxt = byId('srType')?.value === 'material' ? 'Material' : 'Usta / Brigada';
  const catTxt = selectedOptionText('srCategory');
  const workTxt = selectedOptionText('srWork');
  const s2 = byId('srStep2Summary');
  if (s2) s2.textContent = `${typeTxt} · ${catTxt} · ${workTxt}`;
  const s3 = byId('srStep3Summary');
  if (s3) {
    const regTxt = selectedOptionText('srRegion');
    const unitTxt = selectedOptionText('srUnit');
    const volVal = byId('srVolume')?.value || '';
    s3.textContent = `${typeTxt} · ${workTxt} · ${regTxt} · ${volVal} ${unitTxt}`;
  }
}

function selectServiceType(type) {
  const safeType = type === 'material' ? 'material' : 'master';
  const sel = byId('srType');
  if (sel) sel.value = safeType;
  document.querySelectorAll('#srTypeCards .srTypeCard').forEach(btn => {
    btn.classList.toggle('active', btn.dataset.type === safeType);
  });
  updateServiceChoices();
}

function renderServiceChipGroup(containerId, selectId, items, onPick) {
  const box = byId(containerId);
  const sel = byId(selectId);
  if (!box || !sel) return;
  if (!items.length) {
    box.innerHTML = '<span class="srEmptyHint">Avval yuqoridagi sinfni tanlang</span>';
    return;
  }
  const activeVal = sel.value;
  box.innerHTML = items.map(item => `
    <button type="button" class="srChipBtn${String(item.id) === String(activeVal) ? ' active' : ''}" data-val="${escapeHtml(String(item.id))}">
      ${escapeHtml(item.name)}
    </button>
  `).join('');
  box.querySelectorAll('.srChipBtn').forEach(btn => {
    btn.onclick = () => {
      sel.value = btn.dataset.val || '';
      box.querySelectorAll('.srChipBtn').forEach(b => b.classList.toggle('active', b === btn));
      if (typeof onPick === 'function') onPick(sel.value);
    };
  });
}

function serviceRoots(type) {
  return (serviceCatalog?.categories || []).filter(x => x.request_type === type && x.parent_id == null);
}
function updateServiceChoices() {
  const t = byId('srType')?.value || 'master';
  document.querySelectorAll('#srTypeCards .srTypeCard').forEach(btn => {
    btn.classList.toggle('active', btn.dataset.type === t);
  });
  const roots = serviceRoots(t);
  serviceOptions('srCategory', roots, 'Sinfni tanlang');
  const catSel = byId('srCategory');
  if (catSel && !catSel.value && roots.length) catSel.value = String(roots[0].id);
  renderServiceChipGroup('srCategoryChips', 'srCategory', roots, () => updateServiceWork());
  updateServiceWork();
}
function updateServiceWork() {
  const id = byId('srCategory')?.value;
  const works = (serviceCatalog?.categories || []).filter(x => id && String(x.parent_id) === id);
  serviceOptions('srWork', works, 'Turni tanlang');
  const workSel = byId('srWork');
  if (workSel && !workSel.value && works.length) workSel.value = String(works[0].id);
  renderServiceChipGroup('srWorkChips', 'srWork', works);
}

function formatServiceDate(raw) {
  if (!raw) return '';
  try {
    return new Date(raw).toLocaleDateString('uz-UZ', { day: '2-digit', month: 'short', year: 'numeric' });
  } catch (_e) { return ''; }
}

function serviceRequestCard(r, inbox = false) {
  const id = Number(r.id);
  const isOpen = r.status === 'open';
  const typeLabel = r.request_type === 'master' ? 'Usta / Brigada' : 'Material';
  const dateStr = formatServiceDate(r.created_at);
  const telHref = 'tel:' + String(r.contact_phone || '').replace(/[^+\d]/g, '');
  return `<article class="srReqCard ${isOpen ? 'isOpen' : 'isClosed'}">
    <div class="srReqTop">
      <div class="srReqBadges">
        <span class="srKindBadge ${r.request_type === 'master' ? 'master' : 'material'}">${typeLabel}</span>
        <span class="srStatusBadge ${isOpen ? 'open' : 'closed'}">${isOpen ? 'Ochiq' : 'Yopilgan'}</span>
      </div>
      ${dateStr ? `<span class="srReqDate">${escapeHtml(dateStr)}</span>` : ''}
    </div>
    <h4 class="srReqTitle">${escapeHtml(r.service_categories?.name || '')}${r.work?.name ? ` · ${escapeHtml(r.work.name)}` : ''}</h4>
    <div class="srReqMetaGrid">
      <div class="srReqMetaItem"><span>Hudud</span><b>${escapeHtml(r.service_regions?.name || '—')}</b></div>
      <div class="srReqMetaItem"><span>Hajm</span><b>${escapeHtml(String(r.volume || '—'))} ${escapeHtml(r.service_units?.name || '')}</b></div>
      <div class="srReqMetaItem"><span>Mijoz</span><b>${escapeHtml(r.contact_name || '—')}</b></div>
    </div>
    ${r.details ? `<p class="srReqNote">${escapeHtml(r.details)}</p>` : ''}
    <div class="srReqActions">
      <a class="srPhonePill" href="${escapeHtml(telHref)}">📞 ${escapeHtml(r.contact_phone || '')}</a>
      ${!inbox && isOpen && Number.isSafeInteger(id)
        ? `<button type="button" class="btn ghost small" onclick="closeServiceRequest(${id})">Arizani yopish</button>`
        : ''}
    </div>
  </article>`;
}

function renderServiceMineList() {
  const mine = byId('srMine');
  const stats = byId('srMineStats');
  if (!mine) return;
  const openCount = serviceMineRequests.filter(r => r.status === 'open').length;
  const closedCount = serviceMineRequests.length - openCount;
  if (stats) {
    stats.textContent = serviceMineRequests.length
      ? `Jami ${serviceMineRequests.length} ta · Ochiq: ${openCount} · Yopilgan: ${closedCount}`
      : 'Yuborilgan so‘rovlaringiz holati';
  }
  const filtered = serviceMineRequests.filter(r => serviceMineFilter === 'all' || (serviceMineFilter === 'open' ? r.status === 'open' : r.status !== 'open'));
  if (!filtered.length) {
    mine.innerHTML = `<div class="srEmptyState"><strong>${serviceMineRequests.length ? 'Bu filtr bo‘yicha ariza yo‘q' : 'Hali ariza yuborilmagan'}</strong><p>Chap tomondagi forma orqali usta yoki material uchun ariza qoldiring.</p></div>`;
    return;
  }
  mine.innerHTML = filtered.map(r => serviceRequestCard(r)).join('');
}

function setServiceMineFilter(filter) {
  serviceMineFilter = filter || 'all';
  document.querySelectorAll('.srFilterTab').forEach(btn => {
    btn.classList.toggle('active', btn.dataset.filter === serviceMineFilter);
  });
  renderServiceMineList();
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
    if (!currentUser) {
      serviceMineRequests = [];
      mine.innerHTML = '<div class="srEmptyState"><strong>Arizalarni ko‘rish uchun tizimga kiring</strong><p>Kirganingizdan so‘ng barcha yuborilgan arizalaringiz shu yerda ko‘rinadi.</p></div>';
      return;
    }
    const data = await requestJson('/api/service-requests/mine');
    if (data.error) throw new Error(data.error);
    serviceMineRequests = Array.isArray(data.requests) ? data.requests : [];
    renderServiceMineList();
  } catch (e) {
    if (!mine) return;
    if (String(e.message).includes('Telegram orqali tizimga kiring')) {
      mine.replaceChildren();
      const message = document.createElement('p');
      message.textContent = 'Sessiya tugagan. Arizalarni ko‘rish uchun qayta kiring.';
      const button = document.createElement('button');
      button.type = 'button';
      button.className = 'btn small';
      button.textContent = 'Tizimga kirish';
      button.onclick = () => { pendingAuthReturnPage = 'tenders'; openLoginCard('Sessiyani yangilang.', 'gate'); };
      mine.append(message, button);
    } else mine.textContent = e.message || 'Arizalarni yuklab bo‘lmadi.';
  }
}

async function submitServiceRequest(event) {
  event.preventDefault();
  if (!requireRegisteredUser('Ariza yuborish uchun tizimga kiring.', 'tenders')) return;
  const button = setButtonBusy('srSubmit', 'Yuborilmoqda...');
  const status = byId('srFormStatus');
  if (status) { status.className = 'srFormStatus'; status.textContent = ''; }
  try {
    const data = await postJson('/api/service-requests', {
      type: byId('srType').value, categoryId: byId('srCategory').value, workId: byId('srWork').value,
      regionId: byId('srRegion').value, unitId: byId('srUnit').value, volume: byId('srVolume').value,
      name: byId('srName').value, phone: byId('srPhone').value, details: byId('srDetails').value
    });
    if (data.error) throw new Error(data.error);
    if (status) {
      status.className = 'srFormStatus ok';
      status.textContent = 'Arizangiz muvaffaqiyatli yuborildi. Hamkorlar tez orada bog‘lanishadi.';
    }
    byId('srVolume').value = '';
    byId('srDetails').value = '';
    setServiceStep(1);
    if (status) {
      status.className = 'srFormStatus ok';
      status.textContent = 'Arizangiz muvaffaqiyatli yuborildi. Hamkorlar tez orada bog‘lanishadi.';
    }
    await loadServiceRequestPage();
  } catch (e) {
    if (status) {
      status.className = 'srFormStatus err';
      status.textContent = e.message || 'Arizani yuborib bo‘lmadi.';
    }
  }
  finally { if (button) { button.disabled = false; button.textContent = 'Buyurtma / Ariza yuborish'; } }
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
  const stats = byId('srInboxStats');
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
    const list = Array.isArray(data.requests) ? data.requests : [];
    if (stats) stats.textContent = `Topildi: ${list.length} ta faol ariza`;
    box.innerHTML = list.length
      ? list.map(r => serviceRequestCard(r, true)).join('')
      : '<div class="srEmptyState"><strong>Bu filtr bo‘yicha ariza yo‘q</strong><p>Boshqa hudud yoki ish sinfini tanlab ko‘ring.</p></div>';
  } catch (e) { if (version === serviceInboxVersion) box.textContent = e.message || 'Arizalarni yuklab bo‘lmadi.'; }
}
