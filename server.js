
import express from "express";
import cors from "cors";
import dotenv from "dotenv";
import multer from "multer";
import OpenAI from "openai";
import { constructionKnowledge } from "./data/constructionKnowledge.js";

dotenv.config();
const app = express();
const upload = multer({ storage: multer.memoryStorage() });
app.use(cors());
app.use(express.json({limit:"20mb"}));
app.use(express.static("public"));

const client = process.env.OPENAI_API_KEY ? new OpenAI({ apiKey: process.env.OPENAI_API_KEY }) : null;

const suppliers = [
  {name:"Orange Build Market", city:"Toshkent", status:"Verified", rating:4.9, trust:96, delivery:"1 kun", phone:"+998 90 111 22 33",
   stock:{cement:1300, brick:70000, rebar:15, concrete:220, sand:160, gravel:150, roof:450, windows:95, excavator:3, mixer:4, truck:7, crane:2, tools:25}},
  {name:"Farg‘ona Master Beton", city:"Farg‘ona", status:"Verified", rating:4.7, trust:88, delivery:"2 kun", phone:"+998 91 222 44 55",
   stock:{cement:800, brick:32000, rebar:6, concrete:110, sand:100, gravel:90, roof:200, windows:45, excavator:1, mixer:2, truck:3, crane:0, tools:14}},
  {name:"Samarqand House Pro", city:"Samarqand", status:"Moderation", rating:4.5, trust:76, delivery:"2-3 kun", phone:"+998 93 333 66 77",
   stock:{cement:500, brick:23000, rebar:3, concrete:75, sand:65, gravel:60, roof:130, windows:28, excavator:1, mixer:1, truck:2, crane:0, tools:9}}
];

const prices = {cement:68000, brick:1850, rebar:9200000, concrete:720000, sand:180000, gravel:210000, roof:125000, windows:1800000};
const listings = [];
const orders = [];   // material buyurtmalari
const bookings = []; // usta / texnika band qilish

// Texnika ijara narxlari (so'm / kun)
const rentPerDay = {excavator:1200000, mixer:850000, truck:650000, crane:2400000, tools:120000};

// Ustalar / brigadalar katalogi (demo)
const masterCatalog = [
  {key:"foundation", role:"Poydevorchi brigada", rate:4200000, unit:"loyiha", rating:4.8, city:"Toshkent", phone:"+998 90 700 11 22", available:true},
  {key:"mason",      role:"G‘isht teruvchi (banno)", rate:95000,  unit:"m²",      rating:4.9, city:"Toshkent", phone:"+998 90 700 33 44", available:true},
  {key:"concrete",   role:"Beton ustasi",            rate:3200000, unit:"loyiha", rating:4.7, city:"Farg‘ona", phone:"+998 91 700 55 66", available:true},
  {key:"roofer",     role:"Tomchi usta",             rate:78000,   unit:"m²",      rating:4.6, city:"Toshkent", phone:"+998 93 700 77 88", available:true},
  {key:"electric",   role:"Elektrik",                rate:65000,   unit:"m²",      rating:4.8, city:"Samarqand", phone:"+998 94 700 99 00", available:true},
  {key:"plumber",    role:"Santexnik",               rate:60000,   unit:"m²",      rating:4.7, city:"Toshkent", phone:"+998 90 701 12 34", available:false},
  {key:"plaster",    role:"Suvoqchi / pardozchi",    rate:88000,   unit:"m²",      rating:4.9, city:"Toshkent", phone:"+998 90 701 56 78", available:true},
  {key:"tiler",      role:"Kafel ustasi",            rate:92000,   unit:"m²",      rating:4.6, city:"Andijon", phone:"+998 95 701 90 12", available:true}
];

const listingTypeLabels = {material:"Material sotuvchi", equipment:"Texnika ijara", service:"Usta / brigada"};

function asPositiveNumber(value, field, min = 1, max = 1000000){
  const number = Number(value);
  if(!Number.isFinite(number) || number < min || number > max){
    const err = new Error(`${field} noto‘g‘ri kiritilgan`);
    err.status = 400;
    throw err;
  }
  return number;
}

function cleanText(value, fallback = ""){
  return String(value ?? fallback).trim().slice(0, 500);
}

function normalizeProject(body){
  const wallType = cleanText(body.wallType, "brick");
  const foundationType = cleanText(body.foundationType, "strip");
  const roofType = cleanText(body.roofType, "metal");
  const seismicZone = asPositiveNumber(body.seismicZone || 8, "Seysmik zona", 6, 10);
  return {
    prompt: cleanText(body.prompt),
    user: body.user || null,
    area: asPositiveNumber(body.area, "Maydon", 20, 1000),
    floors: asPositiveNumber(body.floors, "Qavat", 1, 5),
    rooms: asPositiveNumber(body.rooms, "Xona", 1, 30),
    budget: asPositiveNumber(body.budget || 1, "Budjet", 1, 100000),
    city: cleanText(body.city, "Toshkent"),
    style: cleanText(body.style, "Modern"),
    wallType: ["brick", "gazoblock", "monolith"].includes(wallType) ? wallType : "brick",
    foundationType: ["strip", "slab", "pile"].includes(foundationType) ? foundationType : "strip",
    roofType: ["metal", "soft", "flat"].includes(roofType) ? roofType : "metal",
    seismicZone
  };
}

const wallProfiles = {
  brick: { label:"Pishiq g‘isht", brickPerSqm:145, cement:1, sand:1, concrete:1, rebar:1 },
  gazoblock: { label:"Gazoblok", brickPerSqm:42, cement:.86, sand:.82, concrete:1, rebar:.96 },
  monolith: { label:"Monolit karkas + to‘ldiruvchi devor", brickPerSqm:38, cement:1.16, sand:1.05, concrete:1.22, rebar:1.28 }
};
const foundationProfiles = {
  strip: { label:"Lentasimon poydevor", cement:1, concrete:1, rebar:1, sand:1, gravel:1 },
  slab: { label:"Plita poydevor", cement:1.12, concrete:1.28, rebar:1.32, sand:1.1, gravel:1.12 },
  pile: { label:"Qoziqli poydevor", cement:1.08, concrete:1.18, rebar:1.38, sand:.92, gravel:.9 }
};
const roofProfiles = {
  metal: { label:"Metallocherepitsa", areaCoef:1.25, priceCoef:1, extraConcrete:0, extraRebar:0 },
  soft: { label:"Yumshoq tom", areaCoef:1.18, priceCoef:1.12, extraConcrete:0, extraRebar:0 },
  flat: { label:"Yassi tom + gidroizolyatsiya", areaCoef:1.08, priceCoef:1.24, extraConcrete:.035, extraRebar:.002 }
};
function seismicCoef(zone){
  if(Number(zone) >= 9) return { label:"9 ball", structural:1.18, general:1.06 };
  if(Number(zone) >= 8) return { label:"8 ball", structural:1.1, general:1.03 };
  return { label:"7 ball", structural:1, general:1 };
}
function materialsCalc({area,floors,rooms,style,wallType,foundationType,roofType,seismicZone}){
  const totalArea = Number(area) * Number(floors);
  const coef = {Modern:1.08,Minimal:0.96,Classic:1.12,Milliy:1.15}[style] || 1;
  const wall = wallProfiles[wallType] || wallProfiles.brick;
  const foundation = foundationProfiles[foundationType] || foundationProfiles.strip;
  const roof = roofProfiles[roofType] || roofProfiles.metal;
  const seismic = seismicCoef(seismicZone);
  const structuralCoef = seismic.structural;
  const generalCoef = seismic.general;
  const concreteQty = Math.ceil((totalArea*.34*wall.concrete*foundation.concrete*structuralCoef) + (Number(area)*roof.extraConcrete));
  const rebarQty = +((totalArea*.018*wall.rebar*foundation.rebar*structuralCoef) + (Number(area)*roof.extraRebar)).toFixed(1);
  const list = [
    {key:"cement", name:"Sement", type:"M400/M500", qty:Math.ceil(totalArea*.55*wall.cement*foundation.cement*generalCoef), unit:"qop", unitPrice:prices.cement, basis:`${wall.label}, ${foundation.label}, ${seismic.label}`},
    {key:"brick", name:"Devor materiali", type:wall.label, qty:Math.ceil(totalArea*wall.brickPerSqm), unit:wallType==="brick"?"dona":"blok/dona", unitPrice:prices.brick, basis:"Devor turi bo‘yicha dastlabki sarf"},
    {key:"rebar", name:"Armatura", type:"A500C 12-16 mm", qty:rebarQty, unit:"tonna", unitPrice:prices.rebar, basis:`Poydevor/karkas va seysmik ${seismic.label} zaxirasi`},
    {key:"concrete", name:"Beton", type:"M250/M300", qty:concreteQty, unit:"m³", unitPrice:prices.concrete, basis:`${foundation.label}, tom/karkas yuklamasi`},
    {key:"sand", name:"Qum", type:"Yuvilgan qurilish qumi", qty:Math.ceil(totalArea*.28*wall.sand*foundation.sand*generalCoef), unit:"m³", unitPrice:prices.sand, basis:"Qorishma va poydevor ishlari"},
    {key:"gravel", name:"Shag‘al", type:"5-20 fraksiya", qty:Math.ceil(totalArea*.22*foundation.gravel*generalCoef), unit:"m³", unitPrice:prices.gravel, basis:"Beton va asos tayyorlash"},
    {key:"roof", name:"Tom materiali", type:roof.label, qty:Math.ceil(Number(area)*roof.areaCoef), unit:"m²", unitPrice:Math.round(prices.roof*coef*roof.priceCoef), basis:"SHNK 2.03.10-24 bo‘yicha tom turi alohida tekshiriladi"},
    {key:"windows", name:"Deraza/eshik", type:"PVC + metall eshik", qty:Math.max(8, Number(rooms)+Number(floors)*3), unit:"ta", unitPrice:Math.round(prices.windows*coef), basis:"Xona va qavat soni bo‘yicha starter hisob"}
  ];
  return list.map(x=>({...x,total:Math.round(x.qty*x.unitPrice)}));
}
function toolsCalc({area,floors}){
  const totalArea = Number(area)*Number(floors);
  // bosqichlarga qarab taxminiy ijara kunlari
  const digDays = Math.max(5, Math.ceil(Number(area)/55)+4);
  const concreteDays = Math.max(6, Math.ceil(totalArea/40));
  const haulDays = Math.max(8, Math.ceil(totalArea/30));
  const craneDays = Math.max(5, Number(floors)*6);
  const tools = [
    {key:"excavator", name:"Ekskavator", category:"Texnika", qty:area>120?2:1, days:digDays, purpose:"Poydevor va yer qazish"},
    {key:"mixer", name:"Beton mixer", category:"Texnika", qty:floors>=2?2:1, days:concreteDays, purpose:"Beton quyish"},
    {key:"truck", name:"Yuk mashina", category:"Texnika", qty:area>160?3:2, days:haulDays, purpose:"Material tashish"},
    {key:"tools", name:"Perforator", category:"Asbob", qty:2, days:Math.ceil(totalArea/12), purpose:"Montaj ishlari"},
    {key:"tools", name:"Bolgarka", category:"Asbob", qty:2, days:Math.ceil(totalArea/14), purpose:"Metall kesish"},
    {key:"tools", name:"Lazer nivelir", category:"Asbob", qty:1, days:Math.ceil(totalArea/20), purpose:"Aniq o‘lchov"}
  ];
  if(Number(floors)>=2) tools.push({key:"crane", name:"Kran", category:"Texnika", qty:1, days:craneDays, purpose:"Yuk ko‘tarish"});
  // ijara narxi va jami
  return tools.map(t=>{
    const pricePerDay = rentPerDay[t.key] || 100000;
    const total = pricePerDay * t.qty * t.days;
    return {...t, pricePerDay, total};
  });
}
function mastersCalc({area,floors,wallType,roofType}){
  const totalArea = Number(area)*Number(floors);
  const wallArea = Math.round(totalArea*2.6);   // taxminiy devor yuzasi (m²)
  const roofArea = Math.round(Number(area)*(roofProfiles[roofType]?.areaCoef||1.2));
  const finishArea = Math.round(totalArea*1.8);  // suvoq/pardoz yuzasi
  const need = {
    foundation: {qty:1, basisQty:1, basis:"Butun loyiha"},
    mason:      {qty:wallArea, basisQty:wallArea, basis:`Devor yuzasi ~${wallArea} m²`},
    concrete:   {qty:1, basisQty:1, basis:"Poydevor va karkas"},
    roofer:     {qty:roofArea, basisQty:roofArea, basis:`Tom yuzasi ~${roofArea} m²`},
    electric:   {qty:totalArea, basisQty:totalArea, basis:`Umumiy maydon ~${totalArea} m²`},
    plumber:    {qty:totalArea, basisQty:totalArea, basis:`Umumiy maydon ~${totalArea} m²`},
    plaster:    {qty:finishArea, basisQty:finishArea, basis:`Suvoq/pardoz ~${finishArea} m²`},
    tiler:      {qty:Math.round(totalArea*0.4), basisQty:Math.round(totalArea*0.4), basis:"Hammom/oshxona kafeli"}
  };
  return masterCatalog.map(m=>{
    const n = need[m.key] || {qty:1, basis:""};
    const total = Math.round(m.rate * n.qty);
    return {
      key:m.key, role:m.role, rating:m.rating, city:m.city, phone:m.phone,
      available:m.available, rate:m.rate, unit:m.unit,
      qty:n.qty, basis:n.basis, total
    };
  });
}
function matchSuppliers(materials, tools, city){
  return suppliers.map(s=>{
    let ok=0,total=0;
    for(const m of materials){total++; if((s.stock[m.key]||0)>=m.qty) ok++}
    for(const t of tools){total++; if((s.stock[t.key]||0)>=t.qty) ok++}
    const inventoryFit=Math.round(ok/total*100);
    const score=Math.min(100, Math.round(inventoryFit*.55 + s.trust*.35 + (s.city===city?10:0)));
    return {...s,inventoryFit,score};
  }).sort((a,b)=>b.score-a.score);
}
function prediction({area,floors}){
  const totalArea=Number(area)*Number(floors);
  return {workers:Math.max(5,Math.ceil(totalArea/45)), months:Math.max(2,Math.ceil(totalArea/65)),
    stages:["Arxitektura loyiha","Poydevor qazish","Beton va armatura","Devor ko‘tarish","Tom yopish","Elektr/santexnika","Ichki pardoz"]};
}
function projectTypeFrom(project){
  if(Number(project.floors) >= 2) return "private_house_2f";
  return "private_house_1f";
}
function applicableKnowledgeRules(project){
  const projectType = projectTypeFrom(project);
  return constructionKnowledge.knowledgeRules
    .filter(rule => rule.appliesTo.includes(projectType))
    .slice(0, 8);
}
function buildAiAssessment({project,materials,tools,pred,materialTotal,totalCost,suppliersMatched}){
  const totalArea = Number(project.area) * Number(project.floors);
  const perSqm = Math.round(totalCost / totalArea);
  const budgetSom = Number(project.budget) * 1000000;
  const budgetGap = budgetSom - totalCost;
  const topSupplier = suppliersMatched[0];
  const wall = wallProfiles[project.wallType]?.label || wallProfiles.brick.label;
  const foundation = foundationProfiles[project.foundationType]?.label || foundationProfiles.strip.label;
  const roof = roofProfiles[project.roofType]?.label || roofProfiles.metal.label;
  const rules = applicableKnowledgeRules(project);
  const requiredDocuments = constructionKnowledge.requiredDocuments
    .filter(doc => doc.requiredFor.includes("private_house"));
  const engineeringSystems = constructionKnowledge.engineeringSystems.map(system => ({
    id: system.id,
    name: system.name,
    standardCode: system.standardCode,
    requiredInputs: system.requiredInputs.slice(0, 4)
  }));
  const riskFlags = [];
  if(Number(project.floors) >= 2) riskFlags.push("2 qavat va undan yuqori uy uchun konstruktor hisob-kitobi shart.");
  if(Number(project.seismicZone) >= 9) riskFlags.push("9 ball seysmik zona konstruktiv yechim va armatura zaxirasini mutaxassis bilan tekshirishni talab qiladi.");
  if(project.foundationType === "slab" || project.foundationType === "pile") riskFlags.push(`${foundation} uchun geologiya xulosasi va grunt ko‘rsatkichlari ayniqsa muhim.`);
  if(project.roofType === "flat") riskFlags.push("Yassi tomda gidroizolyatsiya, suv chiqarish va ekspluatatsiya qatlamlari alohida tekshiriladi.");
  if(budgetGap < 0) riskFlags.push("Kiritilgan budjet dastlabki hisobdan past; scope yoki material variantlarini qayta tanlash kerak.");
  if(topSupplier?.inventoryFit < 75) riskFlags.push("Eng mos ta’minotchida ham material/texnika to‘liq yetmasligi mumkin.");
  const missingInputs = [
    "yer uchastkasi o‘lchami va chegaralari",
    "geologiya xulosasi",
    "topos’yomka",
    "texnik shartlar: elektr, gaz, suv, kanalizatsiya",
    "xona joylashuvi va konstruktiv sxema",
    "tom qiyaligi va tom materiali spetsifikatsiyasi"
  ];
  const readinessScore = Math.max(35, Math.min(86,
    45 +
    (project.area ? 8 : 0) +
    (project.floors ? 8 : 0) +
    (project.rooms ? 6 : 0) +
    (project.wallType ? 5 : 0) +
    (project.foundationType ? 5 : 0) +
    (project.roofType ? 5 : 0) -
    riskFlags.length * 4
  ));
  const assumptions = [
    "Hisob dastlabki smeta uchun, yakuniy loyiha yoki ekspertiza xulosasi emas.",
    "Narxlar hozircha demo va provider e’lonlari bilan kalibrlanishi kerak.",
    "Material sarfi loyiha chizmasi, grunt, seysmik zona va muhandislik tarmoqlari aniqlangandan keyin o‘zgaradi."
  ];
  const nextSteps = [
    "Kadastr, mulk huquqi, topos’yomka va geologiya fayllarini yig‘ish.",
    "Arxitektor bilan xonalar rejasini va konstruktiv sxemani aniqlash.",
    "Elektr, gaz, suv va kanalizatsiya texnik shartlarini olish.",
    "Provider e’lonlari orqali real narxlarni solishtirish.",
    "Konstruktor va smetachi bilan yakuniy material vedomostini tekshirish."
  ];
  return {
    projectType: projectTypeFrom(project),
    totalArea,
    perSqm,
    budgetSom,
    budgetGap,
    selectedProfiles: { wall, foundation, roof, seismicZone: `${project.seismicZone} ball` },
    readinessScore,
    assumptions,
    missingInputs,
    riskFlags,
    nextSteps,
    requiredDocuments,
    engineeringSystems,
    knowledgeRules: rules,
    topSupplier: topSupplier ? { name: topSupplier.name, score: topSupplier.score, inventoryFit: topSupplier.inventoryFit, city: topSupplier.city } : null
  };
}
function localAiAdvice({project,materials,tools,pred,materialTotal,totalCost,suppliersMatched,assessment}){
  const ai = assessment || buildAiAssessment({project,materials,tools,pred,materialTotal,totalCost,suppliersMatched});
  const requiredDocs = ai.requiredDocuments.map(doc => doc.name).join(", ");
  const standards = ai.knowledgeRules.map(rule => `${rule.rule}${rule.sourceCode ? ` (${rule.sourceCode})` : ""}`);
  const engineering = ai.engineeringSystems
    .map(system => `${system.name}: ${system.requiredInputs.slice(0,3).join(", ")}`)
    .join("; ");
  const budgetLine = ai.budgetGap >= 0
    ? `Kiritilgan budjet bilan dastlabki hisob orasida ${ai.budgetGap.toLocaleString("uz-UZ")} so‘m zaxira bor.`
    : `Budjet taxminan ${Math.abs(ai.budgetGap).toLocaleString("uz-UZ")} so‘mga yetmayapti; scope, tom materiali, pardoz va yetkazib berish variantlarini qayta ko‘rish kerak.`;
  return [
    `AI xulosa: loyiha tayyorgarlik darajasi ${ai.readinessScore}%. Bu hali yakuniy loyiha emas, lekin dastlabki smeta va qaror qabul qilish uchun yetarli boshlang‘ich hisob.`,
    `Loyiha: ${project.area} m² maydon, ${project.floors} qavat, ${project.rooms} xona. Umumiy qurilish maydoni ${ai.totalArea} m² deb olindi.`,
    `Tanlangan konstruktiv parametrlar: devor - ${ai.selectedProfiles.wall}, poydevor - ${ai.selectedProfiles.foundation}, tom - ${ai.selectedProfiles.roof}, seysmik zona - ${ai.selectedProfiles.seismicZone}.`,
    `Materiallar taxminiy qiymati ${materialTotal.toLocaleString("uz-UZ")} so‘m, ishchi kuchi, ijara va transport bilan jami ${totalCost.toLocaleString("uz-UZ")} so‘m. 1 m² uchun o‘rtacha ${ai.perSqm.toLocaleString("uz-UZ")} so‘m chiqmoqda.`,
    budgetLine,
    `Eng mos ta’minotchi: ${ai.topSupplier?.name || "hali tanlanmagan"} (${ai.topSupplier?.score || 0}% moslik, ombor mosligi ${ai.topSupplier?.inventoryFit || 0}%).`,
    `Kerakli texnika: ${tools.map(t=>`${t.name} ${t.qty} ta`).join(", ")}.`,
    `Boshlashdan oldin kerak bo‘ladigan hujjatlar: ${requiredDocs}.`,
    `Muhandislik tizimlari uchun so‘raladigan boshlang‘ich ma’lumotlar: ${engineering}.`,
    "Knowledge base bo‘yicha tekshiruvlar:\n- " + standards.join("\n- "),
    "Risklar:\n- " + (ai.riskFlags.length ? ai.riskFlags.join("\n- ") : "Hozircha katta risk belgilanmadi, lekin loyiha hujjatlari bilan tekshirish kerak."),
    "Keyingi amaliy qadamlar:\n- " + ai.nextSteps.join("\n- "),
    `Muhim ogohlantirish: bu real qurilishni boshlash uchun yakuniy loyiha emas; geologiya, konstruktor hisobi, yong‘in/sanitariya talablari va arxitektura ruxsati mutaxassislar tomonidan tasdiqlanishi kerak.`
  ].join("\n\n");
}

app.get("/api/knowledge", (req,res)=>{
  res.json(constructionKnowledge);
});

app.post("/api/plan", async (req,res)=>{
  try{
    const project = normalizeProject(req.body);
    const {prompt,area,floors,rooms,budget,city,style,user,wallType,foundationType,roofType,seismicZone}=project;
    const materials=materialsCalc({area,floors,rooms,style,wallType,foundationType,roofType,seismicZone});
    const tools=toolsCalc({area:Number(area),floors:Number(floors)});
    const masters=mastersCalc({area:Number(area),floors:Number(floors),wallType,roofType});
    const suppliersMatched=matchSuppliers(materials,tools,city);
    const pred=prediction({area,floors});
    const materialTotal=materials.reduce((s,m)=>s+m.total,0);
    const rentCost=tools.reduce((s,t)=>s+t.total,0);          // texnika ijarasi (itemlangan)
    const workCost=masters.reduce((s,m)=>s+m.total,0);        // ustalar ish haqi (itemlangan)
    const transportCost=Math.round(materialTotal*.12);
    const totalCost=materialTotal+workCost+rentCost+transportCost;
    const assessment = buildAiAssessment({project,materials,tools,pred,materialTotal,totalCost,suppliersMatched});

    let aiText=localAiAdvice({project,materials,tools,pred,materialTotal,totalCost,suppliersMatched,assessment});
    if(client){
      try{
        const response=await client.responses.create({
          model:"gpt-4.1-mini",
          input:[
            {role:"system", content:"Sen BuildAI platformasining qurilish AI konsultantisan. Faqat berilgan JSON data, material hisobi va knowledgeRules asosida javob ber. O‘zbek tilida yoz. Yangi SHNK raqamlari yoki aniq qonuniy talablarni o‘ylab topma. Real qurilish uchun yakuniy loyiha emasligini, geologiya, konstruktor hisobi, yong‘in/sanitariya va ruxsatlar mutaxassislar tomonidan tasdiqlanishi kerakligini aniq ayt. Javobni bo‘limlarga ajrat: AI xulosa, Smeta, Standart/checklist, Risklar, Keyingi qadamlar."},
            {role:"user", content:JSON.stringify({user,prompt,project,materials,tools,prediction:pred,suppliers:suppliersMatched.slice(0,3),costs:{materialTotal,workCost,rentCost,transportCost,totalCost},assessment})}
          ]
        });
        aiText=response.output_text;
      }catch(e){
        console.error("OpenAI fallback:", e.message);
      }
    }
    res.json({project,materials,tools,masters,prediction:pred,suppliers:suppliersMatched,assessment,knowledgeRules:assessment.knowledgeRules,costs:{materialTotal,workCost,rentCost,transportCost,totalCost},aiText});
  }catch(e){console.error(e);res.status(e.status || 500).json({error:e.status ? e.message : "Plan yaratishda xatolik"})}
});

app.post("/api/order", (req,res)=>{
  try{
    const item = cleanText(req.body.item);
    if(!item){ const e=new Error("Mahsulot nomi kerak"); e.status=400; throw e; }
    const listingId = cleanText(req.body.listingId, "");
    const listing = listingId ? listings.find(x => x.id === listingId) : null;
    const order = {
      id: "ORD-" + Date.now().toString(36).toUpperCase(),
      item,
      qty: cleanText(req.body.qty, ""),
      supplier: cleanText(req.body.supplier, listing?.business || ""),
      price: Number(req.body.price)||0,
      phone: cleanText(req.body.phone, listing?.phone || ""),
      listingId,
      providerPhone: cleanText(req.body.providerPhone, listing?.ownerPhone || listing?.phone || ""),
      user: req.body.user || null,
      status: "Qabul qilindi",
      createdAt: new Date().toISOString()
    };
    orders.push(order);
    res.status(201).json({order, message:`Buyurtma qabul qilindi. Sotuvchi tez orada bog‘lanadi (${order.supplier||"sotuvchi"}).`});
  }catch(e){res.status(e.status||500).json({error:e.status?e.message:"Buyurtmada xatolik"})}
});

app.get("/api/orders", (req,res)=>{
  const phone = cleanText(req.query.phone, "");
  const filtered = phone
    ? orders.filter(order => order.providerPhone === phone || order.phone === phone || order.user?.phone === phone)
    : orders;
  res.json({orders:filtered.slice().reverse()});
});

app.post("/api/book", (req,res)=>{
  try{
    const target = cleanText(req.body.target);
    const kind = cleanText(req.body.kind, "master"); // master | equipment
    if(!target){ const e=new Error("Nomi kerak"); e.status=400; throw e; }
    const booking = {
      id: "BK-" + Date.now().toString(36).toUpperCase(),
      kind,
      target,
      role: cleanText(req.body.role, ""),
      days: Number(req.body.days)||0,
      total: Number(req.body.total)||0,
      phone: cleanText(req.body.phone, ""),
      user: req.body.user || null,
      status: "Band qilindi",
      createdAt: new Date().toISOString()
    };
    bookings.push(booking);
    const label = kind==="equipment" ? "Texnika band qilindi" : "Usta band qilindi";
    res.status(201).json({booking, message:`${label}: ${target}. Tasdiqlash uchun qo‘ng‘iroq qilinadi.`});
  }catch(e){res.status(e.status||500).json({error:e.status?e.message:"Band qilishda xatolik"})}
});

app.get("/api/listings", (req,res)=>{
  res.json({listings:listings.slice().reverse()});
});

app.post("/api/listings", (req,res)=>{
  try{
    const type = cleanText(req.body.type, "material");
    if(!listingTypeLabels[type]){
      const err = new Error("E’lon turi noto‘g‘ri");
      err.status = 400;
      throw err;
    }
    const title = cleanText(req.body.title);
    const business = cleanText(req.body.business);
    const phone = cleanText(req.body.phone);
    if(!title || !business || !phone){
      const err = new Error("Biznes nomi, mahsulot/xizmat va telefon kiriting");
      err.status = 400;
      throw err;
    }
    const item = {
      id: Date.now().toString(36),
      business,
      type,
      typeLabel: listingTypeLabels[type],
      title,
      price: asPositiveNumber(req.body.price, "Narx", 0, 100000000000),
      unit: cleanText(req.body.unit, "dona"),
      stock: asPositiveNumber(req.body.stock, "Ombor", 0, 100000000),
      phone,
      city: cleanText(req.body.city, "Toshkent"),
      note: cleanText(req.body.note),
      owner: req.body.owner || null,
      ownerPhone: cleanText(req.body.owner?.phone || req.body.phone, ""),
      status: "Moderation",
      createdAt: new Date().toISOString()
    };
    listings.push(item);
    res.status(201).json({listing:item});
  }catch(e){console.error(e);res.status(e.status || 500).json({error:e.status ? e.message : "E’lon yaratishda xatolik"})}
});

app.put("/api/listings/:id", (req,res)=>{
  try{
    const item = listings.find(x => x.id === req.params.id);
    if(!item){
      const err = new Error("E’lon topilmadi");
      err.status = 404;
      throw err;
    }
    const ownerPhone = cleanText(req.body.owner?.phone || req.body.phone, "");
    if(item.ownerPhone && ownerPhone && item.ownerPhone !== ownerPhone){
      const err = new Error("Faqat o‘zingiz qo‘ygan e’lonni tahrirlashingiz mumkin");
      err.status = 403;
      throw err;
    }
    const type = cleanText(req.body.type, item.type);
    if(!listingTypeLabels[type]){
      const err = new Error("E’lon turi noto‘g‘ri");
      err.status = 400;
      throw err;
    }
    const title = cleanText(req.body.title);
    const business = cleanText(req.body.business);
    const phone = cleanText(req.body.phone);
    if(!title || !business || !phone){
      const err = new Error("Biznes nomi, mahsulot/xizmat va telefon kiriting");
      err.status = 400;
      throw err;
    }
    Object.assign(item, {
      business,
      type,
      typeLabel: listingTypeLabels[type],
      title,
      price: asPositiveNumber(req.body.price, "Narx", 0, 100000000000),
      unit: cleanText(req.body.unit, item.unit || "dona"),
      stock: asPositiveNumber(req.body.stock, "Ombor", 0, 100000000),
      phone,
      city: cleanText(req.body.city, item.city || "Toshkent"),
      note: cleanText(req.body.note),
      owner: req.body.owner || item.owner || null,
      ownerPhone: item.ownerPhone || ownerPhone,
      status: "Moderation",
      updatedAt: new Date().toISOString()
    });
    res.json({listing:item});
  }catch(e){console.error(e);res.status(e.status || 500).json({error:e.status ? e.message : "E’lon tahrirlashda xatolik"})}
});

app.delete("/api/listings/:id", (req,res)=>{
  try{
    const index = listings.findIndex(x => x.id === req.params.id);
    if(index === -1){
      const err = new Error("E’lon topilmadi");
      err.status = 404;
      throw err;
    }
    const item = listings[index];
    const ownerPhone = cleanText(req.body.owner?.phone || req.query.phone || "", "");
    if(item.ownerPhone && ownerPhone && item.ownerPhone !== ownerPhone){
      const err = new Error("Faqat o‘zingiz qo‘ygan e’lonni o‘chirishingiz mumkin");
      err.status = 403;
      throw err;
    }
    listings.splice(index, 1);
    res.json({ok:true});
  }catch(e){console.error(e);res.status(e.status || 500).json({error:e.status ? e.message : "E’lon o‘chirishda xatolik"})}
});

app.post("/api/generate-image", upload.single("siteImage"), async (req,res)=>{
  try{
    const {area,floors,rooms,city,style,prompt}=req.body;
    if(!client) return res.status(400).json({error:".env faylga OPENAI_API_KEY qo‘yilmagan"});
    const imagePrompt=`Premium realistic 3D architectural render, orange and white modern private house, ${area} sqm, ${floors} floors, ${rooms} rooms, ${style} style, in ${city}, Uzbekistan, clean yard, bright sunlight, luxury construction concept, no text. User: ${prompt}`;
    const result=await client.images.generate({model:"gpt-image-1",prompt:imagePrompt,size:"1024x1024"});
    res.json({image:`data:image/png;base64,${result.data[0].b64_json}`});
  }catch(e){console.error(e);res.status(500).json({error:"3D rasm generatsiyada xatolik"})}
});

const port = Number(process.env.PORT || 5001);
const host = process.env.HOST || "0.0.0.0";
app
  .listen(port, host, () => {
    console.log("BuildAI Premium: http://" + (host === "0.0.0.0" ? "localhost" : host) + ":" + port);
  })
  .on("error", error => {
    if (error.code === "EADDRINUSE") {
      console.error(`Port ${port} band. Boshqa terminal/server shu portni ishlatyapti.`);
      console.error(`Yechim: PORT=5002 npm run dev yoki band processni to'xtating.`);
      return;
    }
    console.error("Server start bo'lmadi:", error.message);
  });
