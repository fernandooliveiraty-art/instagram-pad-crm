// Publica no Instagram o que está na agenda.json, aprovado e na hora. A chave vem só do segredo IG_TOKEN.
import { readFileSync, writeFileSync, existsSync } from 'node:fs';
// Login unificado (Facebook) primeiro; login do Instagram como segunda opção.
const API_FB = process.env.IG_API_FB || 'https://graph.facebook.com/v27.0';
const API_IG = process.env.IG_API_IG || 'https://graph.instagram.com/v27.0';
let API = API_FB;
const TOKEN = process.env.IG_TOKEN, REPO = process.env.GITHUB_REPOSITORY, SHA = process.env.GITHUB_SHA;
const CONTA = process.env.IG_CONTA || 'padcrm';
const ESPERA = Number(process.env.IG_ESPERA_MS || 30000);
const ATRASO_MAX = 12 * 3600e3; // depois disso não publica sozinho
const agora = process.env.IG_AGORA ? new Date(process.env.IG_AGORA) : new Date();
const dorme = (ms) => new Promise((r) => setTimeout(r, ms));
const limpa = (t) => String(t).split(TOKEN).join('***').replace(/access_token=[^&\s"]+/g, 'access_token=***');
const primeira = (t) => String(t || '').trim().split('\n')[0].trim();

async function chama(metodo, caminho, dados = {}) {
  const q = new URLSearchParams({ ...dados, access_token: TOKEN });
  const r = metodo === 'GET' ? await fetch(`${API}/${caminho}?${q}`) : await fetch(`${API}/${caminho}`, { method: 'POST', body: q });
  const j = await r.json().catch(() => ({}));
  if (!r.ok || j.error) throw new Error(`${caminho}: ${j.error?.message || 'HTTP ' + r.status}`);
  return j;
}
async function quemSou() {
  let motivo;
  try {
    API = API_FB;
    const contas = (await chama('GET', 'me/assigned_instagram_accounts', { fields: 'id' })).data || [];
    const nomes = [];
    for (const c of contas) {
      const { username } = await chama('GET', c.id, { fields: 'username' });
      if (username === CONTA) return { user_id: c.id, username };
      nomes.push('@' + username);
    }
    motivo = nomes.length ? `a chave dá acesso a ${nomes.join(', ')}, e não à @${CONTA}` : 'a chave não tem nenhuma conta do Instagram ligada';
  } catch (e) { motivo = e.message; }
  try {
    API = API_IG;
    const eu = await chama('GET', 'me', { fields: 'user_id,username' });
    if (eu.username === CONTA) return eu;
    motivo = `a chave é da conta @${eu.username}, e não da @${CONTA}`;
  } catch (e) { motivo += ` | ${e.message}`; }
  throw new Error(`não consegui entrar na conta: ${motivo}`);
}
async function preparar(ig, p, legenda, url) {
  const c = await chama('POST', `${ig}/media`, { media_type: 'REELS', video_url: url, caption: legenda, share_to_feed: 'true', thumb_offset: String(p.capa_ms || 0) });
  for (let i = 0; i < 12; i++) {
    await dorme(ESPERA);
    const s = await chama('GET', c.id, { fields: 'status_code,status' });
    if (s.status_code === 'FINISHED') return c.id;
    if (s.status_code === 'ERROR' || s.status_code === 'EXPIRED') throw new Error(`o Instagram recusou o vídeo (${s.status || s.status_code})`);
  }
  throw new Error('o Instagram demorou demais para preparar o vídeo');
}
async function main() {
  const testar = process.argv.includes('--testar');
  if (!TOKEN) throw new Error('falta o segredo IG_TOKEN');
  const eu = await quemSou();
  console.log(`Conectado em @${eu.username}`);
  const agenda = JSON.parse(readFileSync('agenda.json', 'utf8'));
  const fila = agenda.filter((p) => p.aprovado === true && !p.publicado_em);
  if (testar) { console.log('Teste: nada foi publicado.'); for (const p of fila) console.log(`- ${p.video}: ${p.quando}`); return; }
  const vencidos = fila.filter((p) => new Date(p.quando) <= agora).sort((a, b) => new Date(a.quando) - new Date(b.quando));
  const p = vencidos.find((x) => agora - new Date(x.quando) <= ATRASO_MAX);
  const perdidos = vencidos.filter((x) => agora - new Date(x.quando) > ATRASO_MAX);
  if (p) {
    const arq = `videos/${p.video}.mp4`, leg = `videos/${p.video}.txt`;
    if (!existsSync(arq) || !existsSync(leg)) throw new Error(`falta o vídeo ou a legenda de ${p.video}`);
    const legenda = readFileSync(leg, 'utf8').trim();
    // Se já saiu (na mão ou numa execução anterior), só anota. Nunca publica duas vezes.
    const jaTem = (await chama('GET', `${eu.user_id}/media`, { fields: 'id,caption,timestamp', limit: '50' })).data?.find((m) => primeira(m.caption) === primeira(legenda));
    let id = jaTem?.id;
    if (!id) {
      let pronto;
      try { pronto = await preparar(eu.user_id, p, legenda, `https://raw.githubusercontent.com/${REPO}/${SHA}/${arq}`); }
      catch (e) { console.log(limpa(`::warning::Primeiro endereço falhou: ${e.message}. Tentando o segundo.`)); pronto = await preparar(eu.user_id, p, legenda, `https://cdn.jsdelivr.net/gh/${REPO}@${SHA}/${arq}`); }
      id = (await chama('POST', `${eu.user_id}/media_publish`, { creation_id: pronto })).id;
    }
    p.publicado_em = jaTem?.timestamp || agora.toISOString(); p.post_id = id;
    writeFileSync('agenda.json', JSON.stringify(agenda, null, 2) + '\n');
    console.log(`::notice::${jaTem ? 'Já estava publicado' : 'Publicado'}: ${p.video}`);
  } else console.log('Nada para publicar agora.');
  if (perdidos.length) throw new Error(`passou mais de 12 horas da data e não publiquei: ${perdidos.map((x) => x.video).join(', ')}. Mude a data na agenda.`);
}
main().catch((e) => { console.log(limpa('::error::' + e.message)); process.exitCode = 1; });
