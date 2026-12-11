# TECHSPRINT — Online Mobile Quiz Arena

A responsive team quiz website. Participants join from Android/iPhone browsers using the hosted public URL or QR code. The admin dashboard controls the session and rounds.

## Competition setup
- Register up to 40 teams (team name + member names + session code).
- Round 1: 20 questions; top 20 teams qualify.
- Round 2: 25 questions; top 10 teams qualify.
- Round 3: 30 questions.
- Import exactly 75 questions: 20 Easy, 25 Intermediate, 30 Hard. The app shuffles and distributes them as 8/7/5, 7/8/10, and 5/10/15 by difficulty across rounds.
- Default question timer: 60 seconds; admin can change it.
- Leaderboard ranks by total response time (lower is better); missed questions add the full time limit.

## Deploy online with Render
1. Create a GitHub account and a new **private** repository named `techsprint-quiz`.
2. Extract this ZIP on your computer and upload all files/folders (including `render.yaml`) into the repository.
3. In Render, choose **New → Blueprint**, connect GitHub, and select the repository.
4. Review the Blueprint. It creates a Node web service and a persistent disk mounted at `/var/data` (paid Render service/disk may be required).
5. Deploy. Wait until Render reports the service is live. Your public URL will look like `https://your-service-name.onrender.com`.
6. Open that URL on your laptop and phones. Admin PIN is generated as the `ADMIN_PIN` environment variable in Render; view it in the service's Environment settings and keep it private.
7. Default participant session code is `TECH2026`. Change it from Admin → Session settings before the event.
8. In Admin, import the 75-question JSON bank, generate the QR code, and share/print it. QR code points to the public hosted URL.

**Important:** Do not use `localhost` or `127.0.0.1` for participant access. Those addresses refer to each participant's own device. Share only the public HTTPS URL / generated QR code. Keep the admin PIN private.

## Local test
- Node.js 18+ required.
- Run `npm install`, then `npm start`.
- Open `http://localhost:3000` on the host computer.
- Local mode defaults: admin PIN `2468`, session code `TECH2026`.

## Question bank format
Paste a JSON array of 75 objects in the Admin question-bank field. Each object needs `text`, four `options`, `answer` (`A`/`B`/`C`/`D`), and `difficulty` (`Easy`/`Intermediate`/`Hard`). Optional `seconds` overrides the default.

Example:
```json
{"text":"What does CPU stand for?","options":["Central Processing Unit","Computer Personal Unit","Core Processing Utility","Central Program Utility"],"answer":"A","difficulty":"Easy"}
```

## Notes
- The service must support WebSockets and persistent writable storage. The included Render Blueprint configures a persistent disk; ephemeral filesystems can lose registrations and results on restart.
- This is an event quiz application, not a hardened high-security identity platform. Protect the admin PIN and use a private repository.
