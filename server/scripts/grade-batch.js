// Grades a batch of answers with the SAME grader the app uses (same prompt, same model, same clamping).
// It is used for the grading-quality study, so the study measures the real system.
//
//   node scripts/grade-batch.js <input.jsonl> <output.jsonl> [--limit 5] [--delay 700]
//
// Safe to stop and run again: answers that already have a score in the output file are skipped.

require('dotenv').config();
const fs = require('fs');
const { evaluateAnswer } = require('../src/services/viva.service');

function parseArgs(argv) {
  const files = [];
  const options = { limit: Infinity, delay: 7000 };
  for (let i = 0; i < argv.length; i += 1) {
    if (argv[i] === '--limit') options.limit = Number(argv[(i += 1)]);
    else if (argv[i] === '--delay') options.delay = Number(argv[(i += 1)]);
    else files.push(argv[i]);
  }
  return { files, options };
}

const readJsonl = (path) =>
  fs.existsSync(path)
    ? fs.readFileSync(path, 'utf8').split('\n').filter(Boolean).map((line) => JSON.parse(line))
    : [];

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

async function main() {
  const { files, options } = parseArgs(process.argv.slice(2));
  const [inputPath, outputPath] = files;
  if (!inputPath || !outputPath || Number.isNaN(options.limit) || Number.isNaN(options.delay)) {
    console.error('Usage: node scripts/grade-batch.js <input.jsonl> <output.jsonl> [--limit N] [--delay ms]');
    process.exit(1);
  }

  const rows = readJsonl(inputPath);
  const alreadyGraded = new Set(readJsonl(outputPath).map((r) => r.answer_id));
  const todo = rows.filter((r) => !alreadyGraded.has(r.answer_id)).slice(0, options.limit);
  console.log(`${rows.length} answers in the input, ${alreadyGraded.size} already graded, grading ${todo.length} now.`);

  let done = 0;
  let failed = 0;
  for (const row of todo) {
    try {
      const result = await evaluateAnswer({
        submission: { content: row.code },
        question: row.question,
        answer: row.answer,
        topic: { name: row.topic },
      });
      fs.appendFileSync(
        outputPath,
        `${JSON.stringify({
          answer_id: row.answer_id,
          llm_score: result.score,
          llm_consistency: result.consistency,
          llm_feedback: result.feedback,
          model: process.env.GROQ_MODEL || 'default',
          graded_at: new Date().toISOString(),
        })}\n`
      );
      done += 1;
      if (done % 10 === 0) console.log(`  ${done}/${todo.length} graded`);
    } catch (err) {
      failed += 1;
      console.error(`  answer ${row.answer_id} failed: ${err.message}`);
    }
    await sleep(options.delay);
  }

  console.log(`Finished. Graded ${done}, failed ${failed}.${failed ? ' Run the same command again to retry the failed ones.' : ''}`);
}

main();