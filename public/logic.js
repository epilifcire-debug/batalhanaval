// Regras da Batalha Naval do Riachuelo — usadas pelo servidor (que julga) e pelo navegador (treino e destaques).
export const N = 10;
export const LETRAS = 'ABCDEFGHIJ';
// navios com nomes da esquadra brasileira na Batalha do Riachuelo (1865)
export const FROTA = [
  { id: 'amazonas', nome: 'Amazonas', tam: 5 },
  { id: 'belmonte', nome: 'Belmonte', tam: 4 },
  { id: 'parnaiba', nome: 'Parnaíba', tam: 3 },
  { id: 'jequitinhonha', nome: 'Jequitinhonha', tam: 3 },
  { id: 'mearim', nome: 'Mearim', tam: 2 },
];
export const TOTAL = FROTA.reduce((s, f) => s + f.tam, 0);
// pontos por navio afundado: 90 o maior (5 casas) e vai caindo até 30 o menor (2 casas): 5→90, 4→70, 3→50, 2→30
export const pontosDoNavio = id => { const t = FROTA.find(f => f.id === id)?.tam; return t ? 30 + (t - 2) * 20 : 0; };
export const PONTOS_VITORIA = 150; // bônus por vencer a partida (frota inteira + vitória = 440)
export const pontosDe = ids => ids.reduce((s, id) => s + pontosDoNavio(id), 0);
export const coord = (x, y) => LETRAS[y] + (x + 1);

export function celulas({ id, x, y, horiz }) {
  const tam = FROTA.find(f => f.id === id)?.tam || 0;
  return Array.from({ length: tam }, (_, i) => horiz ? [x + i, y] : [x, y + i]);
}

// frota = [{ id, x, y, horiz }]; devolve null se valer, ou o motivo
export function confereFrota(frota) {
  if (!Array.isArray(frota) || frota.length !== FROTA.length) return 'Posicione os 5 navios';
  const usado = new Set(), ids = new Set();
  for (const n of frota) {
    if (!n || !FROTA.some(f => f.id === n.id) || ids.has(n.id)) return 'Navio inválido';
    if (!Number.isInteger(n.x) || !Number.isInteger(n.y) || typeof n.horiz !== 'boolean') return 'Posição inválida';
    ids.add(n.id);
    for (const [x, y] of celulas(n)) {
      if (x < 0 || y < 0 || x >= N || y >= N) return 'Navio fora do mar';
      if (usado.has(x + y * N)) return 'Navios encavalados';
      usado.add(x + y * N);
    }
  }
  return null;
}

export function frotaAleatoria(rnd = Math.random) {
  for (;;) {
    const frota = [];
    for (const f of FROTA) for (let t = 0; t < 200; t++) {
      const horiz = rnd() < 0.5, n = { id: f.id, horiz, x: Math.floor(rnd() * (horiz ? N - f.tam + 1 : N)), y: Math.floor(rnd() * (horiz ? N : N - f.tam + 1)) };
      if (cabe(frota, n)) { frota.push(n); break; }
    }
    if (frota.length === FROTA.length) return frota;
  }
}
// cabe(frota, navio): o navio fica dentro do mar sem encavalar nos outros (ignora o próprio id, para mover/girar)
const cabe = (frota, n) => { const oc = new Set(frota.filter(o => o.id !== n.id).flatMap(celulas).map(([x, y]) => x + y * N)); return celulas(n).every(([x, y]) => x >= 0 && y >= 0 && x < N && y < N && !oc.has(x + y * N)); };
export const cabeNaFrota = cabe;

// tabuleiro de quem recebe os tiros
export function novoMar(frota) {
  return { frota, tiros: new Array(N * N).fill(0), acertos: {}, afundados: [] }; // tiros: 0 nada, 1 água, 2 acerto
}

// resultado: { r: 'agua'|'acerto'|'afundou', navio?, celulas?, fim } ou null se o tiro não vale
export function atira(mar, x, y) {
  if (!Number.isInteger(x) || !Number.isInteger(y) || x < 0 || y < 0 || x >= N || y >= N || mar.tiros[x + y * N]) return null;
  const n = mar.frota.find(n => celulas(n).some(([a, b]) => a === x && b === y));
  if (!n) { mar.tiros[x + y * N] = 1; return { r: 'agua', fim: false }; }
  mar.tiros[x + y * N] = 2;
  mar.acertos[n.id] = (mar.acertos[n.id] || 0) + 1;
  const tam = FROTA.find(f => f.id === n.id).tam;
  if (mar.acertos[n.id] < tam) return { r: 'acerto', fim: false };
  mar.afundados.push(n.id);
  return { r: 'afundou', navio: n, fim: mar.afundados.length === FROTA.length };
}

// IA do treino: caça aleatória em xadrez; depois de acertar, persegue os vizinhos na linha
export function tiroDoComputador(tiros, afundadasCelulas = new Set()) {
  const livre = (x, y) => x >= 0 && y >= 0 && x < N && y < N && !tiros[x + y * N];
  const abertos = [];
  for (let i = 0; i < N * N; i++) if (tiros[i] === 2 && !afundadasCelulas.has(i)) abertos.push([i % N, Math.floor(i / N)]);
  const alvos = [];
  const aberto = (x, y) => abertos.some(([a, b]) => a === x && b === y);
  for (const [x, y] of abertos) for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1]])
    if (livre(x + dx, y + dy)) alvos.push({ x: x + dx, y: y + dy, p: aberto(x - dx, y - dy) ? 2 : 1 }); // 2 = continua a linha
  if (alvos.length) { const top = Math.max(...alvos.map(a => a.p)); const melhores = alvos.filter(a => a.p === top); const a = melhores[Math.floor(Math.random() * melhores.length)]; return [a.x, a.y]; }
  const caca = [];
  for (let y = 0; y < N; y++) for (let x = 0; x < N; x++) if (livre(x, y) && (x + y) % 2 === 0) caca.push([x, y]);
  const todos = caca.length ? caca : [...Array(N * N).keys()].filter(i => !tiros[i]).map(i => [i % N, Math.floor(i / N)]);
  return todos[Math.floor(Math.random() * todos.length)];
}
