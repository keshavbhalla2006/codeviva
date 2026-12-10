// The adaptive part of the viva. Pure functions only: no database, no LLM.
// The LLM writes questions and grades answers; THIS file decides what to ask next.

const MAX_PER_TOPIC = 3; // never dwell on one topic for more than 3 questions
const STRONG_AT = 0.7;
const PARTIAL_AT = 0.4;

// Strong / partial / weak always comes from the score, so the two can never disagree.
const scoreToClass = (score) => (score >= STRONG_AT ? 'strong' : score >= PARTIAL_AT ? 'partial' : 'weak');

// First topic that has not been touched yet. Opening questions start at depth 2 at most.
function nextFreshTopic(state) {
  const i = state.topics.findIndex((t) => !t.done && t.asked === 0);
  if (i === -1) return null;
  return { topicIndex: i, type: 'base', depth: Math.min(2, state.topics[i].suggested_depth) };
}

// Builds the interview state from the knowledge profile and picks the first question.
function startState(profile, maxQuestions) {
  const state = {
    max_questions: maxQuestions,
    asked_total: 0,
    pending: null,
    topics: profile.topics.map((t) => ({
      name: t.name,
      why_ask: t.why_ask,
      evidence: t.evidence,
      suggested_depth: t.suggested_depth,
      asked: 0,
      had_clarifying: false,
      had_foundational: false,
      depth_reached: 0, // deepest level the student answered strongly
      done: false,
    })),
  };
  state.pending = nextFreshTopic(state);
  return state;
}

// Records the graded answer to state.pending and decides what comes next.
// Returns { state, next }. next === null means the viva is over.
//   strong  -> go deeper on the same topic (until depth 3)
//   partial -> one clarifying follow-up on the same topic
//   weak    -> one simpler, foundational question on the same topic
// After that, or when the topic has had 3 questions, move to the next untouched topic.
function applyAnswer(state, classification) {
  const s = JSON.parse(JSON.stringify(state)); // work on a copy so callers can save it cleanly
  const cur = s.pending;
  const topic = s.topics[cur.topicIndex];

  topic.asked += 1;
  s.asked_total += 1;
  if (classification === 'strong') topic.depth_reached = Math.max(topic.depth_reached, cur.depth);

  // The session budget is used up
  if (s.asked_total >= s.max_questions) {
    s.pending = null;
    return { state: s, next: null };
  }

  let follow = null;
  if (topic.asked < MAX_PER_TOPIC) {
    if (classification === 'strong' && cur.depth < 3) {
      follow = { type: 'deeper', depth: cur.depth + 1 };
    } else if (classification === 'partial' && !topic.had_clarifying) {
      topic.had_clarifying = true;
      follow = { type: 'clarifying', depth: cur.depth };
    } else if (classification === 'weak' && !topic.had_foundational) {
      topic.had_foundational = true;
      follow = { type: 'foundational', depth: Math.max(1, cur.depth - 1) };
    }
  }

  let next;
  if (follow) {
    next = { topicIndex: cur.topicIndex, ...follow };
  } else {
    topic.done = true;
    next = nextFreshTopic(s); // null when every topic has been covered
  }
  s.pending = next;
  return { state: s, next };
}

module.exports = { MAX_PER_TOPIC, STRONG_AT, PARTIAL_AT, scoreToClass, startState, applyAnswer };