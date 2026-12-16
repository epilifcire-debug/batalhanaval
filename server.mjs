// Batalha Naval do Riachuelo — servidor: arquivos do app, login, salas e tiros.
// O servidor guarda as frotas escondidas e julga cada tiro: o navegador do adversário nunca recebe onde estão os seus navios.
import http from 'node:http';
import crypto from 'node:crypto';
import { readFile } from 'node:fs/promises';
import { extname, join, normalize } from 'node:path';
import pg from 'pg';
import { WebSocketServer } from 'ws';
import { confereFrota, novoMar, atira, pontosDe, PONTOS_VITORIA } from './public/logic.js';

const { DATABASE_URL, SESSION_SECRET, ADMIN_EMAIL = '', GOOGLE_CLIENT_ID = '', PORT = 80 } = process.env;
const TOKENINFO = process.env.GOOGLE_TOKENINFO_URL || 'https://oauth2.googleapis.com/tokeninfo'; // trocado só no teste
if (!DATABASE_URL || !SESSION_SECRET) { console.error('Faltam DATABASE_URL e/ou SESSION_SECRET'); process.exit(1); }

const db = new pg.Pool({ connectionString: DATABASE_URL, max: 5 });
await db.query(await readFile(new URL('./sql/schema.sql', import.meta.url), 'utf8'));
const PUB = new URL('./public/', import.meta.url).pathname;

// ---------- senha e sessão (só biblioteca padrão) ----------
const hashSenha = s => { const salt = crypto.randomBytes(16); return salt.toString('hex') + ':' + crypto.scryptSync(s, salt, 64).toString('hex'); };
const confere = (s, h) => { if (!h) return false; // conta criada pelo Google não tem senha
  const [salt, hex] = h.split(':'); return crypto.timingSafeEqual(crypto.scryptSync(s, Buffer.from(salt, 'hex'), 64), Buffer.from(hex, 'hex')); };
const b64 = s => Buffer.from(s).toString('base64url');
const assina = s => crypto.createHmac('sha256', SESSION_SECRET).update(s).digest('base64url');
const criaToken = u => { const p = b64(JSON.stringify({ id: u.id, n: u.usuario, a: u.admin, exp: Date.now() + 30 * 864e5 })); return p + '.' + assina(p); };
function lêToken(t = '') {
  try {
    const [p, s] = String(t).split('.');
    if (!p || !s) return null;
    const a = Buffer.from(s), b = Buffer.from(assina(p));
    // tamanhos diferentes derrubavam o servidor (timingSafeEqual exige o mesmo tamanho em bytes)
    if (a.length !== b.length || !crypto.timingSafeEqual(a, b)) return null;
    const u = JSON.parse(Buffer.from(p, 'base64url'));
    return u && u.exp > Date.now() ? u : null;
  } catch { return null; }
}

// limite simples contra chute de senha: 10 tentativas por IP a cada 10 min
const tentativas = new Map();
function bloqueado(ip) {
  const agora = Date.now(), t = (tentativas.get(ip) || []).filter(x => agora - x < 6e5);
  t.push(agora); tentativas.set(ip, t);
  return t.length > 10;
}

// ---------- HTTP ----------
const TIPOS = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript', '.css': 'text/css', '.json': 'application/json', '.webmanifest': 'application/manifest+json', '.png': 'image/png', '.svg': 'image/svg+xml', '.woff2': 'font/woff2', '.webp': 'image/webp' };
const json = (res, code, obj) => { res.writeHead(code, { 'content-type': 'application/json' }); res.end(JSON.stringify(obj)); };
const corpo = req => new Promise((ok, erro) => { let d = ''; req.on('data', c => { d += c; if (d.length > 1e4) req.destroy(); }); req.on('end', () => { try { ok(JSON.parse(d || '{}')); } catch (e) { erro(e); } }); });
const RX_USUARIO = /^[a-zA-Z0-9_.]{3,20}$/, RX_EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

async function api(req, res, rota) {
  const ip = req.headers['x-forwarded-for']?.split(',')[0] || req.socket.remoteAddress;
  if (rota === '/api/cadastro' && req.method === 'POST') {
    const { usuario = '', email = '', senha = '' } = await corpo(req);
    if (!RX_USUARIO.test(usuario)) return json(res, 400, { erro: 'Usuário precisa ter de 3 a 20 letras, números, ponto ou _' });
    if (email && !RX_EMAIL.test(email)) return json(res, 400, { erro: 'E-mail inválido' });
    if (senha.length < 6) return json(res, 400, { erro: 'A senha precisa ter pelo menos 6 caracteres' });
    // e-mail digitado aqui não é confirmado, então o cadastro nunca vira admin (admin só pelo Google com o e-mail confirmado)
    const admin = false;
    try {
      const { rows: [u] } = await db.query('insert into batalhanaval.usuarios (usuario, email, senha, admin) values ($1, nullif($2, \'\'), $3, $4) returning id, usuario, admin', [usuario, email.toLowerCase(), hashSenha(senha), admin]);
      return json(res, 201, { token: criaToken(u), usuario: u.usuario, admin: u.admin });
    } catch (e) {
      if (e.code === '23505') return json(res, 409, { erro: 'Esse usuário ou e-mail já tem cadastro' });
      throw e;
    }
  }
  if (rota === '/api/entrar' && req.method === 'POST') {
    if (bloqueado(ip)) return json(res, 429, { erro: 'Muitas tentativas. Espere alguns minutos.' });
    const { login = '', senha = '' } = await corpo(req);
    const { rows: [u] } = await db.query('select id, usuario, admin, senha from batalhanaval.usuarios where lower(usuario) = lower($1) or email = lower($1)', [login.trim()]);
    if (!u || !confere(senha, u.senha)) return json(res, 401, { erro: 'Usuário/e-mail ou senha incorretos' });
    return json(res, 200, { token: criaToken(u), usuario: u.usuario, admin: u.admin });
  }
  if (rota === '/api/config') return json(res, 200, { googleClientId: GOOGLE_CLIENT_ID });
  if (rota === '/api/google' && req.method === 'POST') {
    if (!GOOGLE_CLIENT_ID) return json(res, 400, { erro: 'Entrar com Google não está ativado' });
    const { credential = '' } = await corpo(req);
    // o Google confere a assinatura do token; aqui conferimos para quem ele foi emitido
    const r = await fetch(TOKENINFO + '?id_token=' + encodeURIComponent(credential));
    const g = r.ok ? await r.json() : {};
    if (g.aud !== GOOGLE_CLIENT_ID || !['accounts.google.com', 'https://accounts.google.com'].includes(g.iss) || g.email_verified !== 'true' || !g.sub)
      return json(res, 401, { erro: 'Não deu para confirmar sua conta Google' });
    const email = g.email.toLowerCase(), admin = email === ADMIN_EMAIL.toLowerCase();
    // e-mail digitado no cadastro não é confirmado: ao ligar pelo e-mail, a senha antiga cai (quem a criou pode não ser o dono do Gmail)
    let { rows: [u] } = await db.query('update batalhanaval.usuarios set senha = case when google_sub is null then null else senha end, google_sub = $1, admin = admin or $3 where id = (select id from batalhanaval.usuarios where google_sub = $1 or email = $2 order by google_sub = $1 desc nulls last limit 1) returning id, usuario, admin', [g.sub, email, admin]);
    if (!u) {
      let base = email.split('@')[0].replace(/[^a-zA-Z0-9_.]/g, '').slice(0, 16);
      if (base.length < 3) base += 'jogador';
      for (let i = 0; !u && i < 20; i++) {
        const nome = i ? base + crypto.randomInt(1000, 9999) : base;
        ({ rows: [u] } = await db.query('insert into batalhanaval.usuarios (usuario, email, google_sub, admin) values ($1, $2, $3, $4) on conflict do nothing returning id, usuario, admin', [nome, email, g.sub, admin]));
      }
      if (!u) return json(res, 409, { erro: 'Não deu para criar a conta, tente de novo' });
    }
    return json(res, 200, { token: criaToken(u), usuario: u.usuario, admin: u.admin });
  }
  const eu = lêToken(req.headers.authorization?.replace('Bearer ', ''));
  if (!eu) return json(res, 401, { erro: 'Entre de novo' });
  if (rota === '/api/eu') {
    const { rows: [r] } = await db.query('select count(*) filter (where vencedor = $1)::int vitorias, count(*) filter (where perdedor = $1)::int derrotas from batalhanaval.partidas where $1 in (vencedor, perdedor)', [eu.id]);
    return json(res, 200, { usuario: eu.n, admin: eu.a, ...r });
  }
  if (rota === '/api/ranking') { // ranking global da semana (zera toda segunda 00:00, horário de Brasília)
    const semana = "date_trunc('week', now() at time zone 'America/Sao_Paulo') at time zone 'America/Sao_Paulo'";
    const { rows } = await db.query(`with p as (
        select vencedor u, pontos_vencedor pts, 1 v from batalhanaval.partidas where terminou_em >= ${semana}
        union all select perdedor, pontos_perdedor, 0 from batalhanaval.partidas where terminou_em >= ${semana})
      select u.id, u.usuario nome, sum(pts)::int pontos, sum(v)::int vitorias, count(*)::int partidas
      from p join batalhanaval.usuarios u on u.id = p.u group by u.id, u.usuario order by pontos desc, vitorias desc, partidas, u.usuario`);
    const { rows: [{ zera }] } = await db.query(`select (${semana} + interval '7 days') zera`);
    const lista = rows.map((r, i) => ({ pos: i + 1, ...r }));
    // shortcut: monta a lista inteira da semana para achar a sua posição; trocar por rank() no SQL se passar de alguns milhares de jogadores
    return json(res, 200, { top: lista.slice(0, 20).map(({ id, ...r }) => ({ ...r, eu: id === eu.id })), eu: lista.find(r => r.id === eu.id) || null, zera });
  }
  if (rota === '/api/admin/resumo') {
    if (!eu.a) return json(res, 403, { erro: 'Só o Administrador Master' });
    const { rows: [r] } = await db.query('select (select count(*) from batalhanaval.usuarios)::int usuarios, (select count(*) from batalhanaval.partidas)::int partidas');
    return json(res, 200, { ...r, salasAbertas: salas.size, jogando: [...salas.values()].filter(s => s.fase === 'batalha').length });
  }
  json(res, 404, { erro: 'Rota não encontrada' });
}

const server = http.createServer(async (req, res) => {
  const rota = new URL(req.url, 'http://x').pathname;
  try {
    if (rota === '/health') return json(res, 200, { ok: true });
    if (rota.startsWith('/api/')) return await api(req, res, rota);
    const arq = rota === '/' ? 'index.html' : normalize(rota).replace(/^(\.\.[/\\])+/, '').slice(1);
    try {
      const dados = await readFile(join(PUB, arq));
      res.writeHead(200, { 'content-type': TIPOS[extname(arq)] || 'application/octet-stream', 'cache-control': arq === 'sw.js' || arq.endsWith('.html') ? 'no-cache' : 'public, max-age=3600' });
      res.end(dados);
    } catch {
      res.writeHead(404, { 'content-type': TIPOS['.html'] }); res.end(await readFile(join(PUB, '404.html')));
    }
  } catch (e) {
    console.error(e); if (!res.headersSent) json(res, 500, { erro: 'Erro no servidor' });
  }
});

// ---------- salas ----------
// shortcut: salas e partidas em andamento ficam na memória; se o servidor reiniciar, elas se perdem. Passar para o banco se isso começar a acontecer.
const salas = new Map();   // código → sala
const ondeEsta = new Map(); // id do usuário → código
const conexoes = new Map(); // id do usuário → ws

const novoCodigo = () => { let c; do c = Array.from({ length: 4 }, () => 'ABCDEFGHJKLMNPQRSTUVWXYZ'[crypto.randomInt(24)]).join(''); while (salas.has(c)); return c; };
const outro = (s, id) => s.jogadores.find(p => p.id !== id)?.id;

// cada jogador recebe só o que pode ver: a própria frota e onde já atirou no mar do outro
function estadoPara(s, id) {
  const op = outro(s, id), meu = s.mares[id], dele = op && s.mares[op];
  return {
    codigo: s.codigo, dono: s.dono, fase: s.fase, vez: s.vez, vencedor: s.vencedor, desistiu: s.desistiu,
    jogadores: s.jogadores.map(p => ({ id: p.id, nome: p.nome, online: conexoes.has(p.id), pronto: !!s.frotas[p.id], revanche: s.revanche.has(p.id) })),
    minhaFrota: s.frotas[id] || null,
    meuMar: meu?.tiros || null,
    marInimigo: dele?.tiros || null,
    afundadosInimigo: dele ? dele.frota.filter(n => dele.afundados.includes(n.id)) : [],
    frotaInimiga: s.fase === 'fim' && dele ? dele.frota : null, // no fim mostra onde estava tudo
    ultima: s.ultima,
  };
}
function avisaSala(s) { for (const p of s.jogadores) conexoes.get(p.id)?.send(JSON.stringify({ t: 'sala', sala: estadoPara(s, p.id) })); }
const manda = (ws, obj) => ws.send(JSON.stringify(obj));

function voltaParaPosicionar(s) {
  s.frotas = {}; s.mares = {}; s.vez = null; s.vencedor = null; s.desistiu = false; s.ultima = null; s.revanche = new Set(); s.tiros = 0;
  s.fase = s.jogadores.length === 2 ? 'posicionando' : 'espera';
}

async function terminaPartida(s, vencedor, desistiu) {
  s.fase = 'fim'; s.vencedor = vencedor; s.desistiu = desistiu; s.vez = null;
  avisaSala(s);
  const perdedor = outro(s, vencedor); // cada um leva os pontos dos navios que afundou, mesmo se perdeu ou o outro desistiu
  await db.query('insert into batalhanaval.partidas (sala, vencedor, perdedor, tiros, desistiu, pontos_vencedor, pontos_perdedor) values ($1, $2, $3, $4, $5, $6, $7)',
    [s.codigo, vencedor, perdedor, s.tiros, desistiu, PONTOS_VITORIA + pontosDe(s.mares[perdedor]?.afundados || []), pontosDe(s.mares[vencedor]?.afundados || [])])
    .catch(e => console.error('Falha ao salvar partida', e));
}

function saiDaSala(id) {
  const s = salas.get(ondeEsta.get(id)); ondeEsta.delete(id);
  if (!s) return;
  if (s.fase === 'batalha') terminaPartida(s, outro(s, id), true); // sair no meio da batalha é desistir
  s.jogadores = s.jogadores.filter(p => p.id !== id);
  if (!s.jogadores.length) return salas.delete(s.codigo);
  if (s.dono === id) s.dono = s.jogadores[0].id;
  if (s.fase !== 'fim') voltaParaPosicionar(s); else s.revanche.delete(id);
  avisaSala(s);
}

async function trata(eu, ws, m) {
  const s = salas.get(ondeEsta.get(eu.id));
  if (m.t === 'criar') {
    if (s) saiDaSala(eu.id);
    const nova = { codigo: novoCodigo(), dono: eu.id, jogadores: [{ id: eu.id, nome: eu.n }], criada: Date.now() };
    voltaParaPosicionar(nova);
    salas.set(nova.codigo, nova); ondeEsta.set(eu.id, nova.codigo); return avisaSala(nova);
  }
  if (m.t === 'entrar') {
    const alvo = salas.get(String(m.codigo || '').toUpperCase());
    if (!alvo) return manda(ws, { t: 'erro', erro: 'Sala não encontrada' });
    if (alvo === s) return avisaSala(alvo);
    if (alvo.jogadores.length >= 2) return manda(ws, { t: 'erro', erro: 'Essa sala já tem 2 almirantes' });
    if (s) saiDaSala(eu.id);
    alvo.jogadores.push({ id: eu.id, nome: eu.n }); ondeEsta.set(eu.id, alvo.codigo);
    voltaParaPosicionar(alvo); return avisaSala(alvo);
  }
  if (!s) return manda(ws, { t: 'erro', erro: 'Você não está numa sala' });
  if (m.t === 'sair') { saiDaSala(eu.id); return manda(ws, { t: 'sala', sala: null }); }
  if (m.t === 'posicionar') {
    if (s.fase !== 'posicionando') return manda(ws, { t: 'erro', erro: 'Agora não dá para mexer na frota' });
    const frota = Array.isArray(m.frota) ? m.frota.map(n => ({ id: n?.id, x: n?.x, y: n?.y, horiz: n?.horiz })) : null;
    const erro = confereFrota(frota);
    if (erro) return manda(ws, { t: 'erro', erro });
    s.frotas[eu.id] = frota;
    if (s.jogadores.every(p => s.frotas[p.id])) {
      for (const p of s.jogadores) s.mares[p.id] = novoMar(s.frotas[p.id]);
      s.fase = 'batalha'; s.vez = s.jogadores[crypto.randomInt(2)].id; // sorteia quem começa
    }
    return avisaSala(s);
  }
  if (m.t === 'desfazer') { // tirar o "pronto" antes de o outro terminar
    if (s.fase === 'posicionando') { delete s.frotas[eu.id]; avisaSala(s); }
    return;
  }
  if (m.t === 'atirar') {
    if (s.fase !== 'batalha') return;
    if (s.vez !== eu.id) return manda(ws, { t: 'erro', erro: 'Não é a sua vez' });
    const op = outro(s, eu.id), r = atira(s.mares[op], m.x, m.y);
    if (!r) return manda(ws, { t: 'erro', erro: 'Tiro inválido' });
    s.tiros++;
    s.ultima = { por: eu.id, x: m.x, y: m.y, r: r.r, navio: r.navio?.id || null, n: s.tiros };
    if (r.fim) return terminaPartida(s, eu.id, false);
    if (r.r === 'agua') s.vez = op; // acertou, atira de novo
    return avisaSala(s);
  }
  if (m.t === 'desistir') { if (s.fase === 'batalha') await terminaPartida(s, outro(s, eu.id), true); return; }
  if (m.t === 'revanche') {
    if (s.fase !== 'fim' || s.jogadores.length < 2) return;
    s.revanche.add(eu.id);
    if (s.revanche.size === 2) voltaParaPosicionar(s);
    return avisaSala(s);
  }
}

const ESPERA_VOLTA = Number(process.env.ESPERA_VOLTA_MS) || 12e4; // trocado só no teste
const foraDoAr = new Map(); // id do usuário → timer
const wss = new WebSocketServer({ server, path: '/ws', maxPayload: 4096 });
wss.on('connection', (ws, req) => {
  const eu = lêToken(new URL(req.url, 'http://x').searchParams.get('token'));
  if (!eu) return ws.close(4001, 'login');
  conexoes.get(eu.id)?.close(4002, 'outra aba');
  conexoes.set(eu.id, ws);
  clearTimeout(foraDoAr.get(eu.id)); foraDoAr.delete(eu.id);
  const s = salas.get(ondeEsta.get(eu.id));
  if (s) avisaSala(s); else manda(ws, { t: 'sala', sala: null });
  ws.on('message', d => { let m; try { m = JSON.parse(d); } catch { return; } trata(eu, ws, m).catch(e => { console.error(e); manda(ws, { t: 'erro', erro: 'Erro no servidor' }); }); });
  ws.on('close', () => {
    if (conexoes.get(eu.id) !== ws) return;
    conexoes.delete(eu.id);
    const s = salas.get(ondeEsta.get(eu.id)); if (!s) return;
    avisaSala(s);
    // no meio da batalha, quem não volta em 2 min perde por desistência (o outro não fica preso esperando)
    if (s.fase === 'batalha') foraDoAr.set(eu.id, setTimeout(() => {
      foraDoAr.delete(eu.id);
      if (!conexoes.has(eu.id) && s.fase === 'batalha' && salas.get(ondeEsta.get(eu.id)) === s) terminaPartida(s, outro(s, eu.id), true);
    }, ESPERA_VOLTA).unref());
  });
});

// salas esquecidas (ninguém online há 30 min) são apagadas; tentativas velhas de login também
setInterval(() => {
  const agora = Date.now();
  for (const s of salas.values()) {
    if (s.jogadores.some(p => conexoes.has(p.id))) s.vista = agora;
    else if (agora - (s.vista || s.criada) > 18e5) { s.jogadores.forEach(p => { if (ondeEsta.get(p.id) === s.codigo) ondeEsta.delete(p.id); }); salas.delete(s.codigo); }
  }
  for (const [ip, t] of tentativas) if (!t.some(x => agora - x < 6e5)) tentativas.delete(ip);
}, 6e4).unref();

server.listen(PORT, () => console.log('Batalha Naval no ar na porta', PORT));
