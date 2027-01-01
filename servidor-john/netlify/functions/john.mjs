// Conversa com o John: recebe a fala do app e devolve a transcrição, a resposta ou as correções.
// As chaves da IA são colocadas pelo Netlify (AI Gateway). JOHN_CODE é o código pessoal que libera o uso.
import { createHash, timingSafeEqual } from 'node:crypto';
import Anthropic from '@anthropic-ai/sdk';
import { GoogleGenAI } from '@google/genai';
import { getStore } from '@netlify/blobs';
import * as J from '../../john.mjs';

const CORS = { 'access-control-allow-origin': J.ORIGIN, 'access-control-allow-headers': 'content-type, x-john-code', 'access-control-max-age': '86400', vary: 'origin', 'cache-control': 'no-store' };
const reply = (body, status = 200) => Response.json(body, { status, headers: CORS });
const sha = (v) => createHash('sha256').update(v).digest();
const allowed = (code) => { const own = Netlify.env.get('JOHN_CODE'); return Boolean(own) && timingSafeEqual(sha(own), sha(code ?? '')); };

export default async (req) => {
  if (req.method === 'OPTIONS') return new Response(null, { status: 204, headers: CORS });
  if (!allowed(req.headers.get('x-john-code'))) return reply({ error: 'codigo' }, 401);
  const ask = J.parse(await req.json().catch(() => null));
  if (!ask) return reply({ error: 'pedido' }, 400);
  if (ask.mode === 'ping') return reply({ ok: true });
  try {
    const store = getStore({ name: 'john', consistency: 'strong' });
    const key = `gasto-${new Date().toISOString().slice(0, 7)}`;
    const spent = Number(await store.get(key)) || 0;
    if (spent >= J.MONTHLY_USD) return reply({ error: 'limite' }, 429);
    const [out, cost] = await run(ask);
    await store.set(key, String(spent + cost));
    return reply(out);
  } catch (error) {
    console.error('[john]', ask.mode, error?.status ?? '', error?.message); // sem o conteúdo da conversa
    return reply({ error: error?.status === 429 ? 'ocupado' : 'falha' }, 502);
  }
};

async function run(ask) {
  if (ask.mode === 'ouvir') {
    const r = await new GoogleGenAI({}).models.generateContent({ model: J.EAR, contents: [{ inlineData: { mimeType: 'audio/wav', data: ask.audio } }, { text: J.HEAR_PROMPT }] });
    return [{ text: J.heard(r.text) }, J.earCost(r.usageMetadata)];
  }
  const review = ask.mode === 'corrigir';
  const r = await new Anthropic({ timeout: 40000, maxRetries: 1 }).messages.create({
    model: J.CLAUDE, max_tokens: review ? 6000 : 1500,
    output_config: review ? { effort: 'low', format: { type: 'json_schema', schema: J.REVIEW_SCHEMA } } : { effort: 'low' },
    ...(review ? {} : { system: J.system(ask) }),
    messages: review ? [{ role: 'user', content: J.reviewPrompt(ask) }] : J.turns(ask.log),
  });
  const said = r.content.filter((b) => b.type === 'text').map((b) => b.text).join('').trim();
  if (r.stop_reason !== 'end_turn' || !said) throw new Error(`parada: ${r.stop_reason}`);
  return [review ? JSON.parse(said) : { text: said }, J.claudeCost(r.usage)];
}

export const config = { path: '/api/john', method: ['POST', 'OPTIONS'], rateLimit: { windowLimit: 60, windowSize: 60, aggregateBy: ['ip', 'domain'] } };
