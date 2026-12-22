-- Seed IMORA Master (12), Material (10), Rental (11) categories, sub-items, and multilingual synonyms

INSERT INTO public.marketplace_categories (slug, domain, name, icon, sort_order) VALUES
  -- Master categories (12)
  ('master-devor-qurish', 'master', 'Devor qurish', '🧱', 1),
  ('master-poydevor-beton', 'master', 'Poydevor va beton', '🏗', 2),
  ('master-santexnika', 'master', 'Santexnika', '🚿', 3),
  ('master-elektr', 'master', 'Elektr ishlari', '⚡', 4),
  ('master-tom', 'master', 'Tom ishlari', '🏠', 5),
  ('master-pardozlash', 'master', 'Pardozlash', '🎨', 6),
  ('master-kafel', 'master', 'Kafel ishlari', '🟦', 7),
  ('master-isitish', 'master', 'Isitish', '🔥', 8),
  ('master-deraza-eshik', 'master', 'Deraza va eshik', '🪟', 9),
  ('master-ventilyatsiya', 'master', 'Ventilyatsiya va konditsioner', '❄️', 10),
  ('master-fasad-tashqi', 'master', 'Fasad va tashqi ishlar', '🏡', 11),
  ('master-yogoch', 'master', 'Yog‘och ishlari', '🪵', 12),

  -- Material categories (10)
  ('mat-sement', 'material', 'Sement va bog‘lovchi materiallar', '🪨', 1),
  ('mat-gisht-blok', 'material', 'G‘isht va bloklar', '🧱', 2),
  ('mat-armatura-metall', 'material', 'Armatura va metall', '🔩', 3),
  ('mat-qum-shagal', 'material', 'Qum, shag‘al va noruda materiallar', '⛰️', 4),
  ('mat-tom', 'material', 'Tom materiallari', '🏠', 5),
  ('mat-pardoz', 'material', 'Pardoz materiallari', '🎨', 6),
  ('mat-santexnika', 'material', 'Santexnika materiallari', '🚰', 7),
  ('mat-elektr', 'material', 'Elektr materiallari', '💡', 8),
  ('mat-izolyatsiya', 'material', 'Izolyatsiya', '🧤', 9),
  ('mat-yogoch', 'material', 'Yog‘och materiallari', '🪵', 10),

  -- Rental categories (11)
  ('rent-ekskavator', 'rental', 'Ekskavator', '🚜', 1),
  ('rent-buldozer', 'rental', 'Buldozer', '🚧', 2),
  ('rent-kran', 'rental', 'Kran', '🏗', 3),
  ('rent-manipulyator', 'rental', 'Manipulyator', '🦾', 4),
  ('rent-yuk-mashina', 'rental', 'Yuk mashinasi', '🚚', 5),
  ('rent-beton-mikser', 'rental', 'Beton mikser', '🔄', 6),
  ('rent-beton-nasos', 'rental', 'Beton nasos', '⚙️', 7),
  ('rent-generator', 'rental', 'Generator', '🔋', 8),
  ('rent-kompressor', 'rental', 'Kompressor', '💨', 9),
  ('rent-vibroplita', 'rental', 'Vibroplita', '🔨', 10),
  ('rent-asboblar', 'rental', 'Qurilish asboblari', '🧰', 11)
ON CONFLICT (slug) DO NOTHING;

-- Seed items / services under each category
WITH cat AS (SELECT id, slug FROM public.marketplace_categories)
INSERT INTO public.marketplace_items (category_id, slug, name, default_unit, allowed_units, catalog_key, sort_order)
SELECT cat.id, v.slug, v.name, v.default_unit, v.allowed_units::jsonb, v.catalog_key, v.sort_order
FROM (VALUES
  -- Master: Devor qurish
  ('master-devor-qurish', 'svc-gisht-terish', 'G‘isht terish', 'm²', '["m²","dona","m³","kelishiladi"]', 'mason', 1),
  ('master-devor-qurish', 'svc-gazoblok-terish', 'Gazoblok terish', 'm³', '["m³","m²","dona","kelishiladi"]', 'mason', 2),
  ('master-devor-qurish', 'svc-penoblok-terish', 'Penoblok terish', 'm³', '["m³","m²","dona","kelishiladi"]', 'mason', 3),

  -- Master: Poydevor va beton
  ('master-poydevor-beton', 'svc-poydevor', 'Poydevor ishlari', 'm³', '["m³","metr","loyiha","kelishiladi"]', 'foundation', 1),
  ('master-poydevor-beton', 'svc-beton-quyish', 'Beton quyish', 'm³', '["m³","m²","kun","kelishiladi"]', 'concrete_work', 2),
  ('master-poydevor-beton', 'svc-armatura-boglash', 'Armatura bog‘lash', 'tonna', '["tonna","metr","m²","kelishiladi"]', 'foundation', 3),
  ('master-poydevor-beton', 'svc-monolit', 'Monolit ishlar', 'm³', '["m³","m²","loyiha","kelishiladi"]', 'concrete_work', 4),

  -- Master: Santexnika
  ('master-santexnika', 'svc-suv-quvuri', 'Suv quvuri o‘rnatish', 'metr', '["metr","dona","loyiha","kelishiladi"]', 'plumber', 1),
  ('master-santexnika', 'svc-kanalizatsiya', 'Kanalizatsiya', 'metr', '["metr","dona","loyiha","kelishiladi"]', 'plumber', 2),
  ('master-santexnika', 'svc-sanuzel', 'Sanuzel o‘rnatish', 'dona', '["dona","loyiha","kelishiladi"]', 'plumber', 3),
  ('master-santexnika', 'svc-santexnika-montaj', 'Santexnika montaji', 'dona', '["dona","m²","loyiha","kelishiladi"]', 'plumber', 4),

  -- Master: Elektr ishlari
  ('master-elektr', 'svc-elektr-simlari', 'Elektr simlari', 'metr', '["metr","m²","dona","kelishiladi"]', 'electric', 1),
  ('master-elektr', 'svc-elektr-paneli', 'Elektr paneli', 'dona', '["dona","loyiha","kelishiladi"]', 'electric', 2),
  ('master-elektr', 'svc-rozetka-kalit', 'Rozetka va kalitlar', 'dona', '["dona","loyiha","kelishiladi"]', 'electric', 3),
  ('master-elektr', 'svc-yoritish', 'Yoritish montaji', 'dona', '["dona","m²","loyiha","kelishiladi"]', 'electric', 4),

  -- Master: Tom ishlari
  ('master-tom', 'svc-metall-tom', 'Metall tom', 'm²', '["m²","loyiha","kelishiladi"]', 'roofer', 1),
  ('master-tom', 'svc-yumshoq-tom', 'Yumshoq tom', 'm²', '["m²","loyiha","kelishiladi"]', 'roofer', 2),
  ('master-tom', 'svc-yassi-tom', 'Yassi tom', 'm²', '["m²","loyiha","kelishiladi"]', 'roofer', 3),
  ('master-tom', 'svc-tom-izolyatsiya', 'Tom izolyatsiyasi', 'm²', '["m²","loyiha","kelishiladi"]', 'roofer', 4),

  -- Master: Pardozlash
  ('master-pardozlash', 'svc-suvoq', 'Suvoq', 'm²', '["m²","kelishiladi"]', 'plaster', 1),
  ('master-pardozlash', 'svc-shpaklyovka', 'Shpaklyovka', 'm²', '["m²","kelishiladi"]', 'plaster', 2),
  ('master-pardozlash', 'svc-boyoo', 'Bo‘yoq', 'm²', '["m²","kelishiladi"]', 'plaster', 3),
  ('master-pardozlash', 'svc-gipsokarton', 'Gipsokarton', 'm²', '["m²","kelishiladi"]', 'plaster', 4),

  -- Master: Kafel ishlari
  ('master-kafel', 'svc-pol-kafel', 'Pol kafeli', 'm²', '["m²","kelishiladi"]', 'tiler', 1),
  ('master-kafel', 'svc-devor-kafel', 'Devor kafeli', 'm²', '["m²","kelishiladi"]', 'tiler', 2),
  ('master-kafel', 'svc-keramogranit', 'Keramogranit', 'm²', '["m²","kelishiladi"]', 'tiler', 3),

  -- Master: Isitish
  ('master-isitish', 'svc-issiq-pol', 'Issiq pol', 'm²', '["m²","metr","loyiha","kelishiladi"]', 'plumber', 1),
  ('master-isitish', 'svc-radiator', 'Radiator', 'dona', '["dona","loyiha","kelishiladi"]', 'plumber', 2),
  ('master-isitish', 'svc-isitish-tizimi', 'Isitish tizimi', 'loyiha', '["loyiha","m²","dona","kelishiladi"]', 'plumber', 3),

  -- Master: Deraza va eshik
  ('master-deraza-eshik', 'svc-pvc-deraza', 'PVC deraza', 'm²', '["m²","dona","kelishiladi"]', 'windows', 1),
  ('master-deraza-eshik', 'svc-alyumin-konstr', 'Alyumin konstruksiya', 'm²', '["m²","dona","kelishiladi"]', 'windows', 2),
  ('master-deraza-eshik', 'svc-eshik-ornatish', 'Eshik o‘rnatish', 'dona', '["dona","kelishiladi"]', 'windows', 3),

  -- Master: Ventilyatsiya va konditsioner
  ('master-ventilyatsiya', 'svc-konditsioner', 'Konditsioner montaji', 'dona', '["dona","metr","kelishiladi"]', 'engineering', 1),
  ('master-ventilyatsiya', 'svc-ventilyatsiya', 'Ventilyatsiya tizimi', 'm²', '["m²","metr","loyiha","kelishiladi"]', 'engineering', 2),

  -- Master: Fasad va tashqi ishlar
  ('master-fasad-tashqi', 'svc-fasad', 'Fasad', 'm²', '["m²","loyiha","kelishiladi"]', 'plaster', 1),
  ('master-fasad-tashqi', 'svc-hovli', 'Hovli ishlari', 'm²', '["m²","kun","loyiha","kelishiladi"]', 'foundation', 2),
  ('master-fasad-tashqi', 'svc-bruschatka', 'Bruschatka', 'm²', '["m²","kelishiladi"]', 'foundation', 3),

  -- Master: Yog'och ishlari
  ('master-yogoch', 'svc-duradgorlik', 'Duradgorlik', 'dona', '["dona","kun","m²","kelishiladi"]', 'finishing', 1),
  ('master-yogoch', 'svc-yogoch-konstr', 'Yog‘och konstruksiyalar', 'm²', '["m²","m³","loyiha","kelishiladi"]', 'finishing', 2),

  -- Materials
  ('mat-sement', 'prod-sement-m400', 'Sement M400 / M500', 'qop', '["qop","tonna"]', 'cement', 1),
  ('mat-sement', 'prod-tayyor-qorishma', 'Quruq qorishma va kley', 'qop', '["qop","kg"]', 'cement', 2),
  ('mat-gisht-blok', 'prod-pishiq-gisht', 'Pishiq g‘isht', 'dona', '["dona","m³"]', 'brick', 1),
  ('mat-gisht-blok', 'prod-gazoblok', 'Gazoblok', 'dona', '["dona","m³"]', 'gazoblock', 2),
  ('mat-gisht-blok', 'prod-penoblok', 'Penoblok', 'dona', '["dona","m³"]', 'monolith', 3),
  ('mat-armatura-metall', 'prod-armatura', 'Armatura A500C', 'tonna', '["tonna","metr"]', 'rebar', 1),
  ('mat-armatura-metall', 'prod-profil-truba', 'Profil va metall prokat', 'metr', '["metr","tonna","dona"]', 'rebar', 2),
  ('mat-qum-shagal', 'prod-qum', 'Qurilish qumi', 'm³', '["m³","tonna"]', 'sand', 1),
  ('mat-qum-shagal', 'prod-shagal', 'Shag‘al (sheben)', 'm³', '["m³","tonna"]', 'gravel', 2),
  ('mat-qum-shagal', 'prod-tayyor-beton', 'Tayyor beton M250/M300', 'm³', '["m³"]', 'concrete', 3),
  ('mat-tom', 'prod-metallocherepitsa', 'Metallocherepitsa va profnastil', 'm²', '["m²","metr"]', 'roof', 1),
  ('mat-tom', 'prod-yumshoq-tom', 'Yumshoq tom (bitum cherepitsa)', 'm²', '["m²"]', 'roof', 2),
  ('mat-pardoz', 'prod-suvoq-shpaklyovka', 'Gips, shpaklyovka va bo‘yoq', 'qop', '["qop","m²","dona"]', 'finishing', 1),
  ('mat-pardoz', 'prod-kafel-plita', 'Kafel va keramogranit', 'm²', '["m²","dona"]', 'finishing', 2),
  ('mat-santexnika', 'prod-quvur-fiting', 'Suv va kanalizatsiya quvurlari', 'metr', '["metr","dona"]', 'engineering', 1),
  ('mat-santexnika', 'prod-katel-radiator', 'Kotel, radiator va isitish', 'dona', '["dona","m²"]', 'engineering', 2),
  ('mat-elektr', 'prod-kabel-avtomat', 'Elektr kabeli va avtomatlar', 'metr', '["metr","dona"]', 'engineering', 1),
  ('mat-izolyatsiya', 'prod-bazalt-penoplex', 'Bazalt plita, penopleks, membrana', 'm²', '["m²","m³","dona"]', 'insulation', 1),
  ('mat-yogoch', 'prod-taxta-brus', 'Taxta, brus va reyka', 'm³', '["m³","metr","dona"]', 'roof', 1),

  -- Rentals
  ('rent-ekskavator', 'rent-ekskavator-item', 'Ekskavator ijarasi', 'kun', '["soat","kun"]', 'excavator', 1),
  ('rent-buldozer', 'rent-buldozer-item', 'Buldozer ijarasi', 'kun', '["soat","kun"]', 'excavator', 1),
  ('rent-kran', 'rent-kran-item', 'Avtokran / Minora kran', 'kun', '["soat","kun"]', 'crane', 1),
  ('rent-manipulyator', 'rent-manipulyator-item', 'Manipulyator ijarasi', 'soat', '["soat","kun"]', 'truck', 1),
  ('rent-yuk-mashina', 'rent-yuk-mashina-item', 'Yuk mashinasi (Samosval)', 'kun', '["soat","kun"]', 'truck', 1),
  ('rent-beton-mikser', 'rent-beton-mikser-item', 'Beton mikser', 'soat', '["soat","kun"]', 'mixer', 1),
  ('rent-beton-nasos', 'rent-beton-nasos-item', 'Beton nasos', 'soat', '["soat","kun"]', 'mixer', 1),
  ('rent-generator', 'rent-generator-item', 'Dizel / Benzin generator', 'kun', '["soat","kun"]', 'tools', 1),
  ('rent-kompressor', 'rent-kompressor-item', 'Havo kompressori', 'kun', '["soat","kun"]', 'tools', 1),
  ('rent-vibroplita', 'rent-vibroplita-item', 'Vibroplita / Trambovka', 'kun', '["soat","kun"]', 'tools', 1),
  ('rent-asboblar', 'rent-asboblar-item', 'Perforator, bolgarka, lesa', 'kun', '["soat","kun"]', 'tools', 1)
) AS v(cat_slug, slug, name, default_unit, allowed_units, catalog_key, sort_order)
JOIN cat ON cat.slug = v.cat_slug
ON CONFLICT (slug) DO NOTHING;

-- Seed multilingual search synonyms (Latin, Cyrillic, Russian)
INSERT INTO public.search_synonyms (canonical_term, domain, item_id, synonyms)
SELECT v.canonical_term, v.domain, i.id, v.synonyms::jsonb
FROM (VALUES
  ('G‘isht terish', 'master', 'svc-gisht-terish', '["gisht urish","gishtchi","banno","каменщик","кладка кирпича","кирпичная кладка","ғишт териш","ғишт уриш"]'),
  ('Gazoblok terish', 'master', 'svc-gazoblok-terish', '["gazoblokchi","газоблок","кладка газоблока","газобетон"]'),
  ('Santexnika', 'master', 'svc-santexnika-montaj', '["santexnik","сантехник","сантехника","водопровод","канализация","сув қувури","truba"]'),
  ('Elektr ishlari', 'master', 'svc-elektr-simlari', '["elektrik","электрик","электромонтаж","сим тортиш","rozetka","электр"]'),
  ('Kafel ishlari', 'master', 'svc-pol-kafel', '["kafelchi","kafel terish","плиточник","кафель","керамогранит","кафел"]'),
  ('Suvoq', 'master', 'svc-suvoq', '["suvoqchi","штукатурка","штукатур","маляр","шпаклевка","shpaklyovka","pardoz","пардоз"]'),
  ('Tom yopish', 'master', 'svc-metall-tom', '["tomchi","tom yopuvchi","кровельщик","кровля","крыша","профнастил","tom"]'),
  ('Poydevor va beton', 'master', 'svc-poydevor', '["fundament","фундамент","бетонщик","монолит","арматура","бетон қуйиш","пойдевор"]'),
  ('Pishiq g‘isht', 'material', 'prod-pishiq-gisht', '["gisht","кирпич","жженый кирпич","ғишт"]'),
  ('Sement', 'material', 'prod-sement-m400', '["цемент","м400","м500","семент"]'),
  ('Ekskavator', 'rental', 'rent-ekskavator-item', '["экскаватор","kovsh","yer qazish"]'),
  ('Kran', 'rental', 'rent-kran-item', '["avtokran","автокран","кран","yuk kotarish"]')
) AS v(canonical_term, domain, item_slug, synonyms)
LEFT JOIN public.marketplace_items i ON i.slug = v.item_slug
WHERE NOT EXISTS (
  SELECT 1 FROM public.search_synonyms s WHERE s.canonical_term = v.canonical_term AND s.domain = v.domain
);

-- Link existing Avtokran listing to Cranes rental category cleanly
UPDATE public.listings l
SET
  category_id = c.id,
  item_id = i.id,
  listing_kind = 'rental',
  moderation_status = 'approved',
  availability_status = 'available'
FROM public.marketplace_categories c
JOIN public.marketplace_items i ON i.category_id = c.id
WHERE c.slug = 'rent-kran'
  AND l.title ILIKE '%kran%'
  AND l.category_id IS NULL;
