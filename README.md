# CodeViva

AI-powered adaptive viva platform: it analyses a student's submission, asks submission-specific
questions whose depth adapts to the strength of each answer, and gives the instructor an
evidence-based report. Decision support for instructors, not cheating detection.

**Stack:** React + Vite + Tailwind, Node.js + Express, MySQL (Sequelize), Groq LLM, Piston (code execution, planned)

## Progress
- [x] Phase 1: DB models, JWT auth (access + refresh rotation)
- [x] Phase 2: Assignments and submissions APIs with ownership checks
- [x] Phase 3: Groq LLM service, AI analysis into a knowledge profile
- [x] Phase 4: Adaptive viva engine
- [ ] Phase 5: Assessment and report, execution stub
- [ ] Phase 6: Frontend (auth, instructor, student submit)
- [ ] Phase 7: Frontend (viva chat, report), seed data, tests

## Run the server
1. Create a MySQL database named `codeviva`
2. `cd server && cp .env.example .env` and fill in the values
3. `npm install`
4. `npm run dev`