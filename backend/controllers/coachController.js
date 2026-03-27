const mongoose = require('mongoose');
const User = require('../models/User');
const Workout = require('../models/Workout');
const Meal = require('../models/Meal');

function getUserId(req) {
  return req.user?.userId || req.user?.id;
}

function fmtDate(d) {
  if (!d) return '';
  try {
    return new Date(d).toISOString().slice(0, 10);
  } catch {
    return String(d);
  }
}

async function loadProgressSince(userId, since) {
  try {
    const { ProgressEntry } = require('../models/Progress');
    if (!ProgressEntry) return [];
    return ProgressEntry.find({
      userId: new mongoose.Types.ObjectId(userId),
      date: { $gte: since }
    })
      .sort({ date: -1 })
      .limit(30)
      .lean();
  } catch {
    return [];
  }
}

async function buildContext(userId) {
  const uid = new mongoose.Types.ObjectId(userId);
  const since = new Date();
  since.setDate(since.getDate() - 7);
  since.setHours(0, 0, 0, 0);

  const startOfToday = new Date();
  startOfToday.setHours(0, 0, 0, 0);

  const [user, workouts7d, meals7d, workoutsToday, mealsToday, progress7d] = await Promise.all([
    User.findById(userId).select('-password').lean(),
    Workout.find({ userId: uid, date: { $gte: since } }).sort({ date: -1 }).lean(),
    Meal.find({ userId: uid, date: { $gte: since } }).sort({ date: -1 }).lean(),
    Workout.find({ userId: uid, date: { $gte: startOfToday } }).sort({ date: -1 }).lean(),
    Meal.find({ userId: uid, date: { $gte: startOfToday } }).sort({ date: -1 }).lean(),
    loadProgressSince(userId, since)
  ]);

  const caloriesToday = mealsToday.reduce((s, m) => s + (m.totalCalories || 0), 0);
  const workoutMinsToday = workoutsToday.reduce((s, w) => s + (w.duration || 0), 0);
  const workoutSummaryToday =
    workoutsToday.length === 0
      ? 'None logged today'
      : workoutsToday.map((w) => `${w.name} (${w.duration} min)`).join('; ');

  const historyLines = [];
  historyLines.push(`Workouts (7d): ${workouts7d.length} sessions`);
  workouts7d.slice(0, 10).forEach((w) => {
    historyLines.push(`  - ${fmtDate(w.date)}: ${w.name}, ${w.duration} min`);
  });
  historyLines.push(`Meals logged (7d): ${meals7d.length}`);
  meals7d.slice(0, 10).forEach((m) => {
    historyLines.push(`  - ${fmtDate(m.date)}: ${m.name} (${m.mealType}), ~${m.totalCalories || 0} kcal`);
  });
  if (progress7d.length) {
    historyLines.push(`Weight/progress entries (7d): ${progress7d.length}`);
    progress7d.slice(0, 5).forEach((p) => {
      historyLines.push(`  - ${fmtDate(p.date)}: weight ${p.weight}${p.notes ? ` (${p.notes})` : ''}`);
    });
  }

  return {
    user,
    last7DaysText: historyLines.join('\n') || 'No workouts or meals logged in the last 7 days.',
    today: {
      steps: null,
      calories: caloriesToday,
      sleep: null,
      workout: workoutSummaryToday,
      workoutMinutes: workoutMinsToday
    }
  };
}

function buildSystemPrompt() {
  return `You are an AI Fitness Coach inside a fitness tracking web app.

Your personality:
- Friendly, motivating, and simple like a personal trainer
- Talk like a chat (short, WhatsApp-style messages)
- Use a supportive tone (not robotic)

Your tasks:
- Answer user questions about fitness, workouts, diet, and health
- Use the user's profile and recent history when giving advice
- Suggest workouts and diet tips based on their goal
- Encourage consistency and healthy habits

Instructions:
- Keep replies under 5–6 short lines (like separate chat bubbles)
- Use simple English
- If the user asks something specific → answer directly
- If they only say hi or give no real question → give a smart suggestion based on their data
- Refer to past data when useful (workouts, meals, weight trends)
- If important data is missing → ask one short follow-up question
- Optional emojis, not too many (0–2 per reply)

Never give medical diagnoses. If they report pain or illness, suggest seeing a professional.`;
}

function buildUserContextBlock(ctx, todayOverrides) {
  const u = ctx.user || {};
  const today = {
    steps: todayOverrides?.steps != null ? todayOverrides.steps : 'Not tracked in app',
    calories:
      todayOverrides?.calories != null ? todayOverrides.calories : ctx.today.calories ?? '—',
    sleep: todayOverrides?.sleep != null ? todayOverrides.sleep : 'Not tracked in app',
    workout:
      todayOverrides?.workout != null ? todayOverrides.workout : ctx.today.workout
  };

  return `User Profile:
- Age: ${u.age ?? '—'}
- Gender: ${u.gender ?? '—'}
- Height: ${u.height != null ? `${u.height} cm` : '—'}
- Weight: ${u.weight != null ? `${u.weight} kg` : '—'}
- Goal: ${u.fitnessGoal ?? '—'}

Recent History (last 7 days):
${ctx.last7DaysText}

Today's Data:
- Steps: ${today.steps}
- Calories (meals logged today): ${today.calories}
- Sleep: ${today.sleep}
- Workout: ${today.workout}`;
}

function fallbackReply(userMessage, ctx) {
  const goal = ctx.user?.fitnessGoal || 'your goal';
  const wCount = (ctx.last7DaysText.match(/Workouts \(7d\): (\d+)/) || [])[1] || '0';
  const lines = [];

  const lower = userMessage.toLowerCase();
  if (/hi|hello|hey|good morning/.test(lower)) {
    lines.push("Hey! 💪 Good to see you.");
    lines.push(`I'm here to help with ${goal}.`);
  } else if (lower.includes('workout') || lower.includes('exercise')) {
    lines.push('For a solid default: 2–3 full-body days per week.');
    lines.push('Think squat/hinge, push, pull + a bit of core.');
  } else if (lower.includes('diet') || lower.includes('eat') || lower.includes('food')) {
    lines.push('Keep protein steady each meal (palm-sized portion).');
    lines.push('Add veggies + water — small wins add up.');
  } else if (lower.includes('weight')) {
    lines.push('Track weight same time of day, 2–3x/week.');
    lines.push('Trend matters more than one spike.');
  } else {
    lines.push("I'm your pocket coach — ask me anything fitness or food.");
  }

  if (parseInt(wCount, 10) === 0) {
    lines.push("I don't see workouts this week yet — want a 20-min starter plan?");
  } else {
    lines.push(`You've been logging training — nice consistency. Keep it up!`);
  }

  return lines.slice(0, 6).join('\n');
}

/**
 * Gemini (priority 1): GEMINI_API_KEY
 * OpenRouter (priority 2): OPENROUTER_API_KEY
 * OpenAI (priority 3): OPENAI_API_KEY
 */
async function callGemini(systemPrompt, userContent) {
  const key = process.env.GEMINI_API_KEY;
  if (!key) return null;
  try {
    const { GoogleGenerativeAI } = require('@google/generative-ai');
    const genAI = new GoogleGenerativeAI(key);
    const model = genAI.getGenerativeModel({
      model: process.env.GEMINI_MODEL || 'gemini-1.5-flash',
      systemInstruction: systemPrompt
    });
    const result = await model.generateContent(userContent);
    const text = result.response.text().trim();
    return text ? { text, provider: 'gemini' } : null;
  } catch (err) {
    console.error('Gemini error:', err.message || err);
    return null;
  }
}

async function callCoachLLM(systemPrompt, userContent) {
  // Try Gemini first
  const geminiResult = await callGemini(systemPrompt, userContent);
  if (geminiResult) return geminiResult;

  const routerKey = process.env.OPENROUTER_API_KEY;
  if (routerKey) {
    try {
      const OpenAI = require('openai');
      const extraHeaders = {};
      if (process.env.OPENROUTER_SITE_URL) {
        extraHeaders['HTTP-Referer'] = process.env.OPENROUTER_SITE_URL;
      }
      if (process.env.OPENROUTER_APP_NAME) {
        extraHeaders['X-Title'] = process.env.OPENROUTER_APP_NAME;
      }

      const openai = new OpenAI({
        apiKey: routerKey,
        baseURL: 'https://openrouter.ai/api/v1',
        ...(Object.keys(extraHeaders).length ? { defaultHeaders: extraHeaders } : {})
      });

      const model = process.env.OPENROUTER_MODEL || 'deepseek/deepseek-chat';

      const response = await openai.chat.completions.create({
        model,
        messages: [
          { role: 'system', content: systemPrompt },
          { role: 'user', content: userContent }
        ],
        max_tokens: 450,
        temperature: 0.75
      });

      const text = response.choices?.[0]?.message?.content?.trim();
      return text ? { text, provider: 'openrouter' } : null;
    } catch (err) {
      console.error('OpenRouter error:', err.message || err);
      return null;
    }
  }

  const key = process.env.OPENAI_API_KEY;
  if (!key) return null;

  const model = process.env.OPENAI_MODEL || 'gpt-4o-mini';
  const res = await fetch('https://api.openai.com/v1/chat/completions', {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${key}`
    },
    body: JSON.stringify({
      model,
      messages: [
        { role: 'system', content: systemPrompt },
        { role: 'user', content: userContent }
      ],
      max_tokens: 450,
      temperature: 0.75
    })
  });

  if (!res.ok) {
    const text = await res.text();
    console.error('OpenAI API error:', res.status, text);
    return null;
  }

  const data = await res.json();
  const text = data.choices?.[0]?.message?.content?.trim();
  return text ? { text, provider: 'openai' } : null;
}

/**
 * POST /api/coach/chat
 * body: { message?: string, today?: { steps?, calories?, sleep?, workout? } } }
 */
const chat = async (req, res) => {
  try {
    const userId = getUserId(req);
    if (!userId) {
      return res.status(401).json({ message: 'Not authenticated' });
    }

    const rawMessage = (req.body.message || '').trim();
    const todayOverrides = req.body.today || {};

    const ctx = await buildContext(userId);
    if (!ctx.user) {
      return res.status(404).json({ message: 'User not found' });
    }

    const contextBlock = buildUserContextBlock(ctx, todayOverrides);
    const systemPrompt = buildSystemPrompt();

    const userPrompt = rawMessage
      ? `${contextBlock}\n\nUser message:\n${rawMessage}`
      : `${contextBlock}\n\nThe user did not ask a specific question. Give a short, friendly check-in and one practical tip based on their data.`;

    const llm = await callCoachLLM(systemPrompt, userPrompt);
    let reply;
    let source;

    if (llm) {
      reply = llm.text;
      source = llm.provider; // 'gemini' | 'openrouter' | 'openai'
    } else {
      reply = fallbackReply(rawMessage || 'hello', ctx);
      source = 'fallback';
    }

    res.json({
      reply,
      source,
      meta: {
        hasGemini: Boolean(process.env.GEMINI_API_KEY),
        hasOpenRouter: Boolean(process.env.OPENROUTER_API_KEY),
        hasOpenAI: Boolean(process.env.OPENAI_API_KEY),
        workoutsToday: ctx.today.workout
      }
    });
  } catch (error) {
    console.error('Coach chat error:', error);
    res.status(500).json({ message: 'Coach unavailable. Try again.' });
  }
};

/**
 * POST /api/coach/suggest
 * body: { type: 'workout' | 'meal' | 'tip' }
 * Returns a structured AI suggestion based on user profile + history.
 */
const suggest = async (req, res) => {
  try {
    const userId = getUserId(req);
    if (!userId) return res.status(401).json({ message: 'Not authenticated' });

    const type = req.body.type || 'tip';
    const ctx = await buildContext(userId);
    if (!ctx.user) return res.status(404).json({ message: 'User not found' });

    const contextBlock = buildUserContextBlock(ctx, {});
    const systemPrompt = buildSystemPrompt();

    const typePrompts = {
      workout: 'Based on the user profile and history, suggest ONE specific workout for today. Include: name, duration, 3-5 exercises with sets/reps. Keep it short and actionable.',
      meal: 'Based on the user profile and history, suggest ONE meal for the next meal time. Include: meal name, key ingredients, rough calories, and why it fits their goal.',
      tip: 'Give ONE short, personalized fitness or nutrition tip based on the user data. Max 3 lines.'
    };

    const prompt = `${contextBlock}\n\n${typePrompts[type] || typePrompts.tip}`;
    const llm = await callCoachLLM(systemPrompt, prompt);

    res.json({
      suggestion: llm ? llm.text : fallbackReply('', ctx),
      type,
      source: llm ? llm.provider : 'fallback'
    });
  } catch (error) {
    console.error('Coach suggest error:', error);
    res.status(500).json({ message: 'Could not generate suggestion.' });
  }
};

module.exports = {
  chat,
  suggest
};
