# Implantação demonstrativa — Vercel e Neon

Este guia descreve a implantação pretendida. A versão local continua usando Docker, `server.ts` e arquivos privados em `.local`. Não publique a URL no README antes de validar a aplicação online.

## Arquitetura e configurações

- Um projeto Vercel ligado ao repositório, com **Root Directory na raiz** do monorepositório, Node.js **24.x**, framework Vite, build e saída definidos em `vercel.json`. O build prepara contratos e Prisma Client antes de gerar `apps/frontend/dist`. `/api/*` vai para a função Express em `api/index.ts`; os demais recursos são estáticos. Frontend e API usam a mesma origem.
- Um projeto Neon Free exclusivo da demonstração, com banco chamado **`helpdesk_demo`**. A aplicação usa a conexão pooled em `DATABASE_URL`. Migrations e procedimentos usam a conexão direta em `DIRECT_DATABASE_URL`, somente no terminal operador. Nunca a configure no runtime Vercel.
- Um Vercel Blob store **privado**, conectado somente ao projeto demonstrativo. No projeto Vercel, abra **Storage → Create Database → Blob → Continue → Private**; ao criar no projeto, a Vercel acrescenta `BLOB_READ_WRITE_TOKEN` aos ambientes selecionados. O backend continua autorizando cada download; não use URLs públicas de Blob.
- Antes de criar qualquer recurso, procure projetos e stores HelpDesk já existentes nos painéis Vercel e Neon. Verifique plano Hobby/Free e região próxima entre função e banco.

## Variáveis

| Ambiente                               | Variáveis                                                                                                                                                                                                                                                                                                                                                                                                                                             |
| -------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Vercel, servidor                       | `DATABASE_URL` (pooled), `AUTH_JWT_SECRET`, `AUTH_CSRF_SECRET`, `AUTH_ORIGINS` (origem HTTPS estável), `AUTH_COOKIE_SECURE=true`, `AUTH_ALLOW_LOCAL_HTTP=false`, `DEMO_MODE=true`, `DEMO_REQUESTER_ID`, `DEMO_TECHNICIAN_ID`, `DEMO_ADMIN_ID`, `DEMO_SESSION_SECONDS=7200`, `ATTACHMENT_STORAGE=blob`, `BLOB_READ_WRITE_TOKEN`, `ATTACHMENT_MAX_BYTES=3145728`, `ATTACHMENT_MAX_COUNT`, `DEMO_DAILY_LIMIT_SCALE=1`, `DEMO_STORAGE_MAX_BYTES=52428800` |
| Vercel, build do frontend              | `VITE_CONVERSATION_MODE=poll`, `VITE_CONVERSATION_POLL_MS=15000`                                                                                                                                                                                                                                                                                                                                                                                      |
| Terminal de migrations/provisionamento | `DIRECT_DATABASE_URL` (direta), variáveis `DEMO_*` e `ATTACHMENT_MAX_BYTES=3145728`; `DATABASE_URL` só se algum comando local adicional precisar da conexão da aplicação                                                                                                                                                                                                                                                                              |
| Local comum                            | Variáveis existentes de `.env`, `ATTACHMENT_STORAGE=local`, `DEMO_MODE=false`, `VITE_CONVERSATION_MODE=sse`; Docker usa `POSTGRES_*`                                                                                                                                                                                                                                                                                                                  |

IDs fixos das três identidades fictícias: solicitante `de000000-0000-4000-8000-000000000001`, técnico `de000000-0000-4000-8000-000000000002`, administrador `de000000-0000-4000-8000-000000000003`. Esses IDs não são credenciais. Gere duas chaves `AUTH_*_SECRET` independentes e fortes diretamente no gerenciador seguro de variáveis; não as envie por chat ou Git. `VERCEL_URL` é acrescentada pelo runtime às origens para permitir testar cada preview com HTTPS.

## Migrations e provisionamento

1. Confirme no painel Neon que as URLs pooled e direta apontam **somente** para `helpdesk_demo` e que não há dados reais. Faça um backup ou snapshot manual antes de alterar um banco existente.
2. Em terminal autenticado e protegido, defina `DIRECT_DATABASE_URL` sem imprimir seu valor. Execute `npm ci` e `npm run prepare:core --workspace @helpdesk/backend`.
3. Dentro de `apps/backend`, execute `npx prisma migrate status` e, somente após conferir o destino mostrado, `npx prisma migrate deploy`. As funções Vercel não aplicam migrations na inicialização.
4. Com `DEMO_MODE=true`, os três IDs acima e `ATTACHMENT_MAX_BYTES=3145728`, execute, dentro de `apps/backend`, `npx tsx scripts/provision-demo.ts --confirm helpdesk_demo`. O script verifica nome e schema do banco e recusa usuários preexistentes. Senhas aleatórias não são exibidas e o acesso público usa a rota de sessão demonstrativa.
5. Confira usuários, chamados, projetos, planos e indicadores antes de liberar acesso. O provisionamento não roda no deploy.

## Restauração manual

Isto remove **todo o schema `public` de `helpdesk_demo`**. Planeje uma janela de manutenção, confirme o backup e interrompa acessos antes da operação. O script recusa outro nome de banco, outro schema, contas inesperadas e ausência da confirmação literal.

1. Configure `DIRECT_DATABASE_URL` para a conexão direta de `helpdesk_demo` e as mesmas variáveis `DEMO_*`; confira o destino.
2. Em `apps/backend`, execute `npx tsx scripts/restore-demo.ts --confirm restore:helpdesk_demo`.
3. Confira que o script terminou com sucesso. Execute `npx prisma migrate deploy` e depois o comando de provisionamento acima, **separadamente**.
4. Confira novamente dados, anexos e acesso dos três perfis. A restauração do banco não apaga automaticamente objetos do Blob; reconcile ou substitua o store privado sob procedimento próprio para evitar órfãos. Não há restauração agendada nesta versão.

## Restrições e validação

As opções de acesso demonstrativo só aparecem quando a API informa `DEMO_MODE=true`. A rota exige CSRF e emite cookies HttpOnly; as sessões demonstrativas expiram em até duas horas, inclusive após renovação. Cadastro público, alteração de credenciais demonstrativas, escrita administrativa, aposentadoria/cancelamento de recursos e alterações de catálogos, jornadas e SLA são bloqueados no backend. O administrador pode consultar a configuração. Os dados são compartilhados: visitantes com o mesmo perfil podem ver alterações e anexos autorizados de outros visitantes. A interface pede exclusivamente dados fictícios.

Há cotas diárias por sessão e globais em PostgreSQL para chamados, projetos, mensagens, anexos e outras ações, além de limites totais até a restauração. Uploads são limitados a PNG, JPEG e TXT, 3 MB por requisição no modo demonstração, com reserva conservadora de 3 MB por tentativa de anexo dentro da cota global de 50 MB até a restauração. O banco de cotas deve estar migrado antes de habilitar `DEMO_MODE`. A conversa hospedada usa polling de 15 segundos somente com a aba visível, com atraso progressivo em falhas; localmente permanece SSE.

Valide em preview: `GET /api/health`, seleção dos três perfis, CSRF, criação e acompanhamento de chamado, triagem e atendimento, projetos e planos, dashboards, limites e bloqueios de escrita, upload/download autorizado, persistência e navegação móvel. Verifique a função após inatividade do Neon e o consumo nos painéis Hobby/Free. Builds e testes locais não substituem essa validação. Só após ela configure o domínio estável, publique a URL no README e solicite a atualização do campo Website do GitHub.

**Limitações conhecidas:** dados compartilhados podem mudar; conversas hospedadas podem atrasar até o próximo polling; a cota de armazenamento é conservadora e só volta após restauração; órfãos do Blob requerem reconciliação manual; as funções e Neon Free podem ter inicialização a frio e indisponibilidade ao atingir cotas. Nenhum serviço pago é necessário para a configuração proposta.

O audit de dependências de dezembro de 2026 ainda sinaliza três alertas altos na cadeia `prisma` → `@prisma/config` → `effect` (`effect` até 3.22.0). O [aviso de segurança](https://github.com/advisories/GHSA-7589-6fvf-x4pw) descreve ReDoS na compilação de `Schema.TemplateLiteral`; a aplicação não encaminha entradas HTTP para essa API. O Prisma CLI é usado em build e migrations, não nas rotas do HelpDesk. A correção automática sugerida pelo audit exige voltar para Prisma 6.12.0, incompatível com a configuração atual; reavalie uma versão corrigida compatível antes da publicação. O alerta crítico transitivo de `cross-spawn` foi resolvido no lockfile com 7.1.2.
