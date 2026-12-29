// Anota os números que já são públicos no perfil: seguidores, curtidas, comentários e visualizações. Só leitura no Instagram.
// Alcance, salvamentos e compartilhamentos ficam de fora, porque este repositório é público.
import { readFileSync, writeFileSync, existsSync } from 'node:fs';
const TOKEN = process.env.IG_TOKEN, CONTA = process.env.IG_CONTA || 'padcrm', API = process.env.IG_API_FB || 'https://graph.facebook.com/v27.0';
const limpa = (t) => String(t).split(TOKEN).join('***').replace(/access_token=[^&\s"]+/g, 'access_token=***');
async function le(caminho, dados = {}) {
  const r = await fetch(`${API}/${caminho}?${new URLSearchParams({ ...dados, access_token: TOKEN })}`);
  const j = await r.json().catch(() => ({}));
  if (!r.ok || j.error) throw new Error(`${caminho}: ${j.error?.message || 'HTTP ' + r.status}`);
  return j;
}
async function main() {
  if (!TOKEN) throw new Error('falta o segredo IG_TOKEN');
  let eu;
  for (const c of (await le('me/assigned_instagram_accounts', { fields: 'id' })).data || []) {
    const d = await le(c.id, { fields: 'username,followers_count,media_count' });
    if (d.username === CONTA) eu = d;
  }
  if (!eu) throw new Error(`a chave não dá acesso à @${CONTA}`);
  const posts = []; let aviso = '';
  for (const m of (await le(`${eu.id}/media`, { fields: 'id,caption,timestamp,like_count,comments_count,permalink', limit: '30' })).data || []) {
    let views = null;
    try { views = (await le(`${m.id}/insights`, { metric: 'views' })).data?.[0]?.values?.[0]?.value ?? null; } catch (e) { aviso = e.message; }
    posts.push({ id: m.id, titulo: String(m.caption || '').split('\n')[0].slice(0, 70), em: m.timestamp, link: m.permalink, views, curtidas: m.like_count ?? null, comentarios: m.comments_count ?? null });
  }
  const hist = existsSync('metricas.json') ? JSON.parse(readFileSync('metricas.json', 'utf8')) : [];
  hist.push({ medido_em: new Date().toISOString(), seguidores: eu.followers_count, posts });
  writeFileSync('metricas.json', JSON.stringify(hist.slice(-120), null, 1) + '\n');
  console.log(`::notice::Seguidores ${eu.followers_count}, ${posts.length} posts medidos`);
  if (aviso) console.log(limpa(`::warning::Sem visualizações: ${aviso}`));
}
main().catch((e) => { console.log(limpa('::error::' + e.message)); process.exitCode = 1; });
