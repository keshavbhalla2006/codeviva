// Code execution through a Piston server.
// While EXECUTION_ENABLED is not "true", everything here reports "not available" and the rest of the
// app carries on (Functional Correctness is shown as "not assessed").

const LANGUAGE_MAP = { java: 'java', javascript: 'javascript', python: 'python', cpp: 'c++', c: 'c' };
const MAX_OUTPUT_CHARS = 500;
const MAX_TESTS = 20;

const executionEnabled = () => process.env.EXECUTION_ENABLED === 'true' && Boolean(process.env.PISTON_URL);

const normalise = (s) => String(s || '').replace(/\r\n/g, '\n').trim();
const clip = (s) => String(s || '').slice(0, MAX_OUTPUT_CHARS);

// Runs one program once. Returns { ok, stage, stdout, stderr }.
async function runCode({ language, code, fileName, stdin }) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 30000);
  try {
    const res = await fetch(`${process.env.PISTON_URL.replace(/\/$/, '')}/api/v2/execute`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        language: LANGUAGE_MAP[language] || language,
        version: '*',
        files: [{ ...(fileName ? { name: fileName } : {}), content: code }],
        stdin: stdin || '',
        compile_timeout: 10000,
        run_timeout: 5000,
      }),
      signal: controller.signal,
    });
    if (!res.ok) throw new Error(`Piston returned ${res.status}`);
    const data = await res.json();

    if (data.compile && data.compile.code !== 0 && data.compile.code !== undefined) {
      return { ok: false, stage: 'compile', stdout: '', stderr: clip(data.compile.stderr || data.compile.output) };
    }
    const run = data.run || {};
    return { ok: run.code === 0, stage: 'run', stdout: run.stdout || '', stderr: clip(run.stderr) };
  } finally {
    clearTimeout(timer);
  }
}

// Runs the instructor's test cases against the student's code.
// Returns { available: false, reason } or { available: true, total, passed, results }.
async function runTests({ assignment, submission }) {
  if (assignment.submission_type !== 'code') return { available: false, reason: 'Not a code assignment' };
  const cases = Array.isArray(assignment.test_cases) ? assignment.test_cases.slice(0, MAX_TESTS) : [];
  if (!cases.length) return { available: false, reason: 'No test cases are defined for this assignment' };
  if (!executionEnabled()) return { available: false, reason: 'Code execution is disabled on this server' };

  const results = [];
  for (let i = 0; i < cases.length; i += 1) {
    try {
      const out = await runCode({
        language: assignment.language,
        code: submission.content,
        fileName: submission.file_name,
        stdin: cases[i].input,
      });
      const passed = out.ok && normalise(out.stdout) === normalise(cases[i].expected_output);
      results.push({
        index: i + 1,
        passed,
        stage: out.stage,
        actual_output: clip(out.stdout),
        error: out.ok ? null : out.stderr || 'Program failed',
      });
    } catch (err) {
      results.push({ index: i + 1, passed: false, stage: 'error', actual_output: '', error: err.message });
    }
  }
  return { available: true, total: results.length, passed: results.filter((r) => r.passed).length, results };
}

module.exports = { executionEnabled, runCode, runTests };