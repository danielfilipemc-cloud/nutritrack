# Retoma AURA Business — 2026-12-08

Decisão original confirmada pelo PR #64: produto único, nutrição nativa (PR #65), sem segunda aplicação/login. Nome de apresentação futuro **AURA Nutrition**; preservar root NutriTrack pessoal, IDs, contratos, nomes SQL, histórico, migration checksums, permissões e exports. Não renomear repositório, domínio ou storage nesta fase.

## Baseline e consolidação
Base deste candidato: 98f5f23465e385799355b3f662cf056889428455 (PR #94), 31 commits à frente e zero atrás de integration/aura-staging (5f8f99162c5e60e137bd90f1ea81aea66813cf31); 133 à frente de saas-foundation. Preserva cadeia já existente sem merge. Comparação GitHub não equivale a checkout/teste. #90 é branch lateral de templates SMTP, não deve ser fundida sem revalidar. #64 é preparação histórica, explicitamente não indicada para integração. PR #94 reporta CI 289 domínio/446 browser e deploy privado em 16/11; não confirma estado atual. Não alterar main, staging, Render, Supabase, Auth ou dados. Repo público: apenas código e fixtures sintéticas.

Nutrição nativa: #81 diário profissional, #82 água/receitas/planos, #83 Auth local, #84 deadlines e recibos, #85 PWA/rótulos, #86–89 diário próprio e export, #91–94 plano/feedback/MFA. Flags por defeito desligadas. Diário privado próprio não se torna acessível ao profissional por atribuição genérica. Plano profissional, plano próprio, consumo e correções permanecem distintos. Rebranding deve começar por copy e testes de acessibilidade apenas depois de checkout e inventário real de UI; não tocar no root. Ver commercial/README.md e PRs individuais.

Treino existente: #58, #60, #63 integrados em staging; commercial/app/demo/experiencia/training.ts possui 12 exercícios, versões, sessões, blocos, séries e revisão simulada; exerciseGuides.ts contém guias. É demo em memória, não persistência profissional confirmada. Promover contratos para domínio real depois de auditoria; separar publicação, execução e revisão, org/aluno/conta derivados de sessão, competência explícita, RLS e idempotência. Não usar reducer demo em produção.

## Concorrência (observação de páginas públicas, não testes de produtos)
- ABC Trainerize: https://www.trainerize.com/features/ e https://www.trainerize.com/features/nutrition/ — treino, nutrição, acompanhamento, branding, fotos e códigos de barras.
- My PT Hub: https://www.mypthub.net/features/ — biblioteca extensa, planos e gestão. TrueCoach: https://truecoach.co/features/ — planos, progressão e integração MyFitnessPal.
- IronSight https://ironsight.fitness/ e WodVision https://wodvision.app/ — anunciam avaliação de vídeo, segmentação/trajectória; FormSpotter https://formspotter.ai/ — análise e referências de movimento. FormLens https://formlensapp.com/ anuncia processamento no dispositivo. Não inferir que concorrentes não possuem recursos omitidos das páginas.
- Diferenciação a testar: fluxo plano → execução → evidência observável → revisão humana → nova versão, integrado com nutrição e avaliações, white label e sem upload obrigatório. Não competir inicialmente por quantidade de exercícios ou score arbitrário.

## Sequência e gates
1. Consolidar código em branch protegida, checkout, npm ci, check, e2e, auditoria independente, mapa das branches não ancestrais. Resolver backup/restauro cloud, passwords comprometidas, sessões/JWT, recuperação/MFA, direitos RGPD, testes Android real e browser; não autorizar comercial apenas com CI. #90 SMTP permanece separado.
2. AURA Nutrition: inventário copy PT-PT e migração de naming exclusivamente visual; conservar NutriTrack root. Testar todas as flags desligadas e ligadas, exportações e permissões negativas.
3. Treino: separar catálogo de variantes, guias/proveniência/licenças, contrato de execução e fila de revisão. Preservar versão de plano e série.
4. Motion: laboratório local independente em labs/aura-motion, com engine e adapter experimentais; validar vídeos e assets, depois integrar UI sob opt-in. Compartilhar apenas resultado minimizado com autorização separada; vídeo opcional, retenção explícita; sem reutilização para treino de modelos. Estado 'não avaliável' obrigatório.
5. Intelligence: cruzar somente dados autorizados de períodos compatíveis; ausência ≠ zero; não inferir causas, risco clínico ou prescrever alimentação automaticamente. Revisão profissional e competência adequada. Recovery futuro, não módulo existente.
6. Custo adicional alvo 0 EUR: browser local e planos já existentes; monitorizar quotas e impedir fallback pago. Sem reativação/upgrade/deploy nesta fase.

## Referências técnicas
Google Pose Landmarker: https://developers.google.com/edge/mediapipe/solutions/vision/pose_landmarker?tab=Web ; https://developers.google.com/edge/api/mediapipe/js/tasks-vision.poselandmarker . Landmarks, não barra nem coluna segmentada. Revisão de validade: https://doi.org/10.3390/app162110493 ; estudo de quantificação com câmara única https://pubmed.ncbi.nlm.nih.gov/38510055/ ; posição da câmara https://pmc.ncbi.nlm.nih.gov/articles/PMC12978916/ . Erros dependem de tarefa, vista e condições; referências não validam o nosso algoritmo. Sem alegações clínicas. O motor atual mede ângulos projetados e ciclos por histerese; não atribui notas.

Próximo trabalho obrigatório num checkout com Node22/Chromium: verificar ficheiros alterados, executar testes engine, suite existente e lab real com assets fixados; revisão de código e resultados antes do merge. Nenhuma alteração operacional foi autorizada por este documento.
