# AURA — execução para piloto (auditoria de 08-12-2026)

**Decisão de produto:** uma plataforma, ciência incorporada no desenvolvimento de cada funcionalidade, simplicidade por defeito, sem módulo Knowledge. Objetivo 0 EUR de serviços adicionais. Esta é uma auditoria inicial baseada em código e evidência GitHub/Render, não certificação de segurança, revisão clínica, ensaio de produção ou auditoria integral de todas as rotas. A ciência é um critério de aceitação de cada mudança, não um produto separado.

## 1. Baselines confirmados, sem alterações operacionais

| Linha | Estado observado em 08-12 |
| --- | --- |
| integration/aura-staging | 5f8f99162c5e60e137bd90f1ea81aea66813cf31; Render staging indica live desde 28-10; plano free, auto-deploy off |
| feat/aura-private-daily-session / PR #94 | 98f5f23465e385799355b3f662cf056889428455; Render privado indica live desde 16-11; plano free, auto-deploy off; 31 commits sobre staging, zero atrás |
| PR #95 / Motion | e4e411f500b5b4d44911f3b3d94d14fc410b6bc5; 25 commits sobre #94, sem merge; CI push 48043257536 / PR 48043269245 em execução na consulta |
| main / NutriTrack pessoal | fora do âmbito; preservar |
| recuperação / PR #76 | linha ops independente, não confundir com candidato funcional |
| PR #90 | branch lateral SMTP: um commit não contido em #94, #94 tem quatro commits não contidos nela; avaliar templates/entrega separadamente |
| PR #42 | ancestor de #94; comparação ahead 128, behind 0; não repetir merges históricos #40–42 |

A listagem do GitHub devolveu 30 PRs abertos, incluindo #95. A existência de PR aberto não prova trabalho ausente do candidato. #64 é preparação histórica, explicitamente substituída pela direção de nutrição nativa. Não fundir tudo em main. A comparação e metadados não comprovam login, base instalada, dados ou disponibilidade de rede. Não foram consultados registos pessoais, credenciais, configuração Auth nem catálogo remoto Supabase; checkout direto indisponível neste ambiente por DNS. O #94 reportou 289 testes de domínio e 446 Chromium, não repetidos nesta auditoria. CI #95 anterior: browser passou; 289/290 domínio, falha de hash de evidência após mudança visual; os dois blobs foram repostos. Nunca atualizar hash de evidência só para passar CI.

## 2. Maturidade por setor e ordem de conclusão

| Setor | Código/prova inspecionados | Falta para piloto | Prioridade |
| --- | --- | --- | --- |
| Business/fundações | README, INTEGRATION_STATUS, MVP_STABILIZATION, AssessmentWorkspace, #9–20: alunos, equipas, agenda, ficha, marca, atribuições e competências | consolidar candidato, ensaios Auth reais, recuperação/privacidade, usabilidade e operação | P0 |
| Assessment | AssessmentWorkspace, validation, ProgressChart, chart: peso kg, altura e cintura cm, histórico/versão/partilha, origem e evolução | protocolo de medição, comparabilidade e rótulos; confirmar correção e partilha em staging | P1 |
| Nutrition | #81–94, NativeNutritionPanel, NutritionWorkspace, nutrition-contract/planning/command, documentos privados/profissionais: diário, referências, receitas, água, planos e exportações | completar circuito profissional/aluno autorizado, catálogo com proveniência, validações de coerência, limites de competência, simplificação, ensaio real e rebranding | P1 |
| Training | training.ts / exerciseGuides.ts na demo #58/60/63: 12 exercícios, sessões, circuitos, séries e revisão; AssessmentWorkspace anuncia treino em preparação | persistência real, publicação/execução/revisão, competências, catálogo e testes de isolamento; não reaproveitar reducer demo como produção | P2 |
| Motion | #95 motor 2D + contrato equipamento; 43 verificações sintéticas referidas, sem vídeo/modelo validado | dataset, detetor real, calibração, precisão/abstenção, integração autorizada; manter laboratório | R&D após P1 |
| Recovery / Intelligence | conceitos propostos; não demonstrados como módulos persistentes completos | sem dependência do piloto; futuro cruzamento autorizado, sem causalidade automática | P3 |

**Escopo recomendado:** primeiro ensaio de ponta a ponta com contas sintéticas e fundações + Assessment + Nutrition. Piloto real pequeno, adultos, profissionais com competência verificada, apenas depois de fechar gates P0/P1. A versão inicial não precisa de Motion, VBT, reconhecimento de refeições, prescrição automática, Recovery ou Intelligence. Se o público escolhido for exclusivamente PTs, completar Training básico persistente antes de oferecer um piloto centrado no treino; não vender acompanhamento de treino que só existe na demo. Não chamar ao piloto nutricional um ecossistema completo já funcional.

## 3. Achados científicos e funcionais com origem concreta

### N01 — Alta: composição fisicamente incoerente aceite por contrato
- commercial/lib/nutrition-contract.ts parseCompositionV1 limita cada macronutriente a 100 g/100 g e energia a 1000 kcal/100 g, mas não valida soma dos macronutrientes conhecidos.
- commercial/supabase/migrations/20261018203955_nutrition_foundation.sql tem validação individual equivalente.
- commercial/tests/demo-nutrition-composition.test.ts testa deliberadamente o limite aritmético com 100 g de cada macro por 100 g de alimento (300 g combinados). É uma fixture de overflow, não um alimento possível. O teste não constitui validação biológica.
- Reproduzir com scripts/pilot-science-probe.ts: 80+80+80 g/100 g. Não alterar migration histórica, snapshots, hashes ou testes de overflow para esconder o achado.
- Aceitação: novo registo de composição claramente impossível não pode ser apresentado como verificável. Definir regra e tolerância de arredondamento por origem, com nutricionista; tratar valores parciais, hidratos/fibra e unidades segundo o método da fonte. Criar validação incremental e, se necessário, migration aditiva separada para entradas novas, mantendo leitura/histórico de legados; avisar/rever sem reescrever dados antigos. Testes cliente/servidor, valor limite, incompletos, rótulos arredondados, snapshots e regressão. Não impor 4/4/9 como igualdade universal da energia: fatores adicionais do anexo XIV explicam diferenças.

### N02 — Média: espaço em branco convertido em zero na fronteira de edição
- nutrition-editor.ts foodItems e NutritionWorkspace.tsx usam string === '' ? null : Number(string). Number('   ')=0. O controlo HTML de número pode impedir a entrada normal; a vulnerabilidade semântica é no parser de domínio, não uma perda de dados reais demonstrada.
- Aceitação: vazio/espaços são desconhecido, zero só explícito, números inválidos rejeitados, vírgula decimal PT-PT com semântica inequívoca. Reutilizar parser nos editores, não duplicar conversões. Não alterar UI ligada à evidência sem novo Auth/browser local real.

### N03 — Média/alta: total dos registos não equivale a consumo fisiológico
- nutritionTotals e targetBalance distinguem null, zero, lista vazia e páginas incompletas; teste com oracle BigInt cobre 1600 porções. A aritmética base é uma força do projeto.
- NutritionWorkspace passa ready && singleSnapshot como complete; PersonalNutritionTargets e NutritionPlanningTools mostram diferença para referência e 'Falta registar'. Uma leitura completa da base não comprova que todas as refeições do dia foram declaradas.
- Aceitação: manter diferenças como valores de registo, nunca déficit energético real, adequação clínica ou indicação de quanto comer. Texto curto e evidente; registo completo/consumo desconhecido distinguíveis. Revisão profissional da interpretação, sem alertas culpabilizantes.

### N04 — Alta: catálogo e circuito profissional/aluno
- V1 suporta quatro nutrientes em g/100g e kcal/100g, composição manual, massa em gramas. productSnapshot preserva estado no label; não há conversões de ml, base crua/cozinhada, rendimento ou parte edível.
- PortFIR/INSA anunciou 1376 alimentos e 50 componentes em 13-05-2026. Não importar antes de verificar termos/licença, versão, unidade e metodologia de cada campo. O valor por 100g de parte edível não equivale a massa bruta, e a versão cozinhada não é a crua.
- O diário próprio permanece privado, mesmo com assignment de profissional (NUTRITION_PERSONAL_ACCESS.md). Plano pessoal versionado usa contrato próprio e provisionamento assistido (PRIVATE_MEAL_PLAN.md); não há prova de publicação profissional que chegue automaticamente ao portal próprio nem partilha do diário pessoal. As duas zonas de acesso são intencionais, não um bug a contornar.
- Aceitação: percurso completo com dois tenants e contas sintéticas, publicação/retirada de plano autorizado, consulta de versão correta, alternativa sem declarar consumo, revisão/recibo, partilha de registos escolhidos (apenas se decisão explícita), revogação em todos os endpoints. Sem conceder competência nutricional por ser PT/admin. Art. 61.º-A do Estatuto da Ordem dos Nutricionistas e revisão jurídica/profissional antes de qualquer ato reservado.

### A01 — Média/alta: comparabilidade de medidas corporais
- AssessmentWorkspace usa measurement(weight,500,2), measurement(height,300,1), measurement(waist,300,1), limites e precisão de software, não critérios de normalidade. ProgressChart e chart ordenam por data, omitem valores ausentes, apresentam medida e unidade; escala vertical ajusta-se à faixa, pode tornar mudanças pequenas visualmente expressivas. O ecrã inspecionado tem origem e revisão; não demonstra método de medição, hora, condições ou protocolo da cintura.
- Aceitação: orientar medição padronizada (peso em condições comparáveis, estatura com método adequado, cintura segundo protocolo explícito, p.ex. WHO). Guardar ou representar origem/método quando necessário, distinguir medida própria/profissional e medições incompatíveis, não inferir composição corporal por peso/cintura. Mostrar deltas com unidades e limitações; não classificar risco/doença/percentagem de gordura sem validação e competência. Testar série sem variação, valores ausentes, mesma data, revisões e métodos diferentes, unidades, leitura acessível do gráfico.

### T01 — prioridade P2: treino como prescrição profissional e execução real
- training.ts TrainingItem tem reps/seconds e target, TrainingBlock rounds/rest; séries podem registar carga e esforço; TrainingExecution scope aura-demo, simulated-student. Não é prescrição fisiologicamente contextualizada.
- ACSM 2026 é síntese para adultos saudáveis; variáveis de carga/volume/frequência dependem de objetivo e contexto. Não codificar uma regra universal de hipertrofia ou ângulo ideal. Catálogo por variante e padrão, equipamento, instruções, população/limites, alternativas revistas pelo profissional, sem diagnóstico ou correção automática.
- Aceitação: plano → versão publicada → execução individual → revisão → nova versão, persistência com escopo derivado do servidor, reps vs segundos e carga explícita (total/por mão/assistência), esforço percebido com escala identificada, diferenças entre série planeada e executada, sem converter ausência em falha. UX aluno: ver exercício, registar série, concluir; PT: editar plano e rever. Testes de concorrência, idempotência, arquivo e revogação.

### M01 — Motion: biomecânica e validade
- Medições de #95 são 2D projetadas; contagem de ciclos por limiar experimental; métricas de equipamento em pixels e pixels/s. Não correspondem a cinemática anatómica 3D, velocidade física, forças, torque, qualidade, fadiga ou risco de lesão.
- Estudo de câmara única PMID 38510055 e validação MediaPipe PMID 42976294 são específicos de tarefas/modelos; não validam a AURA.
- Aceitação futura: validar cada exercício/variante/vista, referência independente, erro e repetibilidade de ângulos/tempo, precisão/recall de ciclos, taxa de abstenção, erros de identidade de objetos, calibração da escala/câmara, diversidade e holdout por participante. Não usar vídeos reais de clientes para treino sem autorização adequada. Mostrar no aluno só observação/ação compreensível; PT pode abrir detalhe; nunca nota clínica ou garantia de segurança.

## 4. Fila de execução (ordem obrigatória e critérios de conclusão)

P0.1 Baseline e integração — checkout #94 sem laboratório, Node22 conforme engines, npm ci, check, e2e; comparar ancestry dos PRs relevantes, árvore e lockfile. #90 separado, #76 independente. Confirmar novo CI Motion sem bloquear piloto. Critério: head exato e CI verde; não autoriza deploy.

P0.2 Segurança operacional — inventário read-only de destinos, migration registry, flags e configuração Auth efetiva por ambiente; sem consultas a dados de saúde. Testar dois tenants, três perfis, competências/assignments, AAL1/AAL2, revogação com JWT anterior, sessões/TTL, recuperação por email e perda de MFA. PR #94 tem sessão privada opt-in individual pendente à data do PR; não aplicar globalmente. Fechar password comprometida e política de sessão com solução verificada sem upgrade pago ou decisão explícita de não avançar. A configuração/estado atuais ainda não foram observados. Não confundir logout com invalidação criptográfica de JWT.

P0.3 Recuperação e conformidade — resolver #76 e ensaiar backup/restauro em destino isolado aprovado, RPO/RTO, identidades, permissões, recuperação MFA e configuração; não copiar tokens/sessões. Definir responsabilidade, base jurídica art. 6/9, contratos, retenção/direitos, incidentes, triagem AIPD e finalidade não clínica. Rever enquadramento de dispositivo médico se funcionalidades/finalidade mudarem. Sem prova operacional e aprovação adequada não lançar com dados reais. Não aumentar plano nem reativar serviços automaticamente.

P1.1 Assessment — A01, depois ensaio funcional profissional→aluno. Implementar apenas medições básicas, origem, histórico e protocolo. Validar com profissional e teste de utilização.

P1.2 Nutrition — N01/N02/N03 antes de ampliar catálogo; fechar N04; provar diário, plano e receitas/água no âmbito efetivamente autorizado. Separar consumo, plano, referência e partilha. Rebranding AURA Nutrition apenas visual após novo ensaio Auth local real e atualização legítima de evidência; manter NutriTrack pessoal, IDs, contratos e históricos.

P1.3 UX — caminho feliz simples no mobile, teclado/leitor de ecrã, zoom, Safari/Firefox/Android físico; erro/estado desconhecido claro, sem termos técnicos impostos. Medir tarefas reais com profissionais e alunos que não conhecem a implementação. Critérios propostos para piloto: todos os percursos críticos completos sem erro de isolamento/dados, nenhum bloqueio de acessibilidade crítico, compreensão de estimativa/ausência, revisão humana das regras de saúde.

P1.4 Ensaio piloto sintético — profissional autorizado cria aluno, convite e MFA; regista/partilha avaliação; prepara/publica plano nutricional autorizado; aluno consulta, regista e exporta; profissional revê apenas dados partilhados; revogar vínculo, corrigir, restaurar, medir carga/quotas e suporte. Nenhum dado pessoal real. Depois revisão técnica e profissional independentes e autorização de ativação específica; piloto real não está aprovado.

P2 Training persistente — T01; incorporar no piloto se o objetivo de lançamento for PT e se P0/P1 estiverem resolvidos.

R&D Motion — PR #95 separado, sem dependência do piloto. P3 Recovery/Intelligence só após evidência de necessidade e base consolidada.

## 5. Referências aplicadas à implementação (não são um módulo de utilizador)
- Regulamento (UE) 1169/2011, art. 31/32 e anexo XIV: https://eur-lex.europa.eu/eli/reg/2011/1169/oj?locale=pt
- INSA PortFIR, atualização 13-05-2026: https://portfir.insa.min-saude.pt/pt/2026/05/13/atualizacao-da-tabela-da-composicao-de-alimentos-2/ ; componentes/parte edível: https://portfir.insa.min-saude.pt/pt/componentes-alimentares/
- Estatuto da Ordem dos Nutricionistas, art. 61.º-A: https://diariodarepublica.pt/dr/legislacao-consolidada/lei/2015-835638830-835643208
- WHO, Waist circumference and waist-hip ratio, expert consultation: https://www.who.int/publications/i/item/9789241501491 ; consenso comparabilidade de protocolos: https://www.nature.com/articles/s41574-019-0310-7
- ACSM 2026, healthy adults, DOI 10.1249/MSS.0000000000003897: https://pubmed.ncbi.nlm.nih.gov/41843416/
- Single camera markerless exercise quantification: https://pubmed.ncbi.nlm.nih.gov/38510055/ ; BlazePose knee validity: https://pubmed.ncbi.nlm.nih.gov/42976294/
- CNPD, avaliação de impacto: https://www.cnpd.pt/organizacoes/outras-obrigacoes/avaliacao-de-impacto/

Regra transversal: qualquer nova fórmula, medição ou recomendação deve documentar no PR a origem e âmbito da evidência, unidades, população, pressupostos, incerteza, casos em que deve abster-se, validação computacional e revisão especializada proporcional ao risco. Isto não implica criar biblioteca, base de dados ou módulo Knowledge. Não afirmar validação científica pela simples presença de referências.

## 6. Limites desta entrega
Leitura dirigida de código, contratos SQL, documentação, testes e histórico, não execução completa. Render consultado só por metadados; ausência de prova do Supabase atual, restauro, Auth real novo, ensaios físicos e revisão profissional independente. O script de sondagem usa fixtures sintéticas e não altera código ou dados; é um diagnóstico intencionalmente separado do CI, não um teste de aceitação verde. Nenhuma migration, deploy, alteração de preços, plano, ambiente ou funcionalidade publicada. Próximo incremento técnico prioritário é P0.1 e P0.2, com P1.2 em paralelo apenas se preservar evidência e regras de persistência.

## Incremento 08-12 — P0 e primeiros candidatos P1

Consulta de metadados Supabase: staging e private INACTIVE. Não reativados; não foi possível verificar migrations instaladas/Auth/isolamento efetivo. CI #94 histórico verde; #95 e #96 (59fb757) check e Chromium verdes, npm audit falhou: 10 alertas (9 altos, 1 crítico), dependências cross-spawn e minimatch. Não implica exploração do serviço; bloqueia promoção. PR #76 CI commercial e fixture offline verdes; restauro cloud→cloud continua por demonstrar. Branch chore/aura-dependency-lock-preflight prepara lock com versões fixas via npm oficial, sem credenciais de escrita ou alteração de produção. Só aceitar lock gerado, npm ci, audit, lint e testes completos; não alterar gate/forçar npm audit fix. Sem checkout local: DNS GitHub/npm indisponível, Node local abaixo do mínimo do projeto.

P1 candidato, sem ativação: parser de medições decimais, guia adulto recolhido e cautela na comparação; método não persistido. Nutrição: parser comum nos novos registos, zero explícito, espaços desconhecidos, decimais PT-PT; validação de massa nominal para novas entradas com margem máxima de arredondamento de 1.5 g para três declarações inteiras (não é tolerância legal/biológica universal). Valores claramente incoerentes exigem revisão do rótulo; não recalcular energia a partir de macros, não normalizar, não alterar snapshots/contrato V1 de leitura ou SQL histórico. A regra de escrita continua apenas no cliente/domínio de edição; falta gate equivalente no servidor, ensaios de rótulos reais e revisão especializada. Alteração de linguagem do balanço: diferença para registos, não indicação de consumo. CI completo e Auth local real precisam de repetição; não atualizar evidência antiga por hash. Referências: https://www.bda.uk.com/practice-and-education/resources-for-practice/the-nutrition-and-hydration-digest/appendices/appendix-12-rounding-guidelines.html ; https://food.ec.europa.eu/food-safety/labelling-and-nutrition/food-information-consumers-legislation/nutrition-labelling_en ; https://pmc.ncbi.nlm.nih.gov/articles/PMC7027970/ .
