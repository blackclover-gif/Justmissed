require("dotenv").config();
const express = require("express");
const app = express();

app.use(express.static("public"));

const REMIND_BEFORE_MIN = 30;
const sentReminders = new Set();

async function getCodeforces() {
  const response = await fetch("https://codeforces.com/api/contest.list");
  const data = await response.json();
  return data.result
    .filter((c) => c.phase === "BEFORE")
    .map((c) => ({
      url: "https://codeforces.com/contest/" + c.id,
      name: c.name,
      platform: "Codeforces",
      startMs: c.startTimeSeconds * 1000,
    }));
}

async function getCodeChef() {
  const response = await fetch(
    "https://www.codechef.com/api/list/contests/all?sort_by=START&sorting_order=asc&offset=0&mode=all",
    { headers: { "User-Agent": "Mozilla/5.0" } }
  );
  const data = await response.json();
  return data.future_contests.map((c) => ({
    url: "https://www.codechef.com/contests/" + c.contest_code,
    name: c.contest_name,
    platform: "CodeChef",
    startMs: new Date(c.contest_start_date_iso).getTime(),
  }));
}

async function getLeetCode() {
  const response = await fetch("https://leetcode.com/graphql", {
    method: "POST",
    headers: { "Content-Type": "application/json", "User-Agent": "Mozilla/5.0" },
    body: JSON.stringify({
      query: "{ upcomingContests { title titleSlug startTime duration } }",
    }),
  });
  const json = await response.json();
  return json.data.upcomingContests.map((c) => ({
    url: "https://leetcode.com/contest/" + c.titleSlug,
    name: c.title,
    platform: "LeetCode",
    startMs: c.startTime * 1000,
  }));
}

async function getAllContests() {
  const results = await Promise.allSettled([
    getCodeforces(),
    getCodeChef(),
    getLeetCode(),
  ]);

  results.forEach((r) => {
    if (r.status === "rejected") console.log("Failed:", r.reason);
  });

  return results
    .filter((r) => r.status === "fulfilled")
    .flatMap((r) => r.value)
    .filter((c) => c.startMs > Date.now())
    .sort((a, b) => a.startMs - b.startMs);
}

async function sendTelegram(text) {
  const token = process.env.TELEGRAM_TOKEN;
  const chatId = process.env.TELEGRAM_CHAT_ID;
  if (!token || !chatId) {
    console.log("Telegram is not set up in .env");
    return;
  }
  const response = await fetch(
    "https://api.telegram.org/bot" + token + "/sendMessage",
    {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ chat_id: chatId, text: text }),
    }
  );
  if (!response.ok) console.log("Telegram error:", response.status);
}

async function checkAndRemind() {
  const contests = await getAllContests();
  for (const c of contests) {
    const minsLeft = (c.startMs - Date.now()) / 60000;
    const key = c.name + c.startMs;
    if (minsLeft > 0 && minsLeft <= REMIND_BEFORE_MIN && !sentReminders.has(key)) {
      sentReminders.add(key);
      await sendTelegram(
        "Contest soon! " + c.name + " (" + c.platform + ") starts in " +
          Math.round(minsLeft) + " min\n" + c.url
      );
    }
  }
}

app.get("/contests", async (req, res) => {
  const all = await getAllContests();
  res.json(
    all.map((c) => ({
      name: c.name,
      platform: c.platform,
      url: c.url,
      startMs: c.startMs,
      start: new Date(c.startMs).toLocaleString("en-IN", {
        timeZone: "Asia/Kolkata",
      }),
    }))
  );
});

app.get("/test-telegram", async (req, res) => {
  await sendTelegram("Test message from Just Missed");
  res.send("Sent! Check Telegram.");
});

app.listen(3000, () => {
  console.log("Server running at http://localhost:3000");
  checkAndRemind().catch((e) => console.log(e));
  setInterval(() => checkAndRemind().catch((e) => console.log(e)), 5 * 60 * 1000);
});