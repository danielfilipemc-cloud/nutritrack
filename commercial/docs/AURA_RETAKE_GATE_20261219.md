# Retoma AURA — gate de validação de 19/12/2026
PR #146 mantém e0247a9 (draft, não merged). Ramo isolado feat/aura-rn-lifecycle-review-20261217, sem integração ou publicação.
## Evidência
- CI #1054 (50090898597): 474/474, Windows 7/7 e browser existentes aprovados.
- CI #1067 (50100643487): 474/475, RN-04 aprovado; Windows/browser aprovados.
- CI #1068 (50102114321): 475/476, RN-03 e RN-04 aprovados; Windows/browser aprovados.
- Única falha nas duas últimas: nutrition-personal-release.test.ts, verificação de SHA256 da evidência histórica personal-nutrition-browser-evidence.json. Interface alterada, evidência desatualizada; NÃO reescrever hash nem suprimir teste para obter CI verde. Repetir runner local genuíno no código exato e produzir evidência sanitizada. Identificar todos os ficheiros divergentes, rever percurso com snapshots congelados, manter evidências históricas. Não assumir que esta falha é apenas cosmética: os testes existentes não cobrem a nova UI ligada ao Auth real.
- RN-10: candidata ordena entregas por created_at DESC, id DESC, cursor UUID resolvido no escopo do autor/organização/aluno; índice composto, sem acesso a recibos. SQL lifecycle blob b5562d63908d9003239314493b314b59b22e25aa; manifesto de ensaios atualizado. Testes preparados para múltiplas páginas, cursor inválido/estranho, ordenação e duplicados; CI ainda não executada no momento da escrita.
## Codex — ordem de trabalho
1. Confirmar HEAD, alterações locais e divergência; não sobrepor trabalho nem promover os overlays automaticamente. Rever CI mais recente e executar suite local.
2. Repetir evidência real anterior e estender ensaio descartável a GoTrue/PostgREST, MFA, factor_id, vínculo, sessão revogada, primeiro plano, reentrega, receita congelada, alteração privada, cancelamento e aviso de retirada. Usar versão e flags locais autorizadas, nunca cloud. Guardar hashes apenas do código efetivamente executado.
3. RN-08/RN-09: testes concorrentes em duas ligações PostgreSQL, revogação/aceitação, reentrega/idempotência, escopo de locks e deadlocks. Não reduzir locks sem evidência; comparar casos de revogação via RPC e trusted operations. RN-11: avaliar sessão diária vs MFA recente com política existente, sem reduzir guardas por conveniência.
4. RN-03: executar inventário local e classificar entidades, incluindo referências sem FK e sistemas externos; não implementar execução destrutiva sem regras aprovadas e revisão independente. 
5. Integrar interfaces nas rotas apenas após validação dos contratos, guards e estados de pedido incerto; repetir browser/ACL. Claude audita o delta depois de estabilizado.
## Gate
Nenhum merge, deploy, dados reais, alterações cloud, despesa ou relaxamento dos testes de integridade. Não iniciar contacto comercial. RN-03 continua bloqueio a piloto real; revisão jurídica/operacional pendente. Auditoria de dependências continua não executada.
