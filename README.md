# hackathonfr


## Ishga tushirish
```bash
npm install
npm run dev
```
Brauzerda:
```text
http://localhost:5001
```

## Hozirgi imkoniyatlar
- Interaktiv Planner: foydalanuvchi xonalarni qo‘shadi, sichqoncha bilan suradi, burchakdan cho‘zib o‘lchaydi yoki aniq raqam kiritadi. Qavat soni, balandlik, devor materiali, tom turi va uslub tanlanadi.
- Real 3D model (Three.js): planner rejasi asosida avtomatik 3D uy quriladi — pol, tashqi va ichki devorlar, eshik/derazalar, ko‘p qavat va tom (ikki yonli yoki yassi). Sichqoncha bilan aylantirish va kattalashtirish (OrbitControls).
- Oddiy foydalanuvchi uy parametrlari orqali material, texnika, budjet, muddat va ishchi sonini oladi (AI smeta).
- E’lon beruvchi material, texnika ijarasi yoki usta xizmatini backendga yuboradi.

## AI tahlil, buyurtma va band qilish
“AI hisob-kitob” bosilganda tizim quyidagilarni aytib beradi:
- Materiallar: har biri uchun miqdor + narx (masalan g‘isht ~43 500 dona, narxi bilan). Har bir qatorda Buyurtma tugmasi.
- Muddat va ishchilar soni, hamda jami summa (materiallar + ustalar + ijara + transport bo‘yicha taqsimot).
- Texnika ijarasi: kerakli texnika, ijara kunlari, kunlik narx va jami — Band qilish tugmasi bilan.
- Ustalar / brigadalar: ish hajmi, narx, reyting va bandlik holati — Band qilish (yoki navbatga yozilish) tugmasi bilan.
- Sotuvchilar ham to‘g‘ridan-to‘g‘ri buyurtma qabul qiladi.

Buyurtma `/api/order`, band qilish `/api/book` endpointlariga yuboriladi va tasdiq (ID) qaytaradi.

## Planner → 3D qanday ishlaydi
1. `public/planner3d.js` — barcha planner va 3D logikasi shu yerda.
2. Foydalanuvchi chizgan reja `planner` obyektida (xonalar, o‘lcham, qavat, material) saqlanadi va `localStorage`ga yoziladi.
3. “3D modelni yaratish” bosilganda `build3D()` reja chegarasidan tashqi devorlarni, xonalar orasidagi qirralardan ichki devorlarni quradi, qavatlarni teradi va tom yopadi.
4. AI smeta (`/api/plan`) shu reja maydonlari bilan avtomatik sinxronlanadi.


## Qurilish standartlari data
Standartlar bo‘yicha boshlang‘ich knowledge base:
```text
data/constructionKnowledge.js
```

