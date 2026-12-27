# RN-03 — Inventário e execução assistida de privacidade (revisão)
Data 17/12/2026. Base de trabalho 619bdd9, branch isolada feat/aura-rn-lifecycle-review-20261217; PR #146 permanece e0247a9. Não constitui procedimento de apagamento aprovado. Nenhuma operação em cloud ou dados reais.
## Reutilizar, não duplicar
A base histórica já contém privacy_requests, privacy_reviews, consent_records e retention_policies (20261014180744 e 20261016231855). Os candidatos privacy-assisted-cases-v1, privacy-data-lifecycle-v1, privacy-own-records-v1 e privacy-retention-proposals-v1 já implementam casos, inventário parcial e propostas inativas. PILOT_AURA_DATA_LIFECYCLE.md explicita complete:false/executionAllowed:false; não alterar esses marcadores nem introduzir uma segunda fila. As 23/24 fontes B2B não incluem automaticamente todos estes módulos. Reconciliar a fila histórica e a assistida antes de escolher o fluxo canónico.
## Inventário estrutural
scripts/privacy-schema-inventory.sql é um SELECT local, fora de migrations/prepared/review. Enumera tabelas public/app_private, colunas, candidatos de identidade/conteúdo, FKs diretas e transitivas a auth.users e clients, ações de delete, dependências inversas, triggers, RLS e privilégios brutos. Não recebe ID de titular, não lê valores de tabelas de aplicação, não cria RPC e não altera schema. Não implica propriedade de registos, nem cobertura de dados externos, nem ordem segura de remoção. Acesso restrito ao operador local. A contagem de tabelas só pode ser reportada após execução.
## Mapa inicial verificado em fontes (17/12/2026, histórico)
| Domínio | Entidades observadas | Tratamento a decidir (não aprovado) |
|---|---|---|
| Identidade e acessos | auth.users, organization_members, client_users, staff_capabilities, client_assignments, nutrition_capabilities | revogar sessões e ligações; distinguir saída de uma organização de eliminação global da conta; último owner exige transferência ou encerramento separado |
| Nutrição pessoal | nutrition_meals (personal_user_id), nutrition_personal_targets, nutrition_personal_target_versions, nutrition_personal_target_requests, nutrition_personal_plan_versions, nutrition_personal_plan_entries | dados próprios e versões; verificar diário, feedback, exportações e pedidos; não apagar plano de outra pessoa |
| Nutrição profissional | nutrition_documents, nutrition_document_versions, nutrition_meal_versions/items, nutrition_plan_offers_v1, cancellations/receipts, authority_invalidations_v2 | profissional como autor não equivale a titular do plano; preservar registos de terceiros quando necessário com minimização da identidade; definir tratamento do snapshot e dos recibos |
| Treino | training_heads_v1, training_versions_v1, training_publications_v1, training_executions_v1, training_reviews_v1, training_receipts_v1 | publicação, autoria, execução, destinatário e avaliação são relações distintas; preservar integridade das versões autorizadas |
| Recuperação e partilhas | recovery_days_v1, student_share_events_v1 | revogar partilha, classificar valores e tombstones; sem exposição de histórico privado |
| Avaliações | assessments, assessment_corrections, assessment_context_versions_v1, client_objectives | perfil do aluno, autor profissional, revisões e partilha; confirmar titularidade histórica em re-vínculos |
| Privacidade | consent_records, privacy_requests, privacy_reviews, foundation_events, privacy_cases_v1, privacy_case_events_v1, privacy_case_receipts_v1, privacy_retention_proposals_v1 | separar evidência mínima de identidade/conteúdo; referência interna não é autorização nem prova de anonimização |
| Adiados/exteriores | fotos, comunicação, check-ins, CRM/finanças, storage, Auth, caches, logs, backups e ficheiros exportados | inventário e dependências próprias antes de qualquer piloto que os inclua; não os ativar agora |
## Mapa completo por tabela (26/12/2026)
Substitui o mapa inicial como referência; o anterior fica como histórico. Base: 19 migrações, 27 fontes das ofertas e 13 dos restantes módulos. O tratamento de todas as tabelas continua **por decidir**: nada aqui aprova apagar, anonimizar ou guardar.
O teste `tests/privacy-erasure-map.test.ts` compara as colunas Conta, Ficha e Ao apagar com a estrutura real. Também falha se qualquer tabela ganhar, perder ou mudar o tipo de uma coluna: nesse caso é preciso reler a tabela e atualizar a impressão seguinte.
Impressão da estrutura (SHA-256 de tabelas, colunas e tipos): `e8d64fa50a73b9faeccf24019908a7bec7b3bf90f06011c10580e2fd56443778`

Titular, nota e risco são avaliação de Claude, por rever por Daniel e por apoio jurídico.
- **Conta / Ficha:** o que acontece a cada coluna se a conta (`auth.users`) ou a ficha (`clients`) for apagada diretamente. **trava**: a base recusa. **cadeia**: o registo é apagado também. **limpa**: a referência fica vazia. **indireta**: aponta para outra tabela do mapa, e entre parênteses está o que acontece se esse registo for apagado. **por outra tabela**: não tem coluna própria, mas depende da conta ou da ficha e pode travar. **resta**: o identificador fica, sem erro nem aviso.
- **Ao apagar:** **recusa** significa que uma regra impede apagar o próprio registo; **reage** significa que apagar altera outros dados, por exemplo anula entregas ou desliga fotografias.
- **Quando o titular é o aluno, as colunas do profissional são dados de outra pessoa**, e o inverso também.

| Tabela | Domínio | Titular principal | Conta | Ficha | Ao apagar | Nota | Risco |
|---|---|---|---|---|---|---|---|
| `public.organizations` | Identidade e acessos | estabelecimento | — | — | — | nome; pode identificar um profissional em nome próprio | baixo |
| `public.organization_branding` | Identidade e acessos | estabelecimento | updated_by trava | — | — | nome público e ligação do logótipo | baixo |
| `public.organization_members` | Identidade e acessos | membro da equipa | user_id cadeia | — | reage | papel; o último dono exige transferência antes | alto |
| `public.staff_capabilities` | Identidade e acessos | membro da equipa | user_id indireta (cadeia) | — | reage | permissões | baixo |
| `public.client_assignments` | Identidade e acessos | aluno e profissional | user_id indireta (cadeia) | client_id cadeia | reage | quem acompanha quem | médio |
| `public.clients` | Identidade e acessos | aluno | — | — | — | é a própria ficha: nome completo; não desaparece ao apagar a conta | alto |
| `public.client_users` | Identidade e acessos | aluno | user_id cadeia | client_id cadeia | — | ligação da conta à ficha; em cadeia, perde-se a prova do vínculo | alto |
| `app_private.organization_invitations` | Identidade e acessos | pessoa convidada | created_by limpa; accepted_by limpa | — | — | email em texto: fica, mesmo quando a referência é limpa | alto |
| `app_private.student_invitations` | Identidade e acessos | pessoa convidada | created_by trava | client_id cadeia | — | email em texto do aluno; a conta que trava é a de quem convidou | alto |
| `app_private.organization_security` | Identidade e acessos | estabelecimento | updated_by resta | — | — | último profissional que alterou | baixo |
| `app_private.participant_session_policy` | Identidade e acessos | aluno | personal_user_id trava | client_id trava | recusa | escolha de sessão e motivo | médio |
| `app_private.participant_session_policy_versions` | Identidade e acessos | aluno | personal_user_id indireta (trava) | client_id indireta (trava) | recusa | histórico da escolha | médio |
| `app_private.team_events` | Identidade e acessos | membro da equipa | actor_id resta; target_id resta | — | — | registo de entradas e saídas | médio |
| `app_private.client_events` | Identidade e acessos | aluno | actor_id resta | client_id cadeia | — | registo de alterações à ficha | médio |
| `app_private.foundation_events` | Identidade e acessos | aluno e profissional | actor_id resta; subject_id resta | client_id resta | — | registo geral com três identificadores soltos | alto |
| `app_private.aura_migrations` | Identidade e acessos | ninguém | — | — | — | registo técnico; nunca apagar | nenhum |
| `public.appointments` | Acompanhamento | aluno | professional_id indireta (limpa); updated_by limpa | client_id cadeia | — | marcações | médio |
| `public.client_followups` | Acompanhamento | aluno | responsible_id indireta (limpa); updated_by limpa | client_id cadeia | — | objetivo em texto livre | alto |
| `public.client_objectives` | Acompanhamento | aluno | — | client_id cadeia | — | título em texto livre | alto |
| `app_private.care_events` | Acompanhamento | aluno | actor_id resta | client_id cadeia | — | registo de marcações e acompanhamento | médio |
| `app_private.objective_events` | Acompanhamento | aluno | actor_id limpa | client_id indireta (cadeia) | — | registo de objetivos | médio |
| `public.assessments` | Avaliações | aluno | recorded_by trava | client_id cadeia | — | medidas corporais e nota livre; dados de saúde | alto |
| `public.nutritrack_links` | Avaliações | aluno | created_by trava | client_id trava | — | identificador externo da pessoa em texto | alto |
| `app_private.assessment_corrections` | Avaliações | aluno | actor_id resta | por outra tabela | — | motivo em texto livre | alto |
| `app_private.assessment_context_versions_v1` | Avaliações | aluno | actor_id trava | client_id trava | recusa | contexto da medição; dados de saúde; repete a ficha dentro do JSON | alto |
| `app_private.nutritrack_records` | Avaliações | aluno | updated_by trava | por outra tabela | — | cópia do conteúdo importado; dados de saúde | alto |
| `public.nutrition_capabilities` | Nutrição | membro da equipa | user_id indireta (cadeia) | — | reage | permissões | baixo |
| `public.nutrition_meals` | Nutrição | aluno | created_by trava; personal_user_id trava | client_id trava | — | diário; também pode ter sido registado pelo profissional | alto |
| `public.nutrition_meal_versions` | Nutrição | aluno | recorded_by trava | client_id indireta (trava) | recusa | histórico do diário | alto |
| `public.nutrition_meal_items` | Nutrição | aluno | por outra tabela | client_id indireta (trava) | recusa | alimentos e quantidades | alto |
| `public.nutrition_water` | Nutrição | aluno | created_by trava | client_id trava | recusa | registo de água | médio |
| `public.nutrition_water_versions` | Nutrição | aluno | recorded_by trava | client_id indireta (trava) | recusa | histórico de água e motivo | médio |
| `public.nutrition_documents` | Nutrição | aluno | created_by trava | client_id trava | recusa | planos e receitas; o autor é o profissional | alto |
| `public.nutrition_document_versions` | Nutrição | aluno | recorded_by trava | client_id indireta (trava) | recusa | conteúdo dos planos e motivo | alto |
| `public.nutrition_personal_targets` | Nutrição | aluno | personal_user_id trava | client_id trava | recusa | metas próprias | alto |
| `public.nutrition_personal_target_versions` | Nutrição | aluno | personal_user_id indireta (trava) | client_id indireta (trava) | recusa | histórico das metas e motivo | alto |
| `app_private.nutrition_requests` | Nutrição | quem fez o pedido | actor_id trava | client_id indireta (trava) | recusa | recibo técnico | médio |
| `app_private.nutrition_events` | Nutrição | quem fez o pedido | actor_id indireta (trava) | por outra tabela | recusa | registo técnico | médio |
| `app_private.nutrition_water_requests` | Nutrição | quem fez o pedido | actor_id trava | client_id indireta (trava) | recusa | recibo técnico | médio |
| `app_private.nutrition_water_events` | Nutrição | quem fez o pedido | actor_id indireta (trava) | por outra tabela | recusa | registo técnico | médio |
| `app_private.nutrition_document_requests` | Nutrição | quem fez o pedido | actor_id trava | client_id indireta (trava) | recusa | recibo técnico | médio |
| `app_private.nutrition_document_events` | Nutrição | quem fez o pedido | actor_id indireta (trava) | por outra tabela | recusa | registo técnico | médio |
| `app_private.nutrition_personal_target_requests` | Nutrição | aluno | actor_id resta | client_id resta | recusa | recibo com conta e ficha sem ligação própria | médio |
| `app_private.nutrition_personal_plan_versions` | Nutrição | aluno | personal_user_id trava | client_id trava | recusa | plano próprio completo | alto |
| `app_private.nutrition_personal_plan_entries` | Nutrição | aluno | personal_user_id indireta (trava) | client_id indireta (trava) | recusa | comentário privado | alto |
| `app_private.nutrition_plan_offers_v1` | Nutrição | aluno | recipient trava; actor trava | client_id indireta (trava) | recusa | entrega de um plano; o autor é o profissional | médio |
| `app_private.nutrition_plan_offer_cancellations_v1` | Nutrição | profissional | actor trava | por outra tabela | recusa | quem cancelou | médio |
| `app_private.nutrition_plan_offer_receipts_v1` | Nutrição | aluno | recipient indireta (trava) | client_id indireta (trava) | recusa | decisão do aluno | médio |
| `app_private.nutrition_offer_authority_invalidations_v2` | Nutrição | profissional | por outra tabela | por outra tabela | recusa | entrega sem efeito por perda de autoridade | baixo |
| `app_private.training_capabilities_v1` | Treino | membro da equipa | user_id indireta (cadeia) | — | — | permissões | baixo |
| `app_private.training_heads_v1` | Treino | aluno | por outra tabela | client_id trava | — | estado do plano de treino | médio |
| `app_private.training_versions_v1` | Treino | aluno | author_id trava | client_id indireta (trava) | recusa | conteúdo do plano; o autor é o profissional; repete a ficha dentro do JSON | alto |
| `app_private.training_publications_v1` | Treino | aluno | recipient_user_id trava; author_id trava | client_id indireta (trava) | recusa | a quem e por quem foi publicado | médio |
| `app_private.training_executions_v1` | Treino | aluno | student_user_id indireta (trava) | client_id indireta (trava) | recusa | treino feito; o JSON pode repetir a ficha | alto |
| `app_private.training_reviews_v1` | Treino | aluno | reviewer_id trava | client_id indireta (trava) | recusa | comentário do profissional | alto |
| `app_private.training_receipts_v1` | Treino | quem fez o pedido | actor_id trava | client_id indireta (trava) | recusa | recibo e resultado | médio |
| `app_private.recovery_days_v1` | Recuperação e partilhas | aluno | personal_user_id trava | client_id trava | — | sono, dor e bem-estar; dados de saúde | alto |
| `app_private.student_share_events_v1` | Recuperação e partilhas | aluno | recipient trava; actor trava | client_id trava | recusa | o que partilhou e com quem | alto |
| `app_private.consent_records` | Privacidade | aluno | actor_id resta | client_id trava | — | prova de consentimento | alto |
| `app_private.privacy_requests` | Privacidade | aluno | requested_by resta | client_id trava | — | fila antiga de pedidos | médio |
| `app_private.privacy_reviews` | Privacidade | aluno | actor_id resta | por outra tabela | — | tratamento dos pedidos antigos | médio |
| `app_private.privacy_cases_v1` | Privacidade | requerente | subject_id trava | — | — | fila nova de pedidos | médio |
| `app_private.privacy_case_events_v1` | Privacidade | requerente | actor_id trava | — | — | histórico do pedido; inclui o responsável | médio |
| `app_private.privacy_case_receipts_v1` | Privacidade | requerente | actor_id trava | — | — | recibo técnico | baixo |
| `app_private.retention_policies` | Privacidade | estabelecimento | updated_by resta | — | — | configuração antiga; quem alterou | baixo |
| `app_private.privacy_retention_proposals_v1` | Privacidade | estabelecimento | actor_id trava | — | — | propostas de prazos; quem propôs | baixo |
| `app_private.connect_threads_v1` | Comunicação e fotografias | aluno e profissional | student_id trava; staff_id trava | client_id trava | — | nome mostrado na conversa | alto |
| `app_private.connect_messages_v1` | Comunicação e fotografias | aluno e profissional | sender_id trava | por outra tabela | — | mensagens: há sempre dados de outra pessoa | alto |
| `app_private.checkins_v1` | Comunicação e fotografias | aluno | student_id trava; staff_id trava | client_id trava | — | respostas do aluno e comentário do profissional; nome do profissional | alto |
| `app_private.checkin_receipts_v1` | Comunicação e fotografias | quem fez o pedido | actor_id trava | por outra tabela | — | recibo técnico | baixo |
| `app_private.progress_photos_v1` | Comunicação e fotografias | aluno | owner_id cadeia | client_id cadeia | — | a fotografia está dentro da base e continua nas cópias de segurança | alto |
| `app_private.progress_receipts_v1` | Comunicação e fotografias | aluno | owner_id cadeia | por outra tabela | — | recibo técnico | baixo |
| `app_private.business_services_v1` | Comercial e finanças | estabelecimento | — | — | — | catálogo de serviços | nenhum |
| `app_private.business_agreements_v1` | Comercial e finanças | aluno | — | client_id trava | — | contrato; pode haver obrigação legal de guardar | alto |
| `app_private.business_receipts_v1` | Comercial e finanças | quem fez o pedido | actor_id trava | — | — | recibo técnico | baixo |
| `app_private.crm_leads_v1` | Comercial e finanças | pessoa interessada | — | por outra tabela | — | nome e contacto de quem pode nunca ter tido conta | alto |
| `app_private.crm_events_v1` | Comercial e finanças | pessoa interessada | actor_id trava | por outra tabela | — | histórico do contacto; quem o alterou | médio |
| `app_private.crm_receipts_v1` | Comercial e finanças | quem fez o pedido | actor_id trava | por outra tabela | — | recibo técnico | baixo |
| `app_private.finance_obligations_v1` | Comercial e finanças | aluno | — | por outra tabela | — | valor a pagar; pode haver obrigação legal de guardar | alto |
| `app_private.finance_entries_v1` | Comercial e finanças | aluno | actor_id trava | por outra tabela | — | pagamentos e motivo; pode haver obrigação legal de guardar | alto |
| `app_private.finance_receipts_v1` | Comercial e finanças | quem fez o pedido | actor_id trava | por outra tabela | — | recibo técnico | médio |

## Tabelas do repositório ainda não instaladas
Existem em ficheiros SQL de versões futuras da nutrição. Têm de passar para o mapa antes de serem instaladas.

| Tabela | Conteúdo a classificar |
|---|---|
| `app_private.nutrition_assisted_delivery_receipts` | recibo de entrega assistida; aluno e profissional |
| `app_private.nutrition_plan_snapshot_v2` | cópia do plano do aluno |
| `app_private.nutrition_plan_option_snapshot_v2` | opções do plano do aluno |
| `app_private.nutrition_plan_consumption_snapshot_v2` | consumo do aluno |
| `app_private.nutrition_food_snapshot_v2` | cópia de alimentos; confirmar se identifica o autor |
| `app_private.nutrition_recipe_snapshot_v2` | cópia de receitas; confirmar se identifica o autor |
| `app_private.nutrition_recipe_food_snapshot_v2` | ingredientes das receitas copiadas |
| `app_private.nutrition_snapshot_receipt_v2` | recibo técnico; quem fez o pedido |

## Depósitos fora destas tabelas
| Depósito | O que contém | Como se prova hoje | Risco |
|---|---|---|---|
| Auth do Supabase | contas, sessões, segundos fatores e registo de acessos | não provado; a eliminação da conta é um passo separado | alto |
| Cópias de segurança | tudo o que está acima, incluindo fotografias | não provado; falta prazo e regra para depois de um restauro | alto |
| Registos do servidor, do alojamento e do email | endereços IP, emails e pedidos | não inventariado | médio |
| Ficheiros exportados | dados descarregados pelo aluno ou pelo profissional | fora do controlo da aplicação; informar | médio |
| Browser do utilizador | sessão do Supabase com chaves de acesso, identificador e email, que fica depois de fechar o separador; última organização escolhida | lido no código e no comportamento por omissão da biblioteca; não ensaiado | médio |
| Texto livre e JSON | nomes de terceiros escritos em notas, mensagens, motivos ou planos | o inventário indica as colunas, não lê o conteúdo | alto |

## Decisões de segurança
- Uma conta pode ser aluno, profissional, membro de várias organizações, autor de registos de terceiros. O pedido tem âmbito explícito (organização/perfil/conta global) e identidade verificada. Nunca inferir titularidade de um registo apenas pelo vínculo atual. Desvincular conta não prova apagamento.
- Não estabelecer prazos, bases jurídicas ou exceções automaticamente. Responsável pelo tratamento e revisão jurídica aprovam por categoria a finalidade, período, retenção obrigatória, exceções e estratégia. Sem decisão documentada o caso fica bloqueado para execução, não para análise.
- Não introduzir um RPC de DELETE para o browser, não desativar triggers globalmente, não aceitar GUC ou parâmetro controlável por utilizador para contornar imutabilidade, não utilizar CASCADE indiscriminado, não criar contas tombstone automaticamente. Não usar service_role no frontend. Se uma mutação privilegiada futura for necessária, implementar autorização estreita, fixa por entidade e revisão independente; nunca aceitar SQL ou nomes de tabelas arbitrários.
## Sequência proposta para execução futura (não implementada)
1. Receber/reconciliar caso existente; verificar identidade, âmbito, estado, revisão e responsável. Separar fecho de acesso, resposta a pedido e efetivo tratamento de dados.
2. Gerar inventário estrutural da instalação exata e plano de dados por entidade. Investigar UUIDs sem FK, texto/JSON, referências indiretas, perfil reatribuído, autorias e entidades externas. Registar dependências desconhecidas e bloquear execução enquanto faltarem decisões.
3. Aprovar manifesto explícito e versionado com regras por entidade (apagar, anonimizar de forma demonstrável, reter restrito, ou não aplicável). Dupla revisão independente; sem nomes/valores pessoais em logs. Vincular aprovação à revisão do caso e ao fingerprint do esquema e plano.
4. Suspender escrita do sujeito no âmbito aprovado, revogar sessão/partilhas/tokens e testar JWT antigo; preservar acesso de terceiros. Verificar que não há mudanças de papel/vínculo/esquema entre plano e execução. A eliminação do utilizador Auth é um passo separado, apenas para encerramento global autorizado.
5. Executar alterações explícitas e transacionais no SQL, em ordem de dependências validada, com rollback por falha. Para Auth/storage/serviços externos, checkpoints idempotentes e evidência separada; não afirmar atomicidade entre serviços. Sem remoção de histórico de migrações.
6. Verificar ausência/retensão autorizada por categoria, isolamento, consistência de dados de terceiros e acessos revogados. Tratar falhas parciais como pendentes, nunca como concluídas. Responder ao caso só com resultado efetivo, exclusões e referência de evidência mínima.
7. Definir retenção de backups e revalidação em restauro isolado; impedir exposição de dados reintroduzidos antes de reabrir serviço. Não prometer apagar cópias já exportadas por terceiros. Rever logs, caches e fornecedores.
## Provas requeridas
- Teste de regressão v1 reproduz erro 23503 na remoção de conta do aluno/profissional em fixture após entrega, com rollback explícito.
- Teste de catálogo: 23 fontes, dependência direta/transitiva, identificador sem FK, triggers, uma tabela sintética desconhecida e preservação do ledger. Executado na bateria e na CI desde 17/12/2026. O mapa completo e o ensaio em memória têm teste próprio desde 26/12/2026.
- Codex: execução em Postgres local genuíno, dois estabelecimentos, conta com duplo papel, aluno re-vinculado, último owner, revogação de acesso e concorrência, falha e recuperação de serviço externo, backup/restauro. Medir cobertura e verificar a instalação real, não extrapolar fixture.
- Claude: rever matriz e plano, minimizar privilégios, validar risco de reidentificação, autoria de terceiros, condições de promoção e exceções.
- RN-03 permanece bloqueio de piloto real. Não há endpoint destrutivo nem alegação de conformidade.
