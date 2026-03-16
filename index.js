const express = require("express");
const axios = require("axios");

const app = express();
app.use(express.json());

const TELEGRAM_TOKEN = process.env.TELEGRAM_TOKEN;
const GEMINI_API_KEY = process.env.GEMINI_API_KEY;
const WEBHOOK_URL = process.env.WEBHOOK_URL; // e.g. https://your-app.onrender.com

// Store conversation history per user (in-memory)
const conversations = {};

// Gemini API call
async function askGemini(userId, userMessage) {
  if (!conversations[userId]) {
    conversations[userId] = [];
  }

  // Add user message to history
  conversations[userId].push({
    role: "user",
    parts: [{ text: userMessage }],
  });

  // Keep only last 20 messages to avoid token limits
  if (conversations[userId].length > 20) {
    conversations[userId] = conversations[userId].slice(-20);
  }

  const response = await axios.post(
    `https://generativelanguage.googleapis.com/v1beta/models/gemini-2.0-flash:generateContent?key=${GEMINI_API_KEY}`,
    {
      system_instruction: {
        parts: [
          {
            text: "You are a helpful, smart, and concise AI assistant on Telegram. Answer questions clearly and accurately. For long answers, use formatting like bullet points to make it readable in Telegram.",
          },
        ],
      },
      contents: conversations[userId],
    }
  );

  const reply =
    response.data.candidates?.[0]?.content?.parts?.[0]?.text ||
    "Sorry, I couldn't generate a response.";

  // Add assistant reply to history
  conversations[userId].push({
    role: "model",
    parts: [{ text: reply }],
  });

  return reply;
}

// Send message to Telegram
async function sendMessage(chatId, text) {
  await axios.post(
    `https://api.telegram.org/bot${TELEGRAM_TOKEN}/sendMessage`,
    {
      chat_id: chatId,
      text: text,
      parse_mode: "Markdown",
    }
  );
}

// Webhook endpoint — Telegram sends updates here
app.post("/webhook", async (req, res) => {
  res.sendStatus(200); // Always respond fast to Telegram

  const message = req.body?.message;
  if (!message || !message.text) return;

  const chatId = message.chat.id;
  const userId = message.from.id;
  const text = message.text;

  // Handle commands
  if (text === "/start") {
    await sendMessage(
      chatId,
      "👋 *Welcome!* I'm your AI assistant powered by Gemini.\n\nAsk me *anything* — I'll do my best to help!\n\nSend /clear to reset our conversation."
    );
    return;
  }

  if (text === "/clear") {
    conversations[userId] = [];
    await sendMessage(chatId, "🧹 Conversation cleared! Fresh start.");
    return;
  }

  // Show typing indicator
  await axios.post(
    `https://api.telegram.org/bot${TELEGRAM_TOKEN}/sendChatAction`,
    { chat_id: chatId, action: "typing" }
  );

  try {
    const reply = await askGemini(userId, text);
    await sendMessage(chatId, reply);
  } catch (err) {
    console.error("Error:", err.response?.data || err.message);
    await sendMessage(
      chatId,
      "⚠️ Something went wrong. Please try again in a moment."
    );
  }
});

// Health check
app.get("/", (req, res) => res.send("Bot is running!"));

// Register webhook with Telegram
async function setWebhook() {
  if (!WEBHOOK_URL) {
    console.log("No WEBHOOK_URL set, skipping webhook registration.");
    return;
  }
  try {
    await axios.post(
      `https://api.telegram.org/bot${TELEGRAM_TOKEN}/setWebhook`,
      { url: `${WEBHOOK_URL}/webhook` }
    );
    console.log("✅ Webhook registered:", `${WEBHOOK_URL}/webhook`);
  } catch (err) {
    console.error("Failed to set webhook:", err.message);
  }
}

const PORT = process.env.PORT || 3000;
app.listen(PORT, async () => {
  console.log(`🤖 Bot server running on port ${PORT}`);
  await setWebhook();
});
