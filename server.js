require("dotenv").config();
const express = require("express");
const mongoose = require("mongoose");
const bcrypt = require("bcryptjs");
const session = require("express-session");
const connectMongo = require("connect-mongo");
const MongoStore = connectMongo.default || connectMongo;
const nodemailer = require("nodemailer");
const crypto = require("crypto");

const app = express();
const PORT = process.env.PORT || 3000;
const BASE_URL = process.env.BASE_URL || "http://localhost:" + PORT;   // used in the unsubscribe link
const PLATFORMS = ["Codeforces", "CodeChef", "LeetCode"];
const TELEGRAM_REMIND_MIN = 30;            // your own Telegram reminder
const MONTH = 30 * 24 * 60 * 60;           // seconds

// ---------------------------------------------------------------- database
mongoose.connect(process.env.MONGO_URI)
  .then(() => console.log("MongoDB connected"))
  .catch(err => console.log("Mongo error:", err.message));

const userSchema = new mongoose.Schema({
  email: { type: String, required: true, unique: true, lowercase: true, trim: true },
  passwordHash: { type: String, required: true },
  platforms: { type: [String], default: PLATFORMS },
  remindBeforeMin: { type: Number, default: 30 },
  emailOn: { type: Boolean, default: true },     // false after "unsubscribe"
  reminded: { type: [String], default: [] },     // contests we already emailed this person about
  createdAt: { type: Date, default: Date.now }
});
const User = mongoose.model("User", userSchema);

// ---------------------------------------------------------------- middleware
app.use(express.json());
if (process.env.NODE_ENV === "production") app.set("trust proxy", 1);
app.use(session({
  secret: process.env.SESSION_SECRET,
  resave: false,
  saveUninitialized: false,
  rolling: true,                                 // every visit extends the 30 days
  store: MongoStore.create({ mongoUrl: process.env.MONGO_URI, ttl: MONTH }),
  cookie: { httpOnly: true, sameSite: "lax",secure: process.env.NODE_ENV === "production", maxAge: MONTH * 1000 }
}));
app.use(express.static("public"));

// ---------------------------------------------------------------- email
const mailUser = process.env.EMAIL_USER;
const mailPass = (process.env.EMAIL_PASS || "").replace(/\s+/g, "");     // spaces in the app password are fine
const transporter = (mailUser && mailPass)
  ? nodemailer.createTransport({ service: "gmail", auth: { user: mailUser, pass: mailPass } })
  : null;

if (transporter) {
  transporter.verify()
    .then(() => console.log("Email ready: Gmail login works (" + mailUser + ")"))
    .catch(e => console.log("Email NOT ready:", e.message));
} else {
  console.log("Email OFF: add EMAIL_USER and EMAIL_PASS to your .env file");
}

async function sendEmail(to, subject, html) {
  if (!transporter) return { ok: false, error: "EMAIL_USER / EMAIL_PASS missing in .env" };
  try {
    await transporter.sendMail({ from: '"Just Missed" <' + mailUser + ">", to, subject, html });
    console.log("Email sent to " + to + " - " + subject);
    return { ok: true };
  } catch (e) {
    console.log("Email error:", e.message);
    return { ok: false, error: e.message };
  }
}

const unsubToken = id => crypto.createHmac("sha256", process.env.SESSION_SECRET || "x").update(String(id)).digest("hex").slice(0, 32);

function layout(title, bodyHtml, user) {
  const unsub = user
    ? '<p style="margin-top:22px;font-size:12px;color:#8792ad">Do not want these mails? <a href="' + BASE_URL + "/unsubscribe?u=" + user._id + "&t=" + unsubToken(user._id) + '" style="color:#4a6cf7">Unsubscribe</a></p>'
    : "";
  return '<div style="background:#eef2fb;padding:24px;font-family:Segoe UI,Arial,sans-serif">' +
    '<div style="max-width:480px;margin:auto;background:#fff;border-radius:18px;padding:28px;color:#1f2a44">' +
    '<div style="font-weight:700;color:#4a6cf7;margin-bottom:14px">Just Missed</div>' +
    "<h2 style=\"margin:0 0 12px\">" + title + "</h2>" + bodyHtml + unsub + "</div></div>";
}

const istTime = ms => new Date(ms).toLocaleString("en-IN", { timeZone: "Asia/Kolkata", weekday: "short", day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" });

function welcomeHtml(user) {
  return layout("You're in! 🎉",
    "<p>Your account is ready. We will email you <b>" + user.remindBeforeMin + " minutes</b> before every contest on:</p>" +
    "<p><b>" + user.platforms.join(", ") + "</b></p>" +
    '<p><a href="' + BASE_URL + '" style="display:inline-block;background:#4a6cf7;color:#fff;padding:10px 18px;border-radius:10px;text-decoration:none">Open dashboard</a></p>', user);
}
function reminderHtml(c, mins, user) {
  return layout("⏰ " + c.name,
    "<p><b>" + c.platform + "</b> starts in about <b>" + mins + " min</b> (" + istTime(c.startMs) + " IST).</p>" +
    "<p>Get ready!</p>" +
    '<p><a href="' + c.url + '" style="display:inline-block;background:#4a6cf7;color:#fff;padding:10px 18px;border-radius:10px;text-decoration:none">Open contest</a></p>', user);
}

// ---- "who should be told about which contest" (pure logic) ----
function isDue(c, user, now) {
  const mins = (c.startMs - now) / 60000;
  return mins > 0 && mins <= (user.remindBeforeMin || 30) &&
    user.emailOn !== false && user.platforms.includes(c.platform);
}
const contestKey = c => c.platform + "|" + c.name + "|" + c.startMs;

// ---------------------------------------------------------------- contests
async function getJson(url, options) {
  const res = await fetch(url, Object.assign({ signal: AbortSignal.timeout(15000), headers: { "User-Agent": "Mozilla/5.0 JustMissed" } }, options));
  if (!res.ok) throw new Error("HTTP " + res.status);
  return res.json();
}

async function getCodeforces() {
  const j = await getJson("https://codeforces.com/api/contest.list");
  return j.result.filter(c => c.phase === "BEFORE").map(c => ({
    name: c.name, platform: "Codeforces", url: "https://codeforces.com/contest/" + c.id, startMs: c.startTimeSeconds * 1000
  }));
}
async function getCodeChef() {
  const j = await getJson("https://www.codechef.com/api/list/contests/all?sort_by=START&sorting_order=asc&offset=0&mode=all");
  return (j.future_contests || []).map(c => ({
    name: c.contest_name, platform: "CodeChef", url: "https://www.codechef.com/" + c.contest_code, startMs: new Date(c.contest_start_date_iso).getTime()
  }));
}
async function getLeetCode() {
  const j = await getJson("https://leetcode.com/graphql", {
    method: "POST",
    headers: { "Content-Type": "application/json", "User-Agent": "Mozilla/5.0 JustMissed" },
    body: JSON.stringify({ query: "{ upcomingContests { title titleSlug startTime } }" })
  });
  return j.data.upcomingContests.map(c => ({
    name: c.title, platform: "LeetCode", url: "https://leetcode.com/contest/" + c.titleSlug, startMs: c.startTime * 1000
  }));
}

async function getAllContests() {
  const parts = await Promise.all([
    getCodeforces().catch(e => { console.log("Codeforces fetch failed:", e.message); return []; }),
    getCodeChef().catch(e => { console.log("CodeChef fetch failed:", e.message); return []; }),
    getLeetCode().catch(e => { console.log("LeetCode fetch failed:", e.message); return []; })
  ]);
  return parts.flat().filter(c => c.startMs > Date.now()).sort((a, b) => a.startMs - b.startMs);
}

let cache = { at: 0, list: [] };
async function contestsCached() {
  if (Date.now() - cache.at < 5 * 60000 && cache.list.length) return cache.list;
  const list = await getAllContests();
  if (list.length) cache = { at: Date.now(), list };
  return cache.list;
}

app.get("/contests", async (req, res) => {
  const list = await contestsCached();
  res.json(list.map(c => ({ ...c, start: istTime(c.startMs) })));
});

// ---------------------------------------------------------------- accounts
const emailOk = e => /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(e);

app.post("/signup", async (req, res) => {
  try {
    const email = String(req.body.email || "").toLowerCase().trim();
    const password = String(req.body.password || "");
    let platforms = Array.isArray(req.body.platforms) ? req.body.platforms.filter(p => PLATFORMS.includes(p)) : PLATFORMS;
    if (!platforms.length) platforms = PLATFORMS;
    if (!emailOk(email)) return res.status(400).json({ error: "Enter a valid email" });
    if (password.length < 8) return res.status(400).json({ error: "Password must be at least 8 characters" });
    if (await User.findOne({ email })) return res.status(400).json({ error: "This email is already registered" });

    const user = await User.create({ email, passwordHash: await bcrypt.hash(password, 10), platforms });
    req.session.userId = user._id;
    sendEmail(email, "Welcome to Just Missed!", welcomeHtml(user));      // no await: the page does not wait for the mail
    res.json({ ok: true });
  } catch (e) {
    console.log("Signup error:", e.message);
    res.status(500).json({ error: "Something went wrong" });
  }
});

app.post("/login", async (req, res) => {
  try {
    const email = String(req.body.email || "").toLowerCase().trim();
    const user = await User.findOne({ email });
    if (!user || !(await bcrypt.compare(String(req.body.password || ""), user.passwordHash))) {
      return res.status(400).json({ error: "Wrong email or password" });
    }
    req.session.userId = user._id;
    res.json({ ok: true });
  } catch (e) {
    res.status(500).json({ error: "Something went wrong" });
  }
});

app.post("/logout", (req, res) => req.session.destroy(() => res.json({ ok: true })));

app.get("/me", async (req, res) => {
  if (!req.session.userId) return res.status(401).json({ error: "Not logged in" });
  const user = await User.findById(req.session.userId);
  if (!user) return res.status(401).json({ error: "Not logged in" });
  res.json({ email: user.email, platforms: user.platforms, remindBeforeMin: user.remindBeforeMin, emailOn: user.emailOn });
});

// open this in the browser while logged in to check that email works
app.get("/test-email", async (req, res) => {
  if (!req.session.userId) return res.status(401).send("Log in first, then open this page again.");
  const user = await User.findById(req.session.userId);
  const r = await sendEmail(user.email, "Just Missed test email", welcomeHtml(user));
  res.send(r.ok ? "Sent! Check " + user.email + " (and the spam folder)." : "Email failed: " + r.error);
});

app.get("/unsubscribe", async (req, res) => {
  const { u, t } = req.query;
  if (!u || t !== unsubToken(u)) return res.status(400).send("Invalid link");
  await User.updateOne({ _id: u }, { emailOn: false });
  res.send("<body style='font-family:Segoe UI,sans-serif;text-align:center;padding:60px'><h2>You are unsubscribed</h2><p>We will not send contest reminder emails any more.</p></body>");
});

// ---------------------------------------------------------------- reminders
async function sendTelegram(text) {
  if (!process.env.TELEGRAM_TOKEN || !process.env.TELEGRAM_CHAT_ID) return;
  try {
    await fetch("https://api.telegram.org/bot" + process.env.TELEGRAM_TOKEN + "/sendMessage", {
      method: "POST", headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ chat_id: process.env.TELEGRAM_CHAT_ID, text })
    });
  } catch (e) { console.log("Telegram error:", e.message); }
}

const toldTelegram = new Set();
let reminding = false;

async function checkAndRemind() {
  if (reminding) return;
  reminding = true;
  try {
    const now = Date.now();
    const contests = await contestsCached();

    // 1) your own Telegram message
    for (const c of contests) {
      const mins = (c.startMs - now) / 60000;
      if (mins > 0 && mins <= TELEGRAM_REMIND_MIN && !toldTelegram.has(contestKey(c))) {
        toldTelegram.add(contestKey(c));
        sendTelegram("⏰ " + c.platform + ": " + c.name + " starts in " + Math.round(mins) + " min\n" + c.url);
      }
    }

    // 2) every registered user by email
    const soon = contests.filter(c => c.startMs > now && c.startMs - now <= 24 * 60 * 60000);
    if (!soon.length || mongoose.connection.readyState !== 1) return;
    const users = await User.find({ emailOn: { $ne: false } });
    for (const user of users) {
      for (const c of soon) {
        const key = contestKey(c);
        if (!isDue(c, user, now) || user.reminded.includes(key)) continue;
        const mins = Math.round((c.startMs - now) / 60000);
        const r = await sendEmail(user.email, "⏰ " + c.platform + ": " + c.name + " starts in " + mins + " min", reminderHtml(c, mins, user));
        if (r.ok) await User.updateOne({ _id: user._id }, { $addToSet: { reminded: key } });
      }
    }
  } catch (e) {
    console.log("Reminder check failed:", e.message);
  } finally {
    reminding = false;
  }
}
setInterval(checkAndRemind, 60 * 1000);
setTimeout(checkAndRemind, 10 * 1000);

app.listen(PORT, () => console.log("Server running on http://localhost:" + PORT));