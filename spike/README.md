# Minerador de dores: teste do formato

Script descartável. Coleta discussões Ask HN, comentários do HN, páginas da web (Firecrawl) e reviews da App Store e Google Play por nicho, filtra o lixo, extrai cada dor em `reclamacoes.csv` e agrupa as dores em temas pontuados em `temas.csv`.

Fluxo:
1. **Coleta** em `data/raw/<fonte>.json`. Se o arquivo existe, reusa. Apague o arquivo de uma fonte pra coletar de novo.
2. **Pré-filtro sem LLM:** tira textos curtos e duplicados. Nas reviews, só passa o tom de "sinto falta disso" (pedidos e ausências, não bugs).
3. **Triagem com LLM:** recebe só um trecho de cada texto e devolve só os índices que são dor de verdade. Opinião sobre produto ou modelo de IA fica de fora.
4. **Extração completa** só do que passou na triagem, com um trecho literal como evidência.
5. **Temas:** o LLM só agrupa as dores; a pontuação é contada no código (pessoas diferentes, fontes diferentes, gambiarras e preços citados).

6. **Rendimento das fontes** em `fontes.csv`: pra cada busca e app, quantos textos trouxe, quantos viraram dor e quantos caíram num tema repetido. O que fica em zero rodada após rodada sai da lista.

No fim, o script mostra quantos tokens e créditos da Firecrawl gastou.

A pergunta que ele responde: o formato (quem, dor, gambiarra atual, quanto paga, intensidade, categoria) captura algo útil? Depois de rodar, abra o CSV e veja se dá pra comparar dores entre si.

## Rodar

```bash
npm install
cp ../.env.example ../.env   # o .env fica na raiz do repo
npm start
```

Requer Node 20 ou mais novo. Não precisa de trigger.dev. Sem `FIRECRAWL_API_KEY`, a busca na web roda no limite grátis e a Google Play é pulada.

## Ajustes

- Buscas e apps no topo do `spike.ts`. Em `APP_NICHES`, cada app tem `id` (App Store, o número em `apps.apple.com/.../idNNNN`) e `play` (Google Play, o `id=` da URL `play.google.com/store/apps/details?id=...`). Deixe de fora o que não quiser coletar.
- Google Play: 5 créditos por nota por app (`PLAY_SCORES`, padrão notas 2 e 3, até 40 reviews cada). Três apps custam 30 créditos por coleta nova.
- Provedor e modelo vêm do `.env`: `LLM_PROVIDER` (`anthropic` ou `gemini`), `LLM_MODEL` e `LLM_API_KEY`. São cerca de 14 chamadas por rodada.
- `LLM_DELAY_MS` pausa entre lotes, pra não estourar o limite por minuto do plano grátis do Gemini.
- Lotes recusados ou que não validam são pulados com um aviso.

## Código compartilhado e experimentos

- `lib/`: `env` (carrega o `.env` e a pasta de dados), `data` (tipos e leitura do que o spike salva), `llm` (chamada estruturada com reserva e cache), `embed` (embeddings: Ollama local ou Gemini) e `db` (Postgres com pgvector).
- `SPIKE_DATA_DIR` no `.env` define a pasta de dados. Com caminho absoluto, várias worktrees usam a mesma coleta.
- `experiments/`: um experimento por pasta (LEV-27 a LEV-31). Cada experimento é uma tarefa no Linear; o contexto comum fica num documento do Linear ligado à LEV-2.
