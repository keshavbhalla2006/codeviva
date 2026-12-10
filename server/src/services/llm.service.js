const GROQ_URL = 'https://api.groq.com/openai/v1/chat/completions';
const REQUEST_TIMEOUT_MS = 45000;
const RETRY_DELAY_MS = 2000;
const MAX_ATTEMPTS = 2;

class LLMError extends Error { }

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

// Models sometimes wrap the JSON in ```json fences even when told not to.
function parseJsonLoose(text) {
    const cleaned = text.trim().replace(/^```(?:json)?\s*/i, '').replace(/\s*```$/, '');
    return JSON.parse(cleaned);
}

async function callOnce({ system, user, temperature, maxTokens }) {
    const apiKey = process.env.GROQ_API_KEY;
    if (!apiKey) throw new LLMError('GROQ_API_KEY is not set in .env');

    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), REQUEST_TIMEOUT_MS);

    try {
        const res = await fetch(GROQ_URL, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${apiKey}` },
            body: JSON.stringify({
                model: process.env.GROQ_MODEL || 'openai/gpt-oss-120b',
                temperature,
                max_completion_tokens: maxTokens,
                // Only sent when set: reasoning models need it, other models may reject it
                ...(process.env.GROQ_REASONING_EFFORT && { reasoning_effort: process.env.GROQ_REASONING_EFFORT }),
                response_format: { type: 'json_object' }, // JSON mode: the prompt must also say "JSON",
                messages: [
                    { role: 'system', content: system },
                    { role: 'user', content: user },
                ],
            }),
            signal: controller.signal,
        });

        if (!res.ok) {
            const body = await res.text().catch(() => '');
            const err = new LLMError(`Groq API error ${res.status}: ${body.slice(0, 200)}`);
            err.retryable = res.status === 429 || res.status >= 500; // rate limit or server trouble
            throw err;
        }

        const data = await res.json();
        const text = data.choices && data.choices[0] && data.choices[0].message && data.choices[0].message.content;
        if (!text) throw new LLMError('Groq returned an empty response');

        try {
            return parseJsonLoose(text);
        } catch {
            const err = new LLMError('The model did not return valid JSON');
            err.retryable = true;
            throw err;
        }
    } catch (err) {
        if (err.name === 'AbortError') {
            const e = new LLMError('Groq request timed out');
            e.retryable = true;
            throw e;
        }
        if (err instanceof TypeError) {
            // fetch throws TypeError for network failures (no internet, DNS, ...)
            const e = new LLMError('Could not reach Groq (network error)');
            e.retryable = true;
            throw e;
        }
        throw err;
    } finally {
        clearTimeout(timer);
    }
}

// Asks the model for a JSON object and returns it parsed. Retries once on temporary failures.
async function callLLM({ system, user, temperature = 0.2, maxTokens = 1500 }) {
    for (let attempt = 1; ; attempt += 1) {
        try {
            return await callOnce({ system, user, temperature, maxTokens });
        } catch (err) {
            if (attempt >= MAX_ATTEMPTS || !err.retryable) throw err;
            await sleep(RETRY_DELAY_MS);
        }
    }
}

module.exports = { callLLM, LLMError };