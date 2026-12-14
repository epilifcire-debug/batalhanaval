// Teste das regras (não precisa de banco): node test-logic.mjs
import assert from 'node:assert';
import { FROTA, TOTAL, celulas, confereFrota, frotaAleatoria, novoMar, atira, tiroDoComputador, N, pontosDoNavio, pontosDe } from './public/logic.js';
for (let i = 0; i < 300; i++) assert.equal(confereFrota(frotaAleatoria()), null);
const f = [{ id: 'amazonas', x: 0, y: 0, horiz: true }, { id: 'belmonte', x: 0, y: 1, horiz: true }, { id: 'parnaiba', x: 0, y: 2, horiz: true }, { id: 'jequitinhonha', x: 0, y: 3, horiz: true }, { id: 'mearim', x: 9, y: 8, horiz: false }];
assert.equal(confereFrota(f), null);
assert.ok(confereFrota(f.slice(0, 4)));
assert.ok(confereFrota([...f.slice(0, 4), { id: 'mearim', x: 9, y: 9, horiz: false }]), 'fora do mar');
assert.ok(confereFrota([...f.slice(0, 4), { id: 'mearim', x: 0, y: 0, horiz: false }]), 'encavalado');
assert.ok(confereFrota([...f.slice(0, 4), { id: 'amazonas', x: 0, y: 5, horiz: true }]), 'repetido');
assert.ok(confereFrota([...f.slice(0, 4), { id: 'mearim', x: 1.5, y: 5, horiz: true }]), 'não inteiro');
const m = novoMar(f);
assert.equal(atira(m, 5, 5).r, 'agua');
assert.equal(atira(m, 5, 5), null, 'tiro repetido');
assert.equal(atira(m, 10, 0), null);
assert.equal(atira(m, 9, 8).r, 'acerto');
const s = atira(m, 9, 9); assert.equal(s.r, 'afundou'); assert.equal(s.navio.id, 'mearim'); assert.equal(s.fim, false);
// IA afunda tudo em até 100 tiros, nunca repete
for (let k = 0; k < 50; k++) {
  const mar = novoMar(frotaAleatoria()), afund = new Set(); let r, n = 0;
  do { const [x, y] = tiroDoComputador(mar.tiros, afund); r = atira(mar, x, y); assert.ok(r, 'IA repetiu tiro'); n++;
    if (r.r === 'afundou') celulas(r.navio).forEach(([a, b]) => afund.add(a + b * N)); } while (!r.fim);
  assert.ok(n <= 100 && mar.tiros.filter(t => t === 2).length === TOTAL);
}
assert.equal(pontosDoNavio('mearim'), 30); assert.equal(pontosDoNavio('parnaiba'), 50); assert.equal(pontosDoNavio('belmonte'), 70); assert.equal(pontosDoNavio('amazonas'), 90); assert.ok(pontosDoNavio('amazonas') > pontosDoNavio('belmonte'));
assert.equal(pontosDe(FROTA.map(f => f.id)), 290); assert.equal(pontosDe([]), 0);
console.log('regras ok', FROTA.length, 'navios,', TOTAL, 'casas');
