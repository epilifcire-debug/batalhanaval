# Batalha Naval do Riachuelo

Batalha naval 3D online para 2 jogadores (cada um no seu aparelho), com oceano realista, tiros, explosões e navios afundando. Os navios levam nomes da esquadra brasileira na Batalha do Riachuelo (1865). PWA instalável. Tem também treino contra o computador (roda no aparelho, funciona sem internet).

- `server.mjs`: arquivos do app, login (Google ou usuário/e-mail + senha), salas por código e WebSocket. O servidor guarda as frotas escondidas e julga cada tiro com `public/logic.js` — o navegador do adversário nunca recebe onde estão os seus navios.
- `public/index.html`: o jogo (Three.js, oceano `Water` + céu `Sky`, navios feitos em código).
- Banco: Postgres "efcsys" da Shard Cloud, schema `batalhanaval` (criado sozinho ao subir: `sql/schema.sql`). Guarda contas e o resultado de cada batalha (vitórias/derrotas).
- Pontos: navio afundado vale 90 (Amazonas, 5 casas), 70 (Belmonte), 50 (Parnaíba e Jequitinhonha) e 30 (Mearim, 2 casas); vencer a partida vale +150 (máximo 440 por partida). O ranking global semanal (`/api/ranking`) soma os pontos das partidas online e zera toda segunda às 00:00 (Brasília); o treino não conta.
- Regras: 5 navios (Amazonas 5, Belmonte 4, Parnaíba 3, Jequitinhonha 3, Mearim 2), grade 10×10, quem acerta atira de novo. Sair no meio da batalha conta como desistência.
- Administrador Master: a conta com o e-mail de `ADMIN_EMAIL` já nasce admin (vê o resumo no lobby); para uma conta antiga, rode `sql/admin-master.sql`.

## Variáveis (painel da Shard Cloud)
- `DATABASE_URL`: conexão do Postgres
- `SESSION_SECRET`: segredo que assina o login (texto aleatório longo)
- `ADMIN_EMAIL`: e-mail do Administrador Master
- `GOOGLE_CLIENT_ID`: ID do cliente OAuth do Google (botão "Continuar com o Google"); o endereço do jogo precisa estar em "Origens JavaScript autorizadas" no Google Cloud
- `PORT`: porta (80)

## Rodar e testar
`npm install && npm start` · `npm test` (regras + partida inteira pelo WebSocket; precisa de `DATABASE_URL` de um Postgres de teste)

## Ao publicar versão nova
Troque a versão em `package.json`, `public/index.html` (VERSAO e o `?v=` do import do `logic.js`), `public/sw.js` (VERSAO e o `?v=` do `logic.js`), `public/version.json`, `public/404.html`, `public/offline.html` e `public/privacidade.html`, para o celular mostrar o aviso de atualização e nunca misturar a página nova com o `logic.js` velho.
