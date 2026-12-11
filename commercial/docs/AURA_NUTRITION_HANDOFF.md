# AURA Nutrition — contrato de consolidação e entrega de plano
Estado: candidato sintético, NO-GO para publicação operacional. Não é autorização de cloud, migração ou novo grant. Baseline aprovada da consolidação: 4822bb2a0eb56209a362a611de1cfe9ac9ac6387, Actions #1018 (461/461 Linux, 7/7 Windows, browser verde; advisories ignorado).
## Perímetro
AURA Nutrition reutiliza o núcleo NutriTrack de alimentos, composição, refeições, documentos e receitas. Não introduzir terceiro motor. A água profissional continua no contrato próprio; o diário do aluno é privado por defeito. A receção de um plano não regista consumo.
O ensaio adicional seleciona 20 fontes (19 históricas mantidas): as 16 anteriores, água e documentos profissionais antes dos sete preparados pessoais, e as duas guardas de massa depois das nove fontes review. Identidade Git blob e SHA-256; ledger descartável. Sem promoção no bundle de produção. A variante de 20 não é um upgrade in-place do ledger de 16; cada uma é um ensaio separado. Para futuras migrações reais, provar upgrade incremental explícito.
## Contratos de autoridade
| Domínio | Fonte | Autoridade |
|---|---|---|
| Registo profissional de refeições | nutrition_meals e versões, personal_user_id nulo | competência/atribuição e sessão exigida |
| Diário privado | mesmo núcleo, personal_user_id igual ao aluno | identidade, vínculo ativo e sessão; sem leitura automática por staff |
| Água | nutrition_water e versões | contrato profissional; não alegar água privada do aluno |
| Receitas e planos profissionais | nutrition_documents e versões | versão, publicação e retirada explícitas; publicação profissional não distribui por si só |
| Plano privado | app_private.nutrition_personal_plan_versions | vínculo pessoal, MFA e revisão imutável; sem grant de escrita a staff |
| Feedback/alterações pessoais | app_private.nutrition_personal_plan_entries | exclusivamente aluno autorizado; sem partilha implícita |
## Ponte candidata
lib/nutrition-plan-handoff.ts é projeção pura: recebe a versão publicada identificada, usa o parser existente, transforma apenas snapshots congelados em porções manuais, conserva alternativas/identidades e expõe metadados de receita para revisão. Não verifica autorização, publicação ativa na base, identidade ou destino; não produz comandos de escrita. Não descartar notas/títulos de receita sem decisão de revisão explícita, nem confundir composição com consumo. O teste lê uma publicação ativa na scope exata e injeta a referência através de uma operação de fixture privilegiada. Isso não demonstra uma API de entrega profissional. Não disponibilizar esta operação no browser.
## Gate de futura entrega
1. Definir se entrega é assistida e explicitamente confirmada pelo destinatário ou uma capacidade profissional separada; manter privilégio mínimo. Não ampliar grants existentes por conveniência. Rever habilitação profissional para prescrição nutricional.
2. Exigir organização, cliente e destinatário concretos, publicação ativa e revisão exata; não confiar em corpo ou identidade fornecidos pelo browser. Verificar atribuição, capacidade de nutrição, sessão/MFA genuína, vínculo e cliente não arquivado; testar outro profissional e outra organização.
3. Definir proveniência auditável: identificador/revisão profissional, hash da projeção aprovada, destino, revisão esperada e recibo idempotente. Não expor conteúdo ou feedback privado ao profissional para resolver conflitos. Considerar revisão de autorização após locks; validar concorrência de publicação, revogação e revisão pessoal.
4. Retirada do documento profissional não é retirada da referência privada. No ensaio a retirada da referência é uma ação assistida separada e preserva versões e feedback. Antes de ativar entrega, definir semântica de retirada e revisão pessoal, incluindo o que ocorre quando o aluno alterou o plano. Não apagar histórico ou reverter silenciosamente o trabalho privado do aluno.
5. Validar GoTrue/PostgREST, duas organizações, papel autorizado e sem competência, MFA recente, revogação e idempotência. Demonstrar percurso de browser sem fixture privilegiada; não ativar o módulo completo enquanto estiver por provar.
## Evidência e estado
5240c67, 35a73a8, 9e8d484, 530d7b2 e 0169308: ensaio alargado, projeção, testes de conversão, feedback privado, guardas nutricionais e retirada explícita. Alterações submetidas para CI; não declarar aprovadas até consultar logs. O perfil b2b-rehearsal permanece inalterado e NATIVE_NUTRITION desativado nesse perfil. Não houve migração remota, alteração de dados reais ou despesa adicional.
