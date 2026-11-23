# Sarāb (WebXR, three.js r187)

Viagem VR sentada de ~8 min 40 s (520 s) por um deserto noturno até à revelação do túnel tecnológico, atualizada a par da versão nativa (`sarab-native`), para o browser do Quest 3 e desktop. A câmara avança sozinha sobre uma nuvem aos pés; cada fase muda em tempos fixos lidos de `public/data/timeline.json`; a música toca em camadas sincronizadas (`musica`, `batida`, `tubo`) acompanhadas por fontes espaciais HRTF e reverberação por fase; as mãos em WebXR (ou comandos) interagem com o som e tocam notas depois do portal.

### Novidades sincronizadas com `sarab-native`

- **Final — Revelação do túnel (`src/scenes/tunnel.js`, 06:52–08:40)**: o deserto revela ser uma simulação que congela, perde cor, desafina no som e falha em dupla exposição / negativo até restar o túnel tecnológico gigante (raio 900 m, 6,4 km, blocos 3D com pistões lentos, costelas, condutas, convés de chapas e grelhas sobre fosso iluminado).
- **Mãos e gestos (`src/hands.js`, `src/hand-music.js`, `public/data/gestos.json`)**: mãos anatómicas translúcidas (`public/models/hand/{left,right}.glb`) com estrelas em paralaxe e nebulosas tingidas pela fase (simples antes do portal e no fim do túnel), partículas dos dedos, pontos das fontes de som à volta do peito (`proximidade` e `pinca-arrastar` com ducking) e música das mãos (apontar toca marimba/sino na grelha de semicolcheias filtrada por acordes; estalar os dedos dá um sopro grave). Em desktop, `?maos` liga mãos sintéticas de ensaio.
- **Som em camadas + som espacial (`src/audio.js`, `src/ambient.worklet.js`, `src/synth.worklet.js`)**: camadas sincronizadas (`sarab-resto.ogg`, `sarab-batida.ogg`, `sarab-tubo.ogg`), fontes procedurais (`wind`, `drone`, `shimmer`, `rumble`) e eventos com HRTF, atenuação e absorção de agudos com a distância, reverberação Householder por fase (`phases[].reverb`) e desafinação sincronizada na falha da simulação.
- **Nuvem aos pés (`src/footcloud.js`)** com 4 camadas turbulentas em rotação oposta (`footCloud` no `timeline.json`).
- **Tons por fase (`grade`)**: preto e branco de alto contraste durante a malha de luz (04:00–04:58) e tons vermelhos durante a levitação (05:12–06:42).
- **Portal de obsidiana (`src/scenes/portal.js`)**: muralha contínua de ±540 m assente nas dunas, fotografia de rocha triplanar, sulcos talhados com paralaxe e abertura fechada por membrana líquida ondulante; poeira e centelhas aspiradas para o portal no início (`suction`).
- **Terreno, rochas e atmosfera**: 4 níveis de detalhe com encaixe suave sem fendas (`terrain.js`), pedras gastas pelo vento com sombras de contacto AO, rochas digitalizadas com pré-passagem de profundidade, base sempre opaca fundida na cor do chão, levitação escalonada que parte do chão ao aproximar e flutuação sem gravidade (`drift`), bruma apenas nas zonas baixas e astros pequenos sem cintilar.

## Como abrir

- `Iniciar.cmd`: instala as dependências na primeira vez (precisa do Node.js) e abre `http://localhost:5190`.
- `Iniciar-VR.cmd`: gera a versão estática e serve-a em HTTPS na rede local (porta 5443). No Quest, abrir o endereço `Network` que aparece (ex.: `https://192.168.1.20:5443`), aceitar o certificado local («Avançadas» → continuar) e carregar em **Entrar em VR**. A pessoa fica colocada à altura dos olhos e virada para o caminho, esteja onde estiver; ao recentrar o óculos, volta a ser colocada.
- `Publicar.cmd`: gera `dist\` e pré-visualiza em `http://localhost:5191`.
- Sem build (Live Server): abrir `index.html`; o three vem do jsdelivr pelo importmap e os dados de `public/`.

No desktop: o rato olha à volta (clicar prende o rato), `WASD`/`QE` deslocam a pessoa dentro do dolly (com `Shift` mais depressa), `L` descarrega o registo da sessão, `T` liga/desliga o contador de tempo (mm:ss e fase). No Quest, o contador liga e desliga com qualquer botão do comando e aparece num painel pequeno em baixo; `?relogio` abre já com ele ligado. Andar no tempo: no PC `←`/`→` ±10 s, `PgUp`/`PgDn` fase anterior/seguinte e `Espaço` pausa; no Quest, o manípulo do comando para a esquerda/direita ±10 s e para baixo/cima fase anterior/seguinte. Depois de cada salto o contador aparece 3 s.

### Opções de URL

| Opção | O que faz |
| --- | --- |
| `?debug` | HUD (tempo, fase, fps, desenhos, triângulos, graves, olhar, registo; em VR num painel em baixo), cubos de teste da F1, e as teclas `G` liga/desliga a resposta ao olhar, `M` as notas |
| `?t=105` | começa aos 105 s |
| `?greybox` | só os cubos de teste (um pisca em cada ataque, o outro responde ao olhar) |
| `?nogaze`, `?nonotes`, `?nolog` | desligam a resposta visual ao olhar, as notas do olhar, o registo |
| `?vrscale=0.6` | resolução em VR (0,4 a 1; por omissão 0,65) |
| `?scale=1` | resolução no desktop |
| `?iwer` | emulador de Quest 3 (IWER) para testar o modo VR sem óculos |

## Aspeto: areia, pedra e luz

Nada é liso nem espelhado. A areia tem ondulações que se interrompem e mudam de direção, torrões, manchas de cascalho, grão miúdo e muito poucos brilhos de quartzo. A pedra (muralha, pedras do chão, greybox da F4) é basalto gasto: estratos, manchas de óxido, poros, fissuras, lascas nas arestas e pó de areia nas faces viradas para cima e junto ao chão. O relevo fino é feito no shader (normais a partir das derivadas de ecrã) e esbate-se com a distância para não cintilar no Quest. O portal já não tem aro de néon: a luz sai da própria pedra, rasa o relevo à volta da abertura, o bordo é lascado e a auréola é partida por pó em suspensão.

**Texturas CC0 (opcional).** No PC, `node tools/fetch-textures.mjs` descarrega uma textura de areia do Poly Haven (CC0) para `public/textures/sand/` (`albedo.jpg`, `normal.jpg`, `FONTE.txt`); também se pode escolher: `node tools/fetch-textures.mjs coast_sand_01 2k`. Se existirem, misturam-se por cima da areia procedimental, em duas escalas e tingidas pela cor de cada fase; se não, fica tudo procedimental.

## Pilares e cristais

De 1:45 ao fim há poucas formações de pedra gigantes (35 a 150 m: cogumelos e árvores de pedra com estratos, arcos, dorsos de arenito em ondas, montes de basalto negro), sempre a mais de 38 m do caminho, para se ler a forma contra o céu e não a textura. Quatro são monumentais (lista MONUMENTS em scenes/monolitos.js). Com rochas digitalizadas do Poly Haven (CC0), descarregadas por `Descarregar-Rochas.cmd` (ou `node tools/fetch-rocks.mjs [nomes] --tris=9000`), estas formas são substituídas por essas rochas nos mesmos sítios (scenes/rocks.js); sem elas, ficam as geradas pelo código. A travessia do portal é um véu de névoa quente que se dissipa em 12 s, e os astros das fases noturnas aparecem velados (`veil` no astro). No chão não há vegetação nem objetos de perto: só areia, seixos pequenos, centelhas e nevoeiro.

## Centelhas e astros

Nas fases escuras, brasas minúsculas sobem do chão e são levadas pelo vento, tremeluzem e apagam-se; reacendem um pouco com os graves. A quantidade e a cor são `sparks` (0 a 1) e `sparkColor` em cada fase do `timeline.json`.

Os astros nunca deslizam nem mudam de tamanho numa transição: se a fase seguinte tem outro astro (ou o mesmo noutro sítio), o antigo apaga-se devagar e o novo acende-se já no seu lugar. A lua do Limiar continua no portal.

## Cronologia (`public/data/timeline.json`)

Muda-se sem recompilar: basta recarregar. Cada fase tem início/fim, transição (`blend` com segundos, ou `portal`, que muda de uma vez na travessia), céu (gradiente, brilho no horizonte, estrelas), astro (lua, planeta ou sol, com direção e tamanho; `second` para a segunda lua dos arcos), luz, ambiente, nevoeiro de altura, cor da areia, bruma, poeira e exposição. A câmara tem `eyeHeight` e `speedKeys` (3 m/s, abranda no amanhecer). O portal tem `igniteStart`, `igniteEnd` e `crossing`: a muralha é colocada exatamente onde o dolly está no tempo da travessia.

| Tempo | Fase | Estado |
| --- | --- | --- |
| 0:00–1:00 | Limiar | aspeto final (F2) |
| 1:00–1:45 | Portal de obsidiana | aspeto final (F3), travessia aos 1:45 |
| 1:45–2:50 | Campo de monólitos | crepúsculo de poeira, sem planeta, campo de pilares cheio (`scenes/monolitos.js`) |
| 2:50–3:40 | Ondas de pedra | noite, arcos em greybox (F4), pilares ralos |
| 3:40–4:20 | Quebra | idem |
| 4:20–5:00 | Portal de fogo | escuro, pilares e centelhas (o anel foi retirado) |
| 5:00–6:30 | Arcos vermelhos | lua grande, corredor de pilares (os pórticos foram retirados) |
| 6:30–7:00 | Amanhecer | antes do sol nascer, escuro, com fade final |

## Música e graves

A batida da faixa provisória é grave e esbatida (seno de 92 para 36 Hz, ataque de 18 ms, cauda de 0,6 s filtrada a 150 Hz, com um pouco de reverberação). A faixa é procurada por esta ordem: `public/audio/sarab.wav` (a final, nome em `timeline.json` → `audio.track`), `public/audio/sarab-provisoria.ogg` (já incluída), e só se nenhuma existir é gerada no browser. Para regenerar a provisória: `npm run dev` e `node tools/render-provisional.mjs` (precisa do Playwright e do ffmpeg). Com `?debug`, o ecrã final tem um botão para a descarregar em WAV.

Ao arrancar, a faixa passa por um passa-banda 35–120 Hz (OfflineAudioContext); a energia em janelas de 10 ms dá o nível dos graves e os ataques, afastados pelo menos 0,28 s. Na faixa provisória deteta 639 ataques para 640 kicks. Os clarões visuais ficam limitados a menos de 3 Hz (um ataque a cada 0,34 s no máximo); o registo guarda todos.

As notas do olhar (port do `point_music` do prysmatic-journey) tocam na grelha de semicolcheias a 136 BPM, em lá frígio dominante filtrado pelos acordes (`public/data/chords.json`, se existir; com a faixa provisória usam-se os acordes dela). Olhar à esquerda toca uma corda dedilhada Karplus-Strong com duas cordas desafinadas, como o santur; à direita o Mallet do vr-synth em timbre de vidro. A altura segue a elevação do olhar e o som vem de 3 m na direção do olhar (HRTF).

## O olhar

`src/gaze.js` é o do prysmatic-journey com as famílias da Sarāb: monólitos, muralha e portal, areia do chão, bruma e poeira, ondas de pedra, brasas, portões e astros. Mantém o cone de ~10°, a memória de 1,5 s, os episódios por 30° e o degrau subtil 0,45. Em VR o olhar é a direção da cabeça e fica ativo por velocidade angular: acima de 8°/s começa a mexer; abaixo de 3°/s durante 0,5 s conta como parado; depois de parar fica ativo mais 1,5 s.

O que já responde: os veios dourados da muralha acendem onde se olha, a auréola do portal alarga (widen) e o aro estica (stretch); a areia brilha mais e abre sulcos (part); levantam-se rajadas de areia no ponto do chão para onde se olha (levitate); a bruma abre-se e acende; a lua e o planeta ganham halo. Cada reação mostrada (atenção acima de 0,5 num objeto) fica no registo.

## Diagnóstico em VR

Em VR, de 2 em 2 s, o registo guarda um `xr_diag` com a pose crua da cabeça, a altura dos olhos no mundo, a posição do dolly, quantas vezes a pessoa foi colocada e o estado do som. Com `?debug`, o painel no óculos mostra o mesmo numa linha «VR: …». Se o relógio do som parar (contexto suspenso), a obra continua num relógio de reserva (`audio_stall` no registo) e tenta retomar o som; se a cabeça ficar mais de 0,6 m fora da altura dos olhos durante 1 s, volta a ser colocada (`xr_recalibrate`).

## Registo de sessão

Uma linha JSON por frame (tempo da faixa, tempo do frame XR, posição e quaternião da cabeça, olhar ativo) e por acontecimento (`phase`, `beat`, `gaze_episode`, `gaze_active`, `gaze_idle`, `gaze_reaction`, `xr_enter`, `xr_exit`, `xr_recenter`, `seek`, `pause`, `end`). Com `npm run dev` ou `Iniciar-VR.cmd`, é enviado de 5 em 5 s para o PC e fica em `sessions\`; sem servidor fica em memória e descarrega-se com `L` ou no ecrã final.

## Orçamento

Medido em `tests/play.mjs`, por vista: 14 a 35 desenhos e ~135 a 162 mil triângulos (o terreno são três desenhos instanciados com ~120 mil; o cascalho miúdo junta ~20 mil perto da câmara). Os shaders da areia e da pedra ficaram mais pesados: se o Quest não aguentar 72 fps, baixar `?vrscale=0.5`. Nada de pós-processamento: o brilho é feito com sprites e auréolas aditivas. O fps real só se mede no Quest: o HUD do `?debug` mostra-o dentro do óculos.

## Ficheiros

| Ficheiro | O que faz |
| --- | --- |
| `src/scenes/cometas.js` | cometas distantes da Quebra (cabeleira e caudas difusas na esfera do céu, quase parados); posições, deriva e tempos em `comets` da fase no `timeline.json` |
| `src/scenes/cupula.js` | malha de luz na abóbada no fim da Quebra (anéis, escamas e linhas radiais centrados na lua, só em shader); tempos e densidade em `dome` da fase no `timeline.json` |
| `src/main.js` | carregamento, ciclo de frames (desktop e WebXR), teclas |
| `src/timeline.js` | lê o `timeline.json`, fase atual, parâmetros misturados, distância do dolly |
| `src/audio.js` | faixa, relógio, análise dos graves, `BeatClock` (onBeat), notas do olhar |
| `src/synth.worklet.js` | santur (Karplus-Strong) e vidro (Mallet do vr-synth) num AudioWorklet |
| `src/provisional.js` | faixa provisória de 7 min (136 BPM, lá frígio dominante) |
| `src/gaze.js` | olhar: perfil de resposta, memória, atenção por objeto, limiar de velocidade em VR |
| `src/session-log.js` | registo JSONL |
| `src/rig.js`, `src/xr.js` | dolly e colocação da pessoa; sessão WebXR (WebXRManager do three.js) |
| `src/world.js` | junta tudo e passa os uniforms por frame |
| `src/shaderlib.js` | GLSL partilhado: ruído, dunas, nevoeiro de altura, luz, olhar, relevo (`BUMP`) e pedra erodida (`ROCK`) |
| `src/sky.js` | céu em shader: gradiente, estrelas, lua, planeta, sol |
| `src/terrain.js` | dunas em três níveis de detalhe, areia, pedras, cascalho e arbustos, texturas CC0 opcionais |
| `tools/fetch-textures.mjs` | descarrega a textura de areia CC0 do Poly Haven |
| `src/atmosphere.js` | bruma rasteira e poeira (rajadas, areia a cair) |
| `src/glow.js` | sprites de brilho |
| `src/scenes/portal.js` | muralha, veios, portal em cápsula, interior com o céu da fase seguinte, travessia |
| `src/scenes/monolitos.js` | campo de monólitos (uma malha, fendas que acendem com os ataques e o olhar) |
| `src/sparks.js` | centelhas ao vento |
| `src/dunes.js` | altura das dunas em JS (igual ao shader), para pousar objetos |
| `src/scenes/greybox.js` | greybox das fases da F4 que faltam e cubos de teste |
| `src/hud.js` | HUD de depuração |

O prysmatic-journey deu `gaze.js`, `audio.js` e `synth.worklet.js`. O `xr.js` foi reescrito sobre o WebXRManager do three.js, porque o original servia o renderer C++ portado (mão esquerda, cm). `world.js`, `direction.js` e `shaders.gen.js` ficaram de fora, como pedia o plano.

## Testes

```
node tests/logic.test.mjs     # cronologia, análise dos graves, BeatClock, notas, olhar em VR (sem browser)
npm run dev                   # e noutra janela:
node tests/smoke.mjs          # carrega sem erros; SHOTS='[{"name":"x","t":100}]' grava screenshots em tests/out/
node tests/play.mjs           # toca, ataques, olhar, registo, desenhos e triângulos
node tests/vr.mjs             # sessão VR emulada (Quest 3): colocação, limiar de velocidade, registo com tempo XR
```

## O que falta (seguintes fases do plano)

- **F4**: as fases ondas, quebra, fogo, arcos e amanhecer com aspeto final (assets CC0 e modelos), uma de cada vez, substituindo o greybox por `scenes/<fase>.js`.
- **F5**: a faixa final, os tempos do `timeline.json` afinados às secções e um `chords.json` da faixa.
- **F6**: texturas KTX2, perfis de desempenho e a verificação de clarões no Quest.
- **F7**: mãos (o `hands.js` do prysmatic-journey) e o modo estudo.
- A refração do portal é um tremor do interior no próprio shader; o `glassShader` do cubo-webxr pode substituí-lo se for preciso mais.
