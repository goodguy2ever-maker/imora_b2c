export function installServiceRequests(app, { requireAuth, requireSupabase }) {
  app.get('/api/master-directory', async (_req, res) => {
    try {
      const { data, error } = await requireSupabase().from('master_directory')
        .select('source_key,name,specialty,experience,description,region')
        .eq('published', true).order('source_key').limit(500);
      if (error) throw error;
      res.json({ masters: data });
    } catch (_e) { res.status(503).json({ error: 'Ustalar katalogi hozircha mavjud emas.' }); }
  });
  app.get('/api/master-directory/:key/contact', requireAuth, async (req, res) => {
    try {
      const { data, error } = await requireSupabase().from('master_directory')
        .select('phone').eq('source_key', req.params.key).eq('published', true).maybeSingle();
      if (error) throw error;
      if (!data) return res.status(404).json({ error: 'Usta topilmadi.' });
      const digits = String(data.phone || '').replace(/\D/g, '');
      const phone = digits.length === 9 ? '+998' + digits : digits.length === 12 && digits.startsWith('998') ? '+' + digits : data.phone;
      res.set('Cache-Control', 'no-store').json({ phone });
    } catch (_e) { res.status(503).json({ error: 'Telefonni yuklab bo‘lmadi.' }); }
  });
  const fail = (res, error) => res.status(error.status || 500).json({ error: error.status ? error.message : 'Arizalar bilan ishlashda xatolik' });
  const invalid = message => Object.assign(new Error(message), { status: 400 });
  app.get('/api/service-catalog', async (_req, res) => {
    try {
      const db = requireSupabase();
      const [categories, regions, units] = await Promise.all([
        db.from('service_categories').select('*').eq('active', true).order('sort_order'),
        db.from('service_regions').select('id,name').eq('active', true).order('sort_order'),
        db.from('service_units').select('id,name').eq('active', true).order('id')
      ]);
      if (categories.error || regions.error || units.error) throw categories.error || regions.error || units.error;
      res.json({ categories: categories.data, regions: regions.data, units: units.data });
    } catch (e) { fail(res, e); }
  });
  app.post('/api/service-requests', requireAuth, async (req, res) => {
    try {
      const db = requireSupabase();
      const { type, categoryId, workId, regionId, volume, unitId, name, phone, details } = req.body || {};
      if (!['master', 'material'].includes(type)) throw invalid('Ariza turini tanlang.');
      const ids = [categoryId, workId, regionId, unitId].map(Number);
      if (ids.some(n => !Number.isSafeInteger(n) || n < 1)) throw invalid('Barcha tanlovlarni kiriting.');
      const [category, work, region, unit] = await Promise.all([
        db.from('service_categories').select('*').eq('id', ids[0]).eq('active', true).eq('request_type', type).is('parent_id', null).maybeSingle(),
        db.from('service_categories').select('*').eq('id', ids[1]).eq('parent_id', ids[0]).eq('request_type', type).eq('active', true).maybeSingle(),
        db.from('service_regions').select('id').eq('id', ids[2]).eq('active', true).maybeSingle(),
        db.from('service_units').select('id').eq('id', ids[3]).eq('active', true).maybeSingle()
      ]);
      for (const result of [category, work, region, unit]) if (result.error) throw result.error;
      if (!category.data || !work.data || !region.data || !unit.data) throw invalid('Tanlangan ma’lumotlar mavjud emas.');
      const amount = Number(volume);
      const contact = String(phone || '').replace(/[\s()-]/g, '');
      if (!Number.isFinite(amount) || amount <= 0 || amount > 1e9 || !String(name || '').trim() || String(name).length > 100 || !/^\+998\d{9}$/.test(contact) || String(details || '').length > 2000) throw invalid('Ism, telefon va hajmni tekshiring.');
      const { data, error } = await db.from('service_requests').insert({ user_id: req.user.id, request_type: type, category_id: ids[0], work_id: ids[1], region_id: ids[2], unit_id: ids[3], volume: amount, contact_name: String(name).trim(), contact_phone: contact, details: String(details || '').trim() }).select('id,status,created_at').single();
      if (error) throw error;
      res.status(201).json({ request: data });
    } catch (e) { fail(res, e); }
  });
  app.get('/api/service-requests/mine', requireAuth, async (req, res) => {
    try {
      const { data, error } = await requireSupabase().from('service_requests').select('*,service_categories!service_requests_category_id_fkey(name),work:service_categories!service_requests_work_id_fkey(name),service_regions(name),service_units(name)').eq('user_id', req.user.id).order('created_at', { ascending: false }).limit(100);
      if (error) throw error;
      res.json({ requests: data });
    } catch (e) { fail(res, e); }
  });
  app.get('/api/service-requests/inbox', requireAuth, async (req, res) => {
    try {
      const db = requireSupabase();
      const { data: partner, error: pError } = await db.from('partner_profiles').select('partner_type,status').eq('user_id', req.user.id).maybeSingle();
      if (pError) throw pError;
      if (!partner || partner.status !== 'active') return res.status(403).json({ error: 'Faol hamkor profili kerak.' });
      const type = partner.partner_type === 'master' ? 'master' : 'material';
      let query = db.from('service_requests').select('*,service_categories!service_requests_category_id_fkey(name),work:service_categories!service_requests_work_id_fkey(name),service_regions(name),service_units(name)').eq('request_type', type).eq('status', 'open');
      if (req.query.regionId) query = query.eq('region_id', Number(req.query.regionId));
      if (req.query.categoryId) query = query.eq('category_id', Number(req.query.categoryId));
      if (req.query.workId) query = query.eq('work_id', Number(req.query.workId));
      const { data, error } = await query.order('created_at', { ascending: false }).limit(100);
      if (error) throw error;
      res.json({ requests: data, type });
    } catch (e) { fail(res, e); }
  });
  app.patch('/api/service-requests/:id/close', requireAuth, async (req, res) => {
    try {
      const id = Number(req.params.id);
      if (!Number.isSafeInteger(id) || id < 1) throw invalid('Ariza raqami noto‘g‘ri.');
      const { data, error } = await requireSupabase().from('service_requests').update({ status: 'closed' }).eq('id', id).eq('user_id', req.user.id).eq('status', 'open').select('id').maybeSingle();
      if (error) throw error;
      if (!data) return res.status(404).json({ error: 'Ochiq ariza topilmadi.' });
      res.json({ ok: true });
    } catch (e) { fail(res, e); }
  });
}
