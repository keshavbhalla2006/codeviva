# CodeViva

An AI-assisted viva platform for colleges. After a student submits an assignment, CodeViva analyses the
work, then asks submission-specific questions whose depth adapts to how well each answer is explained.
The instructor gets an evidence-based report and always makes the final decision.

CodeViva is decision support. It does not detect cheating and does not prove authorship.

## How the adaptive viva works

1. **Analysis.** An LLM reads the submission and builds a *knowledge profile*: technologies, concepts,
   design decisions, and 4 to 8 topics worth asking about.
2. **Ask.** The LLM writes one question about a topic, grounded in the student's own work.
3. **Grade.** The LLM scores the answer from 0 to 1 and says whether it is consistent with the submission.
4. **Decide.** Plain code (`viva.engine.js`, no LLM) picks the next step from the score:
   strong goes deeper (up to depth 3), partial gets one clarifying follow-up, weak gets one simpler
   foundational question. A topic gets at most 3 questions. The session ends at the question budget.
5. **Report.** Seven dimensions are scored. Five are judged by the LLM and must cite question numbers
   (no evidence, no score). Consistency and Functional Correctness are computed in code.

## Stack

React 19, Vite, Tailwind CSS 4, React Router, Axios, Node.js, Express 5, Sequelize with MySQL,
JWT (access and rotating refresh tokens), Groq LLM API, Piston for code execution (optional, off by default).

## Getting started

Needs Node 18 or newer and MySQL.

```bash
# 1. database
mysql> CREATE DATABASE codeviva;

# 2. server
cd server
cp .env.example .env        # fill in DB_PASSWORD, the JWT secrets and GROQ_API_KEY
npm install
npm run dev                 # http://localhost:5000

# 3. client (second terminal)
cd client
cp .env.example .env
npm install
npm run dev                 # http://localhost:5173

# 4. optional demo data (no AI key needed to browse it)
cd server && npm run seed
```

Demo logins (password `password123`): `demo.instructor@codeviva.test`, `asha@codeviva.test` (finished viva and
report), `ravi@codeviva.test` (ready for a live viva).

## Tests

```bash
cd server && npm test       # 37 tests, in-memory database, AI mocked
cd client && npm test       # 20 tests, API mocked
```

## API overview

| Area | Endpoints |
|---|---|
| Auth | `POST /api/auth/register`, `login`, `refresh`, `logout`; `GET /api/auth/me` |
| Assignments | `POST /api/assignments` (instructor), `GET /api/assignments`, `GET` and `PUT /api/assignments/:id`, `GET /api/assignments/:id/submissions` (instructor) |
| Submissions | `POST /api/assignments/:id/submissions`, `GET /api/submissions/mine`, `GET` and `PUT /api/submissions/:id`, `POST /api/submissions/:id/analyze` |
| Viva | `POST /api/viva/start` (also resumes), `GET /api/viva/:id`, `POST /api/viva/:id/answer` |
| Reports | `GET /api/reports/:sessionId`, `POST /api/reports/:sessionId/regenerate` (instructor) |

## Design decisions

- **Ownership checks on every route.** Someone else's submission or viva returns 404, so its existence is not revealed.
- **Students never see grades, topics or the knowledge profile.** They would reveal how the examiner adapts.
- **Each viva turn is saved all at once or not at all.** AI calls happen first; if one fails, nothing is saved and the student resends.
- **A per-session lock** stops double submits from grading the same answer twice.
- **Untrusted text is fenced.** Student text goes into prompts inside tags with tag-like text neutralised, and every model answer is validated and clamped before it is stored.
- **Refresh tokens rotate**, and reusing an old one revokes all of that user's tokens.
- **Neutral report wording.** Flags say "requires instructor review" and "low demonstrated understanding".

## Known limitations

- Answers are typed, so a student could paste a question into another AI tool. The report is evidence, not proof.
- Code execution (Piston) is off by default and was only tested against a fake server. Functional Correctness shows "not assessed" until it is enabled.
- Execution-based answer verification and voice answers are not built.
- Assignments are visible to every student (no enrollment or courses).
- Students cannot see their own results; there is no release step for instructors yet.
- Tokens are kept in localStorage; httpOnly cookies would be safer against XSS.
- One viva per submission; the work is analysed from the first 12,000 characters.
- Background jobs run inside the server process, so a restart can leave a job stuck (the retry buttons recover from that).

## Project layout

```
server/src   config, models, middleware, controllers, routes, services (llm, analysis, viva engine, viva, assessment, execution)
server/tests unit, API and viva-flow tests      server/scripts  demo seed
client/src   lib (api, format), context, components, pages (instructor, student)
client/tests page and flow tests
```