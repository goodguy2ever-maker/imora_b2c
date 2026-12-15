import https from "node:https";

const GEMINI_API_KEY = (process.env.GEMINI_API_KEY || "").trim();
const GEMINI_MODEL = (process.env.GEMINI_MODEL || "gemini-flash-lite-latest").trim();
const GEMINI_FALLBACK_MODELS = [...new Set([
  GEMINI_MODEL,
  "gemini-flash-lite-latest",
  "gemini-2.5-flash-lite",
  "gemini-2.5-flash",
  "gemini-flash-latest"
])];
const OPENAI_API_KEY = (process.env.OPENAI_API_KEY || "").trim();
const OPENAI_MODEL = (process.env.OPENAI_MODEL || "gpt-4o-mini").trim();

export function getAiConfig() {
  if (GEMINI_API_KEY) return { configured: true, provider: "gemini", model: GEMINI_MODEL };
  if (OPENAI_API_KEY) return { configured: true, provider: "openai", model: OPENAI_MODEL };
  return { configured: false, provider: "rule-engine", model: "imora-shnk-rules" };
}

function buildPlanContext({ project, materials, tools, costs, stageCosts, assessment, promptAnalysis }) {
  const standards = (assessment.knowledgeRules || [])
    .slice(0, 6)
    .map(r => `- ${r.rule}${r.sourceCode ? ` (${r.sourceCode})` : ""}`)
    .join("\n");

  const matSummary = (materials || [])
    .slice(0, 8)
    .map(m => `${m.name}: ${m.qty} ${m.unit} (${Math.round(m.total / 1e6)} mln so‘m)`)
    .join("; ");

  const stagesSummary = (stageCosts || [])
    .map(s => `${s.name}: ${Math.round(s.cost / 1e6)} mln so‘m`)
    .join("; ");

  return `
Foydalanuvchi so‘rovi (prompt): "${project.prompt || "Standart loyiha"}"
Loyiha parametrlari:
- Shahar: ${project.city}
- Maydon: ${project.area} m² x ${project.floors} qavat = ${assessment.totalArea} m², ${project.rooms} xona
- Uslub: ${project.style}, Devor: ${assessment.selectedProfiles.wall}, Poydevor: ${assessment.selectedProfiles.foundation}, Tom: ${assessment.selectedProfiles.roof}, Seysmik zona: ${assessment.selectedProfiles.seismicZone}
- Kiritilgan budjet: ${project.budget} mln so‘m
- Hisoblangan jami smeta: ${Math.round(costs.totalCost / 1e6)} mln so‘m (1 m² = ${assessment.perSqm.toLocaleString("uz-UZ")} so‘m)
- Budjet farqi: ${Math.round(assessment.budgetGap / 1e6)} mln so‘m (${assessment.budgetGap >= 0 ? "zaxira bor" : "yetishmayapti"})
- Tavsiya etilgan tarif: ${promptAnalysis?.tierLabel || "Standart"}
- Materiallar: ${matSummary}
- Bosqichlar: ${stagesSummary}
- Texnika: ${(tools || []).map(t => `${t.name} (${t.qty} ta, ${t.days} kun)`).join(", ")}
- Aniqlangan risklar: ${(assessment.riskFlags || []).join(" | ") || "Jiddiy risk belgilanmadi"}
- Tegishli SHNK/KMK qoidalari:
${standards}
`.trim();
}

function postJsonIpv4(hostname, path, headers, payloadObj, timeoutMs = 25000) {
  return new Promise((resolve, reject) => {
    const body = JSON.stringify(payloadObj);
    const req = https.request(
      {
        hostname,
        port: 443,
        path,
        method: "POST",
        family: 4,
        timeout: timeoutMs,
        headers: {
          "Content-Type": "application/json",
          "Content-Length": Buffer.byteLength(body),
          ...headers
        }
      },
      res => {
        const chunks = [];
        res.on("data", c => chunks.push(c));
        res.on("end", () => {
          try {
            const raw = Buffer.concat(chunks).toString("utf8");
            const data = JSON.parse(raw);
            resolve({ ok: res.statusCode >= 200 && res.statusCode < 300, status: res.statusCode, data });
          } catch (err) {
            reject(err);
          }
        });
      }
    );
    req.on("timeout", () => req.destroy(new Error(`HTTPS timeout (${hostname})`)));
    req.on("error", reject);
    req.write(body);
    req.end();
  });
}

async function callGemini(systemPrompt, userPrompt) {
  let lastError = null;
  for (const modelName of GEMINI_FALLBACK_MODELS) {
    const path = `/v1beta/models/${encodeURIComponent(modelName)}:generateContent?key=${encodeURIComponent(GEMINI_API_KEY)}`;
    try {
      const { ok, status, data } = await postJsonIpv4(
        "generativelanguage.googleapis.com",
        path,
        {},
        {
          systemInstruction: { parts: [{ text: systemPrompt }] },
          contents: [{ role: "user", parts: [{ text: userPrompt }] }],
          generationConfig: {
            temperature: 0.45,
            maxOutputTokens: 700
          }
        },
        25000
      );
      if (!ok) {
        lastError = new Error(data?.error?.message || `Gemini HTTP ${status}`);
        continue;
      }
      const text = data?.candidates?.[0]?.content?.parts?.map(p => p.text || "").join("").trim();
      if (text) return { text, model: modelName };
      lastError = new Error("Gemini bo‘sh javob qaytardi");
    } catch (err) {
      lastError = err;
    }
  }
  throw lastError || new Error("Gemini API javob bermadi");
}

async function callOpenAI(systemPrompt, userPrompt) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 14000);
  try {
    const res = await fetch("https://api.openai.com/v1/chat/completions", {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Authorization: `Bearer ${OPENAI_API_KEY}`
      },
      signal: controller.signal,
      body: JSON.stringify({
        model: OPENAI_MODEL,
        temperature: 0.45,
        max_tokens: 900,
        messages: [
          { role: "system", content: systemPrompt },
          { role: "user", content: userPrompt }
        ]
      })
    });
    const data = await res.json();
    if (!res.ok) throw new Error(data?.error?.message || `OpenAI HTTP ${res.status}`);
    const text = data?.choices?.[0]?.message?.content?.trim();
    if (!text) throw new Error("OpenAI bo‘sh javob qaytardi");
    return text;
  } finally {
    clearTimeout(timer);
  }
}

async function callActiveLlm(systemPrompt, userPrompt) {
  if (GEMINI_API_KEY) {
    const res = await callGemini(systemPrompt, userPrompt);
    return { text: res.text, provider: "gemini", model: res.model };
  }
  if (OPENAI_API_KEY) {
    const text = await callOpenAI(systemPrompt, userPrompt);
    return { text, provider: "openai", model: OPENAI_MODEL };
  }
  return null;
}

export async function generateAiAdvice(ctx, fallbackText) {
  const cfg = getAiConfig();
  if (!cfg.configured) {
    return { text: fallbackText, provider: "rule-engine", model: cfg.model };
  }

  const systemPrompt = `Siz O‘zbekistondagi IMORA aqlli qurilish platformasining bosh arxitektor va smeta-injener AI maslahatchisisiz.
Faqat o‘zbek tilida (lotin alifbosida), aniq raqamlar va SHNK/KMK me’yorlariga tayanib javob bering.
Javobingizni albatta 4 ta paragrafga bo‘ling (paragraf orasida bitta bo‘sh qator qoldiring) va har birini quyidagi so‘zlar bilan boshlang:
1) AI xulosa: ...
2) Materiallar va budjet tahlili: ...
3) Risk va SHNK tekshiruvlari: ...
4) Keyingi qadamlar: ...
Qisqa, amaliy va haqqoniy yozing; kiritilgan raqamlarni o‘zgartirmang.`;

  const userPrompt = buildPlanContext(ctx);

  try {
    const result = await callActiveLlm(systemPrompt, userPrompt);
    if (result?.text) return result;
  } catch (err) {
    console.error("LLM javobida xatolik (rule-engine fallback ishlatildi):", err.message);
  }

  return { text: fallbackText, provider: "rule-engine", model: "imora-shnk-rules" };
}

export async function answerFollowupQuestion(question, planContext) {
  const cfg = getAiConfig();
  const cleanQ = String(question || "").trim();
  if (!cleanQ) {
    const err = new Error("Savol matnini kiriting.");
    err.status = 400;
    throw err;
  }

  if (!cfg.configured) {
    const p = planContext?.project || {};
    const total = planContext?.costs?.totalCost
      ? `${Math.round(planContext.costs.totalCost / 1e6)} mln so‘m`
      : "hisoblanmoqda";
    return {
      provider: "rule-engine",
      answer:
        `Loyihangiz (${p.area || "-"} m² × ${p.floors || 1} qavat, ${p.city || "Toshkent"}, jami smeta ~${total}) bo‘yicha:\n` +
        `• Savolingiz: "${cleanQ}"\n` +
        `• Hozir lokal rule-engine ishlayapti. Real LLM suhbat javoblarini yoqish uchun .env fayliga GEMINI_API_KEY yoki OPENAI_API_KEY kiriting.\n` +
        `• Hozircha SHNK/KMK qoidalariga ko‘ra geologiya xulosasi, konstruktor hisobi va tanlangan devor/poydevor parametrlarini tekshirish tavsiya etiladi.`
    };
  }

  const systemPrompt = `Siz IMORA qurilish platformasining bosh injener AI yordamchisisiz. Foydalanuvchining joriy uy loyihasi kontekstiga asoslanib, savoliga o‘zbek tilida (lotin alifbosida), qisqa va aniq javob bering.`;
  const contextText = planContext?.project
    ? `Joriy loyiha: ${planContext.project.area} m² x ${planContext.project.floors} qavat, devor=${planContext.project.wallType}, tom=${planContext.project.roofType}, poydevor=${planContext.project.foundationType}, seysmik=${planContext.project.seismicZone} ball, shahar=${planContext.project.city}, jami smeta=${Math.round((planContext.costs?.totalCost || 0) / 1e6)} mln so‘m.`
    : "Loyiha parametrlari berilmagan.";

  try {
    const result = await callActiveLlm(systemPrompt, `${contextText}\n\nSavol: ${cleanQ}`);
    if (result?.text) {
      return { provider: result.provider, model: result.model, answer: result.text };
    }
  } catch (err) {
    console.error("AI follow-up xatoligi:", err.message);
  }

  return {
    provider: "rule-engine",
    answer: "Hozir AI servisiga ulanib bo‘lmadi. Iltimos, birozdan so‘ng qayta urinib ko‘ring."
  };
}
