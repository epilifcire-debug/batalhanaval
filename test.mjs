// Teste de ponta a ponta: sobe o servidor, testa login (senha e Google) e joga uma partida inteira pelo WebSocket.
// Uso: DATABASE_URL=... node test.mjs   (precisa de um Postgres de teste)
import assert from 'node:assert';
import { spawn } from 'node:child_process';
import WebSocket from 'ws';
import http from 'node:http';
import { frotaAleatoria, celulas, N } from './public/logic.js';

const PORT = 3999, URL0 = `http://localhost:${PORT}`;
// Google de mentira: o token é o JSON que o tokeninfo devolveria
const fakeG = http.createServer((q, r) => { const tok = new URL(q.url, 'http://x').searchParams.get('id_token'); r.writeHead(tok === 'ruim' ? 400 : 200); r.end(tok === 'ruim' ? '{}' : tok); }).listen(4011);
const srv = spawn('node', ['server.mjs'], { env: { ...process.env, PORT, ESPERA_VOLTA_MS: '400', SESSION_SECRET: 'teste', ADMIN_EMAIL: 'admin@teste.com', GOOGLE_CLIENT_ID: 'cid', GOOGLE_TOKENINFO_URL: 'http://localhost:4011/' }, stdio: ['ignore', 'pipe', 'inherit'] });
await new Promise(ok => srv.stdout.on('data', d => String(d).includes('no ar') && ok()));
const post = async (r, b, t) => { const x = await fetch(URL0 + r, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(b) }); return [x.status, await x.json()]; };
const sufixo = Date.now() % 1e6;
try {
  assert.equal((await fetch(URL0 + '/health')).status, 200);
  assert.equal((await fetch(URL0 + '/nao-existe')).status, 404);
  assert.equal((await fetch(URL0 + '/../server.mjs')).status, 404);
  // token forjado (assinatura com outro tamanho em bytes) não pode derrubar o servidor
  await new Promise(ok => { const w = new WebSocket(`ws://localhost:${PORT}/ws?token=eyJpZCI6MX0.${'é'.repeat(43)}`); w.on('close', ok); w.on('error', ok); });
  await new Promise(ok => { const w = new WebSocket(`ws://localhost:${PORT}/ws?token=%%%.x`); w.on('close', ok); w.on('error', ok); });
  assert.equal((await fetch(URL0 + '/api/eu', { headers: { authorization: 'Bearer abc.' + 'é'.repeat(43) } })).status, 401);
  assert.equal((await fetch(URL0 + '/health')).status, 200);
  // cadastro: com e-mail do admin, sem e-mail, inválidos
  const [c1, a] = await post('/api/cadastro', { usuario: 'eric' + sufixo, email: 'admin@teste.com'.replace('@', sufixo + '@'), senha: '123456' });
  assert.equal(c1, 201);
  const [c2, adm] = await post('/api/cadastro', { usuario: 'adm' + sufixo, email: 'admin@teste.com', senha: '123456' });
  if (c2 === 201) assert.equal(adm.admin, false); // e-mail digitado não é confirmado: cadastro nunca vira admin
  assert.equal((await post('/api/cadastro', { usuario: 'x', senha: '123456' }))[0], 400);
  assert.equal((await post('/api/cadastro', { usuario: 'eric' + sufixo, senha: '123456' }))[0], 409);
  // login por usuário e por e-mail
  assert.equal((await post('/api/entrar', { login: 'ERIC' + sufixo, senha: '123456' }))[0], 200);
  assert.equal((await post('/api/entrar', { login: 'admin' + sufixo + '@teste.com', senha: '123456' }))[0], 200);
  assert.equal((await post('/api/entrar', { login: 'eric' + sufixo, senha: 'errada' }))[0], 401);
  const r = await fetch(URL0 + '/api/admin/resumo', { headers: { authorization: 'Bearer ' + a.token } });
  assert.equal(r.status, 403);

  // Google: conta nova, mesma conta de novo, ligação por e-mail (senha antiga cai), token de outro app recusado
  const gtok = (sub, email, aud = 'cid') => JSON.stringify({ aud, iss: 'https://accounts.google.com', email_verified: 'true', sub, email });
  const [g1, gu] = await post('/api/google', { credential: gtok('s1' + sufixo, 'novo' + sufixo + '@gmail.com') });
  assert.equal(g1, 200); assert.equal(gu.usuario, 'novo' + sufixo);
  assert.equal((await post('/api/google', { credential: gtok('s1' + sufixo, 'novo' + sufixo + '@gmail.com') }))[1].usuario, gu.usuario);
  const [, ligada] = await post('/api/google', { credential: gtok('s2' + sufixo, 'admin' + sufixo + '@teste.com') });
  assert.equal(ligada.usuario, 'eric' + sufixo);
  assert.equal((await post('/api/entrar', { login: 'eric' + sufixo, senha: '123456' }))[0], 401);
  assert.equal((await post('/api/google', { credential: gtok('s3', 'x@gmail.com', 'outro') }))[0], 401);
  assert.equal((await post('/api/google', { credential: 'ruim' }))[0], 401);
  assert.equal((await post('/api/google', { credential: gtok('s4' + sufixo, 'ab@gmail.com') }))[1].usuario.startsWith('abjogador'), true);
  const [, b2] = await post('/api/cadastro', { usuario: 'b' + sufixo, senha: '123456' });
  const tokens = [a.token, b2.token];
  const cli = await Promise.all(tokens.map(t => new Promise(ok => {
    const w = new WebSocket(`ws://localhost:${PORT}/ws?token=${t}`); w.ult = null;
    w.on('message', d => { const m = JSON.parse(d); if (m.t === 'sala') w.ult = m.sala; if (m.t === 'erro') w.erro = m.erro; });
    w.on('open', () => ok(w));
  })));
  const espera = (ms = 120) => new Promise(ok => setTimeout(ok, ms));
  const m = (w, o) => w.send(JSON.stringify(o));
  m(cli[0], { t: 'criar' }); await espera();
  const cod = cli[0].ult.codigo; assert.match(cod, /^[A-Z]{4}$/); assert.equal(cli[0].ult.fase, 'espera');
  m(cli[1], { t: 'entrar', codigo: cod.toLowerCase() }); await espera();
  assert.equal(cli[0].ult.fase, 'posicionando');
  // frota inválida recusada; válida aceita
  m(cli[0], { t: 'posicionar', frota: [{ id: 'mearim', x: 0, y: 0, horiz: true }] }); await espera(); assert.match(cli[0].erro, /5 navios/);
  const frotas = [frotaAleatoria(), frotaAleatoria()];
  m(cli[0], { t: 'atirar', x: 0, y: 0 }); await espera();
  m(cli[0], { t: 'posicionar', frota: frotas[0] }); await espera();
  assert.equal(cli[1].ult.jogadores[0].pronto, true);
  assert.equal(cli[1].ult.minhaFrota, null, 'o outro não vê minha frota');
  m(cli[1], { t: 'posicionar', frota: frotas[1] }); await espera();
  assert.equal(cli[0].ult.fase, 'batalha');
  // ninguém recebe a frota do adversário durante a batalha
  assert.equal(JSON.stringify(cli[0].ult).includes(JSON.stringify(frotas[1][0])), false);
  // fora da vez é recusado
  const vez = cli[0].ult.vez, iv = cli[0].ult.jogadores.findIndex(p => p.id === vez), fora = cli[1 - iv];
  m(fora, { t: 'atirar', x: 0, y: 0 }); await espera(); assert.match(fora.erro, /vez/);
  // o jogador da vez varre o mar todo (acertando, atira de novo; errando, o outro dá um tiro na água... o outro também varre)
  const proximos = [0, 1].map(() => [...Array(N * N).keys()]);
  let n = 0;
  while (cli[0].ult.fase === 'batalha' && n++ < 400) {
    const i = cli[0].ult.jogadores.findIndex(p => p.id === cli[0].ult.vez), k = proximos[i].shift();
    m(cli[i], { t: 'atirar', x: k % N, y: Math.floor(k / N) }); await espera(25);
  }
  await espera(200);
  const fim = cli[0].ult; assert.equal(fim.fase, 'fim'); assert.ok(fim.vencedor); assert.ok(fim.frotaInimiga, 'no fim revela a frota');
  m(cli[0], { t: 'atirar', x: 9, y: 9 }); await espera();
  // revanche dos dois volta a posicionar
  m(cli[0], { t: 'revanche' }); m(cli[1], { t: 'revanche' }); await espera();
  assert.equal(cli[1].ult.fase, 'posicionando'); assert.equal(cli[1].ult.minhaFrota, null);
  // desistir no meio
  m(cli[0], { t: 'posicionar', frota: frotas[0] }); m(cli[1], { t: 'posicionar', frota: frotas[1] }); await espera();
  m(cli[1], { t: 'desistir' }); await espera();
  assert.equal(cli[0].ult.fase, 'fim'); assert.equal(cli[0].ult.desistiu, true);
  assert.equal(cli[0].ult.vencedor, cli[0].ult.jogadores[0].id);
  const eu = await (await fetch(URL0 + '/api/eu', { headers: { authorization: 'Bearer ' + a.token } })).json();
  assert.ok(eu.vitorias + eu.derrotas >= 2, 'placar salvo no banco');
  console.log('partida ok', eu);
  const rk = await (await fetch(URL0 + '/api/ranking', { headers: { authorization: 'Bearer ' + a.token } })).json();
  assert.ok(rk.top.length >= 2 && rk.top[0].pontos >= 440, 'frota inteira (290) + vitória (150) = 440');
  assert.ok(rk.eu && rk.eu.partidas >= 2 && rk.top.some(l => l.eu), 'minha posição no ranking');
  assert.ok(new Date(rk.zera) > new Date() && new Date(rk.zera).getUTCDay() === 1, 'zera na segunda');
  assert.equal(rk.top[0].id, undefined, 'não expõe id');
  console.log('ranking ok', rk.top.slice(0, 2), rk.zera);
  // quem cai no meio da batalha e não volta a tempo perde; o outro não fica preso
  m(cli[0], { t: 'revanche' }); m(cli[1], { t: 'revanche' }); await espera();
  m(cli[0], { t: 'posicionar', frota: frotas[0] }); m(cli[1], { t: 'posicionar', frota: frotas[1] }); await espera();
  assert.equal(cli[0].ult.fase, 'batalha');
  cli[1].close(); await espera(800);
  assert.equal(cli[0].ult.fase, 'fim'); assert.equal(cli[0].ult.desistiu, true); assert.equal(cli[0].ult.vencedor, cli[0].ult.jogadores[0].id);
  console.log('queda ok');
  cli.forEach(w => w.close());
  console.log('TUDO OK');
} finally { srv.kill(); fakeG.close(); }
