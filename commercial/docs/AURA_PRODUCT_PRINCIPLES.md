# AURA — princípios de produto e aceitação

Decisão do responsável em 08-12-2026: complexidade no motor, simplicidade na plataforma. AURA Nutrition é a identidade futura do módulo nativo, preservando o NutriTrack pessoal, dados e contratos.

## Três níveis
Aluno: Hoje, Treino, Nutrição, Evolução, Perfil. Um fluxo por tarefa, linguagem comum, próximo passo explícito, mobile first. Mostrar a origem e a impossibilidade de avaliação; não confundir ausência com zero. Não impor ângulos, coordenadas, modelos ou dashboards.
Profissional: fila de acompanhamento acionável, observações com origem, filtros e detalhe técnico recolhido por defeito. Validar/rejeitar, acrescentar contexto, preservar histórico e autoria. Competências nutricionais e de treino independentes.
Motor: modelos, regras, contratos, evidência, permissões e incerteza; componentes isolados. Nada de pontuação arbitrária, diagnóstico ou prescrição automática. Nenhuma confirmação de segurança inferida de vídeo.

## Gate de aceitação por incremento
- Tarefa principal realizável sem abrir a área técnica; erro e próxima ação entendíveis.
- Mobile 320/360/390px sem scroll horizontal global, teclado, leitor de ecrã, contraste AA, alvos interativos adequados.
- Testar com alunos e profissionais que não conhecem a implementação; medir conclusão sem ajuda, erros e compreensão, incluindo incerteza. Definir objetivos com resultados de piloto, não declarar UX validada por screenshots.
- Um sistema visual e navegação coerente; white label não elimina contraste nem avisos relevantes.
- Reutilizar plano/aluno/série/versionamento/recibos existentes, não criar outra conta. Registos privados só partilhados mediante ação e autorização explícitas.
- Custo adicional alvo 0 EUR; nenhuma API paga, upload automático ou fallback pago.

## Motor híbrido
Pose (MediaPipe, avaliar ViTPose) + equipamento (começar por baseline local, avaliar RF-DETR e rastreador; detector independente de identidade). Relógio e coordenadas comuns, origem/modelo/versão associados aos resultados. Não tratar a mão como centro da barra. Detetor de discos não identifica automaticamente massa. Escala física exige referência conhecida no plano, câmara fixa, validação de perspetiva e incerteza; VBT em m/s só após validação com referência independente. Até lá, pixels no laboratório, não no ecrã do aluno.

Dados de treino de modelos: obter consentimento/licença expressa, não usar vídeos de clientes por defeito. Dataset com diversidade de discos, ginásios, luz, oclusão, ângulos, negativos; separar treino/validação/teste por pessoa, sessão e local; holdout de ginásio. Anotações manuais ou assistidas localmente; revisão humana de casos ambíguos. Comparar baseline vs RF-DETR Small, métricas AP/recall, erro de centro, perda de track, troca de identidade, velocidade de inferência e erro temporal. Pesos e licenças de código/modelo/dados verificados separadamente. Treino CUDA local só depois do ambiente e dos dados estarem prontos.

## Estado desta alteração
Contrato experimental de equipamento e fusão por timestamp, amostra sintética, apresentação progressiva no laboratório. Não há modelo treinado, validação real, persistência de treino nem integração comercial. O PR #95 anterior teve browser aprovado, validação 289/290, falha no hash da evidência de Auth real após alterar UI de Nutrition. Repostos os dois blobs originais; NÃO alterar hashes de evidência sem reexecutar a prova. AURA Nutrition continua decisão de naming; realizar rebranding após ensaio Auth local real. CI novo pendente.
