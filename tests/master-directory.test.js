import test from 'node:test';
import assert from 'node:assert/strict';
import vm from 'node:vm';
import fs from 'node:fs';

function filterContext(values = {}) {
  const context = vm.createContext({
    inputValue: (id, fallback) => values[id] ?? fallback,
    marketplaceCatalog: {
      categories: [{ id: 1, slug: 'master-pardozlash' }, { id: 2, slug: 'master-poydevor-beton' }],
      items: [{ id: 3, name: 'Beton quyish' }]
    }
  });
  vm.runInContext(fs.readFileSync(new URL('../public/service-requests.js', import.meta.url), 'utf8'), context);
  return context.filterMasterDirectory;
}
const masters = [
  { name: 'Ilhom', specialty: 'Malyar', description: 'Pardozlash', region: 'Farg‘ona viloyati', experience: '5 yil' },
  { name: 'Nuridin', specialty: 'Beton ustasi', description: 'Beton quyish', region: 'Farg‘ona viloyati', experience: '10 yil' }
];
const all = { q: '', city: 'all', catId: '', itemId: '', pMin: '', pMax: '', unit: 'all' };
test('directory filters by category and region', () => {
  const filter = filterContext();
  assert.equal(filter(masters, all).length, 2);
  assert.equal(filter(masters, { ...all, catId: '2' })[0].name, 'Nuridin');
  assert.equal(filter(masters, { ...all, city: 'Farg‘ona' }).length, 2);
  assert.equal(filter(masters, { ...all, city: 'Toshkent' }).length, 0);
});
test('directory respects search, experience and brigade filters', () => {
  assert.equal(filterContext()(masters, { ...all, q: 'beton', itemId: '3' }).length, 1);
  assert.equal(filterContext({ mpFilterExp: '8' })(masters, all).length, 1);
  assert.equal(filterContext({ mpFilterMasterKind: 'brigade' })(masters, all).length, 0);
});
