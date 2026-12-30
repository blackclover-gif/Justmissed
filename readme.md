# Just Missed

Never miss a coding contest again. Just Missed collects upcoming contests from **LeetCode, CodeChef and Codeforces** in one place and sends you an **email reminder** before they start.

**Live demo:** https://justmissed.onrender.com

> The app runs on a free Render server that sleeps when idle. If the first page load is slow, wait up to a minute while it wakes up.

![Home page](screenshot/home.png)
![Dashboard](screenshot/dashboard.png)
![Dashboard 2](screenshot/dashboard2.png)

## Features

- **All contests in one list:** LeetCode, CodeChef and Codeforces, fetched directly from each platform (no third-party aggregator API).
- **User accounts:** register and log in with email and password. Passwords are hashed with bcrypt.
- **Stays logged in:** sessions are stored in MongoDB and last 30 days.
- **Email reminders:** a welcome email on sign-up and a reminder email before upcoming contests, sent with Nodemailer.
- **Unsubscribe link** in emails, protected by a signed token.
- **Optional Telegram notification** support, configured through environment variables.
- **Desktop pet (Windows, optional):** a small animated character that walks around your screen and reminds you of the next contest. See [Desktop pet](#desktop-pet-optional).

## Tech stack

| Part | Technology |
| --- | --- |
| Backend | Node.js, Express 5 |
| Database | MongoDB (Mongoose), MongoDB Atlas |
| Auth and sessions | express-session, connect-mongo, bcryptjs |
| Email | Nodemailer (Gmail) |
| Frontend | HTML, CSS, JavaScript |
| Desktop pet | Python, Pillow |
| Hosting | Render (app), MongoDB Atlas (database), cron-job.org (keep-awake ping) |

## Project structure

```
justmissed/
├── server.js              # Express app, API routes, contest fetching, email reminders
├── public/                # Frontend pages and images
│   ├── index.html         # Home, login and sign-up
│   └── dashboard.html     # Contest dashboard
├── desktop_pet_project/   # Optional Windows desktop pet (Python)
├── package.json
└── .env                   # Your secrets (not committed)
```

## Run it locally

You need Node.js and a MongoDB database (a free MongoDB Atlas cluster works).

```bash
git clone https://github.com/blackclover-gif/Justmissed.git
cd Justmissed
npm install
```

Create a `.env` file in the project root:

```
MONGO_URI=your_mongodb_connection_string
SESSION_SECRET=a_long_random_string
EMAIL_USER=your_gmail_address
EMAIL_PASS=your_gmail_app_password
BASE_URL=http://localhost:3000
# Optional
TELEGRAM_TOKEN=
TELEGRAM_CHAT_ID=
```

Start the server:

```bash
npm run dev     # with auto-restart (nodemon)
# or
npm start
```

Open http://localhost:3000.

> `EMAIL_PASS` must be a Gmail **app password**, not your normal password. Never commit your `.env` file.

## API

| Method | Route | Description |
| --- | --- | --- |
| GET | `/contests` | List of upcoming contests (name, platform, link, start time) |

## Deployment

The app is deployed for free:

1. **MongoDB Atlas** (free M0 cluster) hosts the database.
2. **Render** (free web service) runs `npm install` and `npm run start`, with the environment variables above set in its dashboard and `NODE_ENV=production`.
3. **cron-job.org** pings `/contests` every 10 minutes so the free server stays awake for reminders.

In production the app trusts Render's proxy and uses secure cookies.

## Desktop pet (optional)

A Windows-only desktop companion that lives in `desktop_pet_project/`. It runs on your own computer, separate from the website.

- Walks around your screen and sleeps when you are idle.
- Reminds you about the next contest and suggests a break after an hour of work.
- Right-click menu: next contest, test reminder, walk around, take a nap, pause, exit.
- It only reads the time since your last keyboard or mouse input from Windows. It does not record anything you type.

To run it, install Python, then in `desktop_pet_project/` double-click `run_pet.bat`.

## Known limitations

- The free Render server can sleep, so a reminder can be delayed if the server restarts.
- The desktop pet is Windows only and must be started manually.
- Notifications are sent by email only.

## Roadmap

- Android app version
- Downloadable desktop pet
- More platforms (for example AtCoder)

## Author

Built by [blackclover-gif](https://github.com/blackclover-gif).