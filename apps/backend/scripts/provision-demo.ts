import { randomBytes, randomUUID } from 'node:crypto';
import { loadEnvironment } from '../src/config/env.js';
import { createDatabase } from '../src/database/client.js';
import { hashPassword } from '../src/modules/auth/password.js';
import { AuthRepository } from '../src/modules/auth/auth.repository.js';
import { TicketService } from '../src/modules/tickets/ticket.service.js';
import { prismaTicketRepository } from '../src/modules/tickets/prisma-ticket.repository.js';
import { ProjectService } from '../src/modules/projects/project.service.js';
import { ProjectRepository } from '../src/modules/projects/project.repository.js';
import { TicketApiService } from '../src/modules/tickets/ticket-api.service.js';
import { TicketApiRepository } from '../src/modules/tickets/ticket-api.repository.js';
import { ConversationService } from '../src/modules/tickets/conversation.service.js';
import { ConversationRepository } from '../src/modules/tickets/conversation.repository.js';
import { ProjectWorkflowService } from '../src/modules/projects/project-workflow.service.js';
import { ProjectWorkflowRepository } from '../src/modules/projects/project-workflow.repository.js';
import { LifecycleService } from '../src/modules/tickets/lifecycle.service.js';
import { LifecycleRepository } from '../src/modules/tickets/lifecycle.repository.js';
import { initialProjectForm } from '../src/modules/projects/project-form-reference.js';
import { ProjectConversationService } from '../src/modules/projects/project-conversation.service.js';
import { ProjectConversationRepository } from '../src/modules/projects/project-conversation.repository.js';
import type { Identity } from '../src/modules/auth/auth.service.js';
import { ApplicationError } from '../src/shared/errors.js';

async function run() {
  const env = loadEnvironment();
  if (
    process.argv.length !== 4 ||
    process.argv[2] !== '--confirm' ||
    process.argv[3] !== 'helpdesk_demo' ||
    env.DEMO_MODE !== 'true'
  )
    throw new Error(
      'Provisionamento recusado: use --confirm helpdesk_demo e DEMO_MODE=true.',
    );
  const url = new URL(env.DIRECT_DATABASE_URL ?? '');
  if (
    !['postgres:', 'postgresql:'].includes(url.protocol) ||
    decodeURIComponent(url.pathname) !== '/helpdesk_demo' ||
    url.searchParams.has('schema')
  )
    throw new Error(
      'Provisionamento recusado: URL direta deve apontar para helpdesk_demo/public.',
    );
  const db = createDatabase(env.DIRECT_DATABASE_URL!);
  try {
    const [target] = await db.$queryRaw<
      { database: string; schema: string }[]
    >`SELECT current_database() AS database, current_schema() AS schema`;
    if (target?.database !== 'helpdesk_demo' || target.schema !== 'public')
      throw new Error('Destino demonstrativo não confirmado.');
    if (await db.user.count())
      throw new Error(
        'Provisionamento recusado: já existem usuários; nenhuma conta será substituída.',
      );
    const passwordHash = await hashPassword(
      randomBytes(40).toString('base64url'),
    );
    const schedule = await db.workSchedule.create({
      data: {
        name: 'Expediente fictício',
        versions: {
          create: {
            version: 1,
            timezone: 'America/Sao_Paulo',
            weekly: Array.from({ length: 5 }, (_, day) => ({
              day: day + 1,
              startMinute: 540,
              endMinute: 1080,
            })),
            exceptions: [],
          },
        },
      },
    });
    await db.organizationSettings.create({
      data: { id: 'organization', workScheduleId: schedule.id },
    });
    const company = await db.company.create({
      data: {
        name: 'Empresa Exemplo',
        description: 'Organização fictícia para demonstração.',
        workScheduleId: schedule.id,
      },
    });
    const department = await db.department.create({
      data: { companyId: company.id, name: 'Tecnologia' },
    });
    const identities = [
      {
        id: env.DEMO_REQUESTER_ID!,
        role: 'REQUESTER' as const,
        name: 'Solicitante Exemplo',
        email: 'solicitante@helpdesk.invalid',
      },
      {
        id: env.DEMO_TECHNICIAN_ID!,
        role: 'TECHNICIAN' as const,
        name: 'Técnico Exemplo',
        email: 'tecnico@helpdesk.invalid',
      },
      {
        id: env.DEMO_ADMIN_ID!,
        role: 'ADMIN' as const,
        name: 'Administrador Exemplo',
        email: 'admin@helpdesk.invalid',
      },
    ];
    const repo = new AuthRepository(db);
    const actors: Identity[] = [];
    for (const item of identities) {
      await db.user.create({
        data: {
          ...item,
          passwordHash,
          companyId: company.id,
          departmentId: department.id,
          workScheduleId: schedule.id,
        },
      });
      const sessionId = randomUUID();
      await repo.createSession(
        item.id,
        passwordHash,
        item.email,
        sessionId,
        randomBytes(32).toString('hex'),
        new Date(Date.now() + 3600000),
      );
      actors.push({ sessionId, user: { ...item, mustChangePassword: false } });
    }
    const category = await db.serviceCategory.create({
      data: {
        name: 'Suporte ao trabalho',
        description: 'Solicitações fictícias de tecnologia.',
      },
    });
    const service = await db.service.create({
      data: {
        categoryId: category.id,
        name: 'Ajuda com estação de trabalho',
        description: 'Atendimento de equipamentos fictícios.',
        forms: { create: { version: 1 } },
      },
    });
    for (const [priority, targetMinutes] of [
      ['LOW', 2400],
      ['MEDIUM', 960],
      ['HIGH', 480],
    ] as const) {
      const policy = await db.slaPolicyVersion.findUnique({
        where: { priority_version: { priority, version: 1 } },
      });
      if (!policy || policy.targetMinutes !== targetMinutes)
        throw new Error('Política SLA inicial inesperada.');
    }
    const tickets = new TicketService(prismaTicketRepository(db));
    console.log('Cadastros, catálogo e políticas fictícias preparados.');
    const opened = [];
    for (const [subject, description] of [
      [
        'Acesso ao ambiente de exemplo',
        'Solicitação fictícia para apresentar o fluxo de abertura.',
      ],
      [
        'Configuração de estação fictícia',
        'Atendimento fictício para a equipe técnica.',
      ],
      [
        'Orientação de uso do catálogo',
        'Exemplo de dúvida resolvida pela equipe.',
      ],
    ])
      opened.push(
        await tickets.open(env.DEMO_REQUESTER_ID!, {
          serviceId: service.id,
          subject,
          description,
          answers: {},
        }),
      );
    console.log('Chamados fictícios abertos.');
    const ticketApi = new TicketApiService(new TicketApiRepository(db));
    const conversation = new ConversationService(
      new ConversationRepository(db),
    );
    for (const ticket of opened.slice(1)) {
      await ticketApi.classify(actors[1]!, ticket.id, {
        priority: 'MEDIUM',
        expectedPriority: null,
      });
      await ticketApi.assign(actors[2]!, ticket.id, {
        technicianId: env.DEMO_TECHNICIAN_ID,
        expectedPriority: 'MEDIUM',
      });
      await ticketApi.start(actors[1]!, ticket.id, {});
      await conversation.comment(actors[1]!, ticket.id, {
        content:
          'Atendimento fictício iniciado. Vamos verificar a solicitação.',
        attachmentIds: [],
      });
    }
    await conversation.comment(actors[0]!, opened[1]!.id, {
      content: 'Obrigado. Estou acompanhando o atendimento de exemplo.',
      attachmentIds: [],
    });
    await conversation.solve(actors[1]!, opened[2]!.id, {
      description: 'Orientação fictícia concluída para demonstrar a solução.',
      attachmentIds: [],
    });
    await new LifecycleService(new LifecycleRepository(db)).transition(
      actors[2]!,
      opened[2]!.id,
      'close',
      {},
    );
    const projects = new ProjectService(new ProjectRepository(db));
    const projectCategory = await db.projectCategory.create({
      data: {
        referenceKey: 'software',
        name: 'Desenvolvimento de software',
        description: 'Projetos fictícios de aplicações.',
        versions: {
          create: {
            version: 1,
            definition: initialProjectForm('software'),
            actorId: env.DEMO_ADMIN_ID!,
            createdAt: new Date(),
          },
        },
      },
      include: { versions: true },
    });
    const projectForm = {
      categoryId: projectCategory.id,
      versionId: projectCategory.versions[0]!.id,
      answers: {
        objective: 'Organizar informações de uma organização fictícia.',
        need: 'Apresentar o fluxo de solicitação de projetos.',
      },
    };
    await projects.create(actors[0]!, {
      title: 'Inventário fictício',
      objective: 'Organizar o inventário de uma empresa fictícia.',
      need: 'Demonstrar uma solicitação aguardando análise.',
      clientOperationId: randomUUID(),
      form: {
        ...projectForm,
        answers: {
          objective: 'Organizar o inventário de uma empresa fictícia.',
          need: 'Demonstrar uma solicitação aguardando análise.',
        },
      },
    });
    const project = await projects.create(actors[0]!, {
      title: 'Portal interno fictício',
      objective: 'Organizar informações de uma organização fictícia.',
      need: 'Apresentar o fluxo de solicitação de projetos.',
      clientOperationId: randomUUID(),
      form: projectForm,
    });
    const workflow = new ProjectWorkflowService(
      new ProjectWorkflowRepository(db),
    );
    const current = await workflow.read(actors[2]!, project.id, {});
    await workflow.write(
      actors[2]!,
      project.id,
      'assignment',
      {
        expectedRevision: current.revision,
        clientOperationId: randomUUID(),
        technicianId: env.DEMO_TECHNICIAN_ID,
        reason: 'Planejamento de demonstração.',
      },
      {},
    );
    const assigned = await workflow.read(actors[1]!, project.id, {});
    await workflow.write(
      actors[1]!,
      project.id,
      'draft',
      {
        expectedRevision: assigned.revision,
        clientOperationId: randomUUID(),
        definition: {
          stages: [
            {
              title: 'Preparação',
              description: 'Etapa fictícia de planejamento.',
              order: 1,
              activities: [
                {
                  title: 'Levantar necessidades',
                  description: 'Atividade fictícia.',
                  order: 1,
                },
              ],
            },
          ],
        },
      },
      {},
    );
    const drafted = await workflow.read(actors[1]!, project.id, {});
    await workflow.write(
      actors[1]!,
      project.id,
      'publish',
      {
        expectedRevision: drafted.revision,
        clientOperationId: randomUUID(),
        reason: 'Plano fictício publicado.',
      },
      {},
    );
    const projectConversation = new ProjectConversationService(
      new ProjectConversationRepository(db),
    );
    await projectConversation.send(actors[0]!, project.id, {
      content: 'Solicitação fictícia registrada para acompanhamento.',
      attachmentIds: [],
      clientMessageId: randomUUID(),
    });
    await projectConversation.send(actors[1]!, project.id, {
      content: 'Plano de exemplo publicado para revisão.',
      attachmentIds: [],
      clientMessageId: randomUUID(),
    });
    for (const actor of actors)
      await repo.revokeSession(actor.sessionId, new Date());
    console.log(
      'Dados demonstrativos fictícios provisionados no banco confirmado.',
    );
  } finally {
    await db.$disconnect();
  }
}
void run().catch((error: unknown) => {
  console.error(
    error instanceof ApplicationError
      ? `Provisionamento interrompido: ${error.code}: ${error.message}`
      : `Provisionamento interrompido: ${typeof error === 'object' && error !== null && 'code' in error ? String(error.code) : 'erro não classificado'}${typeof error === 'object' && error !== null && 'meta' in error && typeof error.meta === 'object' && error.meta !== null && 'target' in error.meta ? ' (' + String(error.meta.target) + ')' : ''}. Verifique o banco demonstrativo antes de tentar novamente.`,
  );
  process.exitCode = 1;
});
