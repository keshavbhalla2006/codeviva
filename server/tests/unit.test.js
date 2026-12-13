const engine = require('../src/services/viva.engine');
const { normalizeDimensions, consistencyRow, buildFlags } = require('../src/services/assessment.service');
const { normalizeProfile } = require('../src/services/analysis.service');

const profile = { topics: [1, 2, 3, 2].map((d, i) => ({ name: `T${i + 1}`, why_ask: 'w', evidence: 'e', suggested_depth: d })) };

// Plays a list of answer labels through the engine and returns the question chosen after each one
function play(max, labels) {
  let state = engine.startState(profile, max);
  const path = [`T${state.pending.topicIndex + 1}/${state.pending.type}/${state.pending.depth}`];
  for (const label of labels) {
    if (!state.pending) break;
    state = engine.applyAnswer(state, label).state;
    path.push(state.pending ? `T${state.pending.topicIndex + 1}/${state.pending.type}/${state.pending.depth}` : 'END');
  }
  return path;
}

describe('viva engine', () => {
  test('scores map to strong / partial / weak at the documented thresholds', () => {
    expect([0.95, 0.7, 0.69, 0.4, 0.39, 0].map(engine.scoreToClass)).toEqual(['strong', 'strong', 'partial', 'partial', 'weak', 'weak']);
  });

  test('the opening question starts at depth 2 at most', () => {
    expect(play(8, [])[0]).toBe('T1/base/1'); // topic 1 suggests depth 1
    expect(engine.startState({ topics: [{ name: 'X', why_ask: '', evidence: '', suggested_depth: 3 }] }, 5).pending.depth).toBe(2);
  });

  test('strong answers go deeper until depth 3, then the next topic', () => {
    expect(play(8, ['strong', 'strong', 'strong'])).toEqual(['T1/base/1', 'T1/deeper/2', 'T1/deeper/3', 'T2/base/2']);
  });

  test('a topic never gets more than 3 questions', () => {
    const path = play(12, ['weak', 'weak', 'weak', 'weak']);
    const t1 = path.filter((p) => p.startsWith('T1/')).length;
    expect(t1).toBeLessThanOrEqual(3);
  });

  test('partial gets one clarifying follow-up, weak gets one foundational question', () => {
    expect(play(8, ['partial', 'partial'])).toEqual(['T1/base/1', 'T1/clarifying/1', 'T2/base/2']);
    expect(play(8, ['weak', 'weak'])).toEqual(['T1/base/1', 'T1/foundational/1', 'T2/base/2']);
  });

  test('the viva ends when the question budget is used up', () => {
    expect(play(3, ['strong', 'strong', 'strong'])).toEqual(['T1/base/1', 'T1/deeper/2', 'T1/deeper/3', 'END']);
  });

  test('the viva ends early when every topic is covered', () => {
    const one = { topics: [{ name: 'Only', why_ask: '', evidence: '', suggested_depth: 3 }] };
    let state = engine.startState(one, 10);
    while (state.pending) state = engine.applyAnswer(state, 'strong').state;
    expect(state.asked_total).toBe(2); // base at depth 2, then deeper at depth 3
  });

  test('applyAnswer does not change the state it is given', () => {
    const state = engine.startState(profile, 5);
    const before = JSON.stringify(state);
    engine.applyAnswer(state, 'strong');
    expect(JSON.stringify(state)).toBe(before);
  });
});

describe('report building blocks', () => {
  const transcript = [
    { n: 1, topic: 'A', score: 0.9, classification: 'strong', consistency: 'consistent' },
    { n: 2, topic: 'A', score: 0.1, classification: 'weak', consistency: 'inconsistent', consistency_note: 'says X, code does Y' },
    { n: 3, topic: 'B', score: 0.1, classification: 'weak', consistency: 'unclear' },
    { n: 4, topic: 'B', score: 0.2, classification: 'weak', consistency: 'consistent' },
  ];

  test('a dimension score is pulled back to within 0.2 of the answers it cites', () => {
    const rows = normalizeDimensions({ dimensions: { conceptual_understanding: { score: 1, questions: [2], evidence: 'e' } } }, transcript);
    expect(rows[0].score).toBe(0.3);
  });

  test('no valid cited question means no score ("not assessed")', () => {
    const rows = normalizeDimensions(
      { dimensions: { technical_knowledge: { score: 0.8, questions: [99], evidence: 'e' }, problem_solving: { score: null, questions: [], evidence: 'none' } } },
      transcript
    );
    const byName = Object.fromEntries(rows.map((r) => [r.dimension, r]));
    expect(byName['Technical Knowledge'].score).toBeNull();
    expect(byName['Problem Solving'].score).toBeNull();
    expect(byName['Submission Familiarity'].score).toBeNull(); // missing from the model output entirely
    expect(byName['Technical Knowledge'].evidence_text).toMatch(/^Not assessed/);
  });

  test('consistency score counts consistent as 1, unclear as half, inconsistent as 0', () => {
    const row = consistencyRow(transcript);
    expect(row.score).toBe(0.63); // (2 consistent + 0.5 unclear) / 4
    expect(row.evidence_text).toMatch(/Q2: says X, code does Y/);
  });

  test('flags use neutral wording and cover inconsistency and low understanding', () => {
    const flags = buildFlags(transcript);
    expect(flags.map((f) => f.type)).toEqual(['inconsistency', 'low_understanding']);
    expect(flags[0].message).toMatch(/requiring instructor review/);
    expect(flags[1].topic).toBe('B');
    expect(JSON.stringify(flags)).not.toMatch(/cheat|plagiar|dishonest/i);
  });
});

describe('analysis cleaning', () => {
  const topic = (name, depth) => ({ name, why_ask: 'w', evidence: 'e', suggested_depth: depth });

  test('clamps depth, drops unknown keys and caps execution candidates for code', () => {
    const profile = normalizeProfile(
      { topics: [topic('a', 7), topic('b', 'x'), topic('c', 0)], execution_candidates: [1, 2, 3, 4].map((i) => ({ description: `d${i}`, input: 'x' })), junk: 1 },
      { isCode: true, truncated: false }
    );
    expect(profile.topics.map((t) => t.suggested_depth)).toEqual([3, 2, 1]);
    expect(profile.execution_candidates).toHaveLength(3);
    expect(profile.junk).toBeUndefined();
  });

  test('refuses an analysis with too few topics, and ignores execution candidates for non-code work', () => {
    expect(() => normalizeProfile({ topics: [topic('only', 1)] }, { isCode: true })).toThrow(/too few/);
    const general = normalizeProfile({ topics: [topic('a', 1), topic('b', 1), topic('c', 1)], execution_candidates: [{ description: 'x', input: 'y' }] }, { isCode: false });
    expect(general.execution_candidates).toEqual([]);
  });
});