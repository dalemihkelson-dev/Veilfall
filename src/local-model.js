// Optional local model adapter. Off unless civ.js is started with --rulers=local.
// Speaks the OpenAI chat-completions shape used by Ollama and llama.cpp.
// Loopback only, so a mistaken URL cannot bill a hosted provider. No new dependency.

const EMPTY_KEYS = ['thoughts', 'notes', 'civ_name', 'motto', 'policy', 'doctrine', 'crisis_choice', 'crisis_target', 'city_orders', 'unit_orders', 'research', 'diplomacy', 'messages', 'gifts', 'sabotage'];

function extractJson(text) {
  const raw = String(text || '');
  try { return JSON.parse(raw); } catch { /* fall through */ }
  const m = raw.match(/\{[\s\S]*\}/);
  if (m) { try { return JSON.parse(m[0]); } catch { /* fall through */ } }
  return null;
}

export function assertLoopback(url) {
  let parsed;
  try { parsed = new URL(url); } catch { throw new Error(`Local model URL is not a URL: ${url}`); }
  if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
    throw new Error(`Local model URL must be http or https: ${url}`);
  }
  const host = parsed.hostname.replace(/^\[|\]$/g, '');
  if (host !== '127.0.0.1' && host !== 'localhost' && host !== '::1') {
    throw new Error(`Refusing non-loopback local-model URL ${url}. A remote host can bill a provider. Use 127.0.0.1, localhost, or ::1, or run --rulers=free.`);
  }
  return parsed;
}

function messageText(content) {
  if (typeof content === 'string') return content;
  if (Array.isArray(content)) return content.map((part) => part?.text || '').join('');
  return '';
}

export class LocalModelPlayer {
  constructor(preset, opts = {}) {
    this.preset = preset || { label: 'Local model', model: 'local', provider: 'local' };
    this.baseUrl = String(opts.baseUrl || 'http://127.0.0.1:11434/v1').replace(/\/$/, '');
    this.model = opts.model || 'local';
    this.fetchImpl = opts.fetchImpl || globalThis.fetch;
    this.timeoutMs = opts.timeoutMs || 60_000;
    assertLoopback(this.baseUrl);
    this.usage = { input: 0, output: 0, cacheRead: 0, calls: 0, failures: 0, local: true };
  }

  async complete(system, user) {
    const body = {
      model: this.model,
      temperature: 0.2,
      messages: [
        { role: 'system', content: system },
        { role: 'user', content: `${user}\n\nReply with ONLY a JSON object.` },
      ],
    };
    let lastErr;
    for (let attempt = 0; attempt < 2; attempt++) {
      try {
        const res = await this.fetchImpl(`${this.baseUrl}/chat/completions`, {
          method: 'POST',
          headers: { 'content-type': 'application/json' },
          body: JSON.stringify(body),
          signal: AbortSignal.timeout(this.timeoutMs),
          // Never follow redirects: a loopback server could bounce us to a remote (billable) host.
          redirect: 'error',
        });
        if ((res.status >= 300 && res.status < 400) || res.type === 'opaqueredirect' || res.redirected) {
          const err = new Error(`Local model at ${this.baseUrl} tried to redirect; redirects are refused. This mode does not fall back to a paid API.`);
          err.fatal = true;
          throw err;
        }
        const data = await res.json().catch(() => ({}));
        if (!res.ok) {
          const msg = data.error?.message || res.statusText || `HTTP ${res.status}`;
          const err = new Error(`Local model ${this.model} at ${this.baseUrl} returned ${res.status}: ${msg}. This mode does not fall back to a paid API.`);
          if (res.status === 401 || res.status === 402 || res.status === 403) err.fatal = true;
          throw err;
        }
        this.usage.calls++;
        this.usage.input += data.usage?.prompt_tokens || 0;
        this.usage.output += data.usage?.completion_tokens || 0;
        const text = messageText(data.choices?.[0]?.message?.content);
        const parsed = extractJson(text);
        if (parsed && typeof parsed === 'object') return parsed;
        const line = text.trim().slice(0, 900);
        if (line) return { line, text: line };
        throw new Error('unparseable local reply');
      } catch (err) {
        if (err.fatal || err.name === 'TimeoutError' || /not reachable|ECONNREFUSED|fetch failed|ENOTFOUND/i.test(String(err.message || err))) {
          const fatal = new Error(`Local model at ${this.baseUrl} is not reachable (${err.message}). Start Ollama or llama.cpp there, or use --rulers=free. This mode does not fall back to a paid API.`);
          fatal.fatal = true;
          throw fatal;
        }
        lastErr = err;
      }
    }
    this.usage.failures++;
    const failed = new Error(`${lastErr?.message || 'local model failed'}. This mode does not fall back to a paid API.`);
    failed.fatal = true;
    throw failed;
  }

  async decide(system, view) {
    try {
      const hint = `Required keys: ${EMPTY_KEYS.join(', ')}. Use "" or [] or false when you have nothing to say for that key.`;
      const parsed = await this.complete(system, `${view}\n\n${hint}`);
      const orders = parsed && typeof parsed === 'object' ? parsed : null;
      if (!orders || !('city_orders' in orders || 'diplomacy' in orders || 'thoughts' in orders)) {
        const err = new Error('Local model did not return orders JSON. This mode does not fall back to a paid API.');
        err.fatal = true;
        throw err;
      }
      return { thoughts: '', notes: '', civ_name: '', motto: '', policy: '', doctrine: '', crisis_choice: '', crisis_target: '', city_orders: [], unit_orders: [], research: false, diplomacy: [], messages: [], gifts: [], sabotage: '', ...orders };
    } catch (err) {
      if (err.fatal) throw err;
      this.usage.failures++;
      return { thoughts: '', notes: '', _error: String(err.message || err) };
    }
  }

  async ask(system, prompt) {
    try {
      return await this.complete(system, prompt);
    } catch (err) {
      if (err.fatal) throw err;
      return null;
    }
  }
}
