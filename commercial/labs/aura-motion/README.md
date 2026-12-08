# AURA Motion — laboratório 0.1.0

Experimental, independente do build Next.js e dos dados da AURA. Sem conta, armazenamento persistente, API paga ou chamadas de vídeo a terceiros. Não é uma avaliação profissional. Os limites de segmentação distinguem ciclos observáveis, não execução correta. Sem classificação 0–100.

## Executar
A partir de commercial/labs/aura-motion, executar `python -m http.server 8765 --bind 127.0.0.1` e abrir http://127.0.0.1:8765. O botão sintético funciona sem instalar dependências; JSON com schemaVersion 1, exercise, side, view=side, width, height e frames [{ms,landmarks}] funciona localmente. Cada frame tem 33 posições MediaPipe ou null, com x/y normalizados, visibility e presence opcional. Frames ausentes interrompem ciclos. Não usar dados de alunos reais no laboratório.
 
`node --test engine.test.mjs` executa os testes sintéticos. Não são validação biomecânica nem prova de reconhecimento em vídeo.

## Vídeo real — dependência ainda não instalada
Obter e rever licenças de uma versão fixa de @mediapipe/tasks-vision e do modelo lite em https://developers.google.com/edge/mediapipe/solutions/vision/pose_landmarker?tab=Web. Copiar bundle ESM vision_bundle.mjs, diretório wasm dessa MESMA versão e pose_landmarker_lite.task para vendor/ (não publicar dados, não usar CDN durante a análise). Confirmar SHA-256, compatibilidade e licença antes da distribuição; não confundir licença do código com licença dos pesos. O adapter usa CPU, amostragem experimental 10 Hz, uma pessoa detetada, vista lateral declarada e coordenadas 2D corrigidas para proporção do vídeo. O CSP não autoriza endpoints externos. Assets e browser real ainda não validados. O modelo pode não detetar outras pessoas; uma deteção não prova uma pessoa presente. A leitura frame a frame usa seek, não garante timestamps originais de frame. O cancelamento não interrompe inferência síncrona já em curso. Não suporta medições precisas de velocidade, distâncias ou curvatura vertebral.

## Critérios antes da integração
Conjunto de vídeos consentidos, com variantes, oclusão, ângulos, roupa, luz e dispositivos diversos. Dois avaliadores humanos, acordo entre avaliadores, erro absoluto de ângulo/tempo face a referência, precisão e recall de ciclos, taxa de abstenção, intervalos de confiança por exercício; separar treino e validação por participante. Os limiares atuais são hipóteses técnicas, não normas. Não liberar score, conselhos de segurança, diagnóstico, inferência de fadiga ou comparação longitudinal sem validação específica e revisão profissional. IDs existentes squat = agachamento ao banco, overhead = press sentado, biceps = curl; não transformar silenciosamente em variantes com barra. Sem integração de dados nesta fase.
