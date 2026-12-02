import { PersonalDashboardPage } from '../pages/personal-dashboard';
import {
  lazy,
  Suspense,
  useEffect,
  useRef,
  useState,
  useCallback,
} from 'react';
import { Profile } from '../pages/profile';
import { Administration } from '../pages/administration';
import { Catalog } from '../pages/catalog';
import { RequesterNewTicket } from '../pages/requester-new-ticket';
import { RequesterTickets } from '../pages/requester-tickets';
import { RequesterTicketDetail } from '../pages/requester-ticket-detail';
import { TechnicianTriage } from '../pages/technician-triage';
import { TicketOverview } from '../pages/ticket-overview';
import { TriageTicketPage } from '../pages/triage-ticket';
import type { PublicUser } from '@helpdesk/contracts';
import { App as DemoApp } from './app';
import { RealLogin } from '../pages/real-login';
import { Account } from '../pages/account';
import { AdminDashboard } from '../pages/admin-dashboard';
import { ChangePassword } from '../pages/change-password';
import { AuthError, authClient } from '../lib/auth-client';
import {
  authDestination,
  authenticatedHome,
  requesterTicketPage,
  technicianTriageQueue,
  technicianTicketPage,
  adminManagementTab,
  isProjectRequestPath,
} from '../navigation/auth-routes';

const ProjectRequests = lazy(() =>
  import('../pages/project-requests').then((m) => ({
    default: m.ProjectRequests,
  })),
);
export function AuthEntry() {
  const [path, setPath] = useState(window.location.hash),
    [user, setUser] = useState<PublicUser | null>(null),
    [loading, setLoading] = useState(true),
    [busy, setBusy] = useState(false),
    [notice, setNotice] = useState(''),
    [message, setMessage] = useState('');
  const [createdTicket, setCreatedTicket] = useState('');
  const [demoEnabled, setDemoEnabled] = useState(false);
  useEffect(() => {
    void authClient
      .demoEnabled()
      .then(setDemoEnabled)
      .catch(() => setDemoEnabled(false));
  }, []);
  const ticketPage =
    user?.role === 'REQUESTER' ? requesterTicketPage(path) : undefined;
  const assignedPage =
    user?.role === 'TECHNICIAN' ? technicianTicketPage(path) : undefined;
  const epoch = useRef(0);
  const profileExpired = useCallback(() => {
    epoch.current++;
    setUser(null);
    setMessage('Sessão expirada. Entre novamente.');
    window.location.hash = '#/login';
  }, []);
  useEffect(() => {
    const change = () => {
      const next = window.location.hash;
      if (path.startsWith('#/demo/') && !next.startsWith('#/demo/'))
        setLoading(true);
      setPath(next);
    };
    window.addEventListener('hashchange', change);
    return () => window.removeEventListener('hashchange', change);
  }, [path]);
  const demo = path.startsWith('#/demo/');
  useEffect(() => {
    if (demo) return;
    let active = true;
    const current = epoch.current;
    authClient
      .me()
      .then((value) => {
        if (active && current === epoch.current) {
          setUser(value);
          setMessage('');
        }
      })
      .catch((error) => {
        if (active && current === epoch.current) {
          setUser(null);
          if (!(error instanceof AuthError && error.status === 401))
            setMessage(
              'Não foi possível consultar a sessão. Confira a API e tente novamente.',
            );
        }
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, [demo]);
  useEffect(() => {
    if (demo || loading) return;
    document.title = user ? 'HelpDesk · Início' : 'HelpDesk · Acesso seguro';
    const destination = authDestination(user, path);
    if (path !== destination) window.location.replace(destination);
  }, [demo, loading, user, path]);
  useEffect(() => {
    if (!user || demo) return;
    let active = true;
    const check = () => {
      const current = epoch.current;
      if (document.visibilityState === 'visible')
        void authClient
          .me()
          .then((value) => {
            if (active && current === epoch.current) {
              setUser(value);
              setMessage('');
            }
          })
          .catch((error) => {
            if (!active || current !== epoch.current) return;
            if (!(error instanceof AuthError && error.status === 401)) {
              setMessage(
                'Não foi possível verificar a sessão. A API será consultada novamente.',
              );
              return;
            }
            setUser(null);
            setMessage(
              'Sessão expirada ou conta indisponível. Entre novamente.',
            );
            window.location.hash = '#/login';
          });
    };
    document.addEventListener('visibilitychange', check);
    const interval = window.setInterval(check, 60000);
    return () => {
      active = false;
      document.removeEventListener('visibilitychange', check);
      window.clearInterval(interval);
    };
  }, [user, demo]);
  async function logout() {
    if (busy) return;
    epoch.current++;
    setBusy(true);
    setMessage('');
    try {
      await authClient.logout();
      epoch.current++;
      setUser(null);
      window.location.hash = '#/login';
    } catch (e) {
      setMessage(
        e instanceof Error
          ? e.message
          : 'Não foi possível sair. Tente novamente.',
      );
    } finally {
      setBusy(false);
    }
  }
  if (demo) return <DemoApp />;
  if (loading)
    return (
      <main className="p-10" role="status">
        Consultando sessão segura…
      </main>
    );
  if (user && (user.mustChangePassword || path === '#/change-password'))
    return (
      <ChangePassword
        externalError={message}
        required={user.mustChangePassword}
        onSessionExpired={() => {
          epoch.current++;
          setUser(null);
          setMessage('Sessão expirada. Entre novamente para alterar a senha.');
          window.location.hash = '#/login';
        }}
        onLogout={() => {
          void logout();
        }}
        onChanged={() => {
          epoch.current++;
          setUser(null);
          setMessage(
            'Senha alterada e sessões encerradas. Entre com a nova senha.',
          );
          window.location.hash = '#/login';
        }}
      />
    );
  if (user)
    return (
      <Account
        key={user.id}
        user={user}
        logout={() => {
          void logout();
        }}
        busy={busy}
        error={message}
        demoEnabled={demoEnabled}
      >
        {['ADMIN', 'TECHNICIAN', 'REQUESTER'].includes(user.role) &&
        isProjectRequestPath(path) ? (
          <Suspense fallback={<p role="status">Preparando projetos…</p>}>
            <ProjectRequests
              key={user.id + ':' + (path.split('/')[3] ?? 'list')}
              user={user}
              demoEnabled={demoEnabled}
              id={path.split('/')[3]}
              onExpired={profileExpired}
            />
          </Suspense>
        ) : user.role === 'ADMIN' && path === '#/admin/painel' ? (
          <AdminDashboard user={user} onExpired={profileExpired} />
        ) : (user.role === 'REQUESTER' || user.role === 'TECHNICIAN') &&
          path === authenticatedHome(user) ? (
          <PersonalDashboardPage
            key={user.id}
            user={user}
            onExpired={profileExpired}
          />
        ) : (user.role === 'REQUESTER' && path === '#/requester/perfil') ||
          (user.role === 'TECHNICIAN' && path === '#/technician/perfil') ||
          (user.role === 'ADMIN' && path === '#/admin/perfil') ? (
          <fieldset disabled={demoEnabled} className="contents">
            <Profile
              initialUser={user}
              onExpired={profileExpired}
              onUpdated={(value, reauthenticate) => {
                epoch.current++;
                if (reauthenticate) {
                  setUser(null);
                  setMessage(
                    'E-mail atualizado e sessões encerradas. Entre com o novo e-mail.',
                  );
                  window.location.hash = '#/login';
                } else setUser(value);
              }}
            />
          </fieldset>
        ) : user.role === 'ADMIN' && adminManagementTab(path) ? (
          <fieldset disabled={demoEnabled} className="contents">
            <Administration
              user={user}
              path={path}
              onExpired={profileExpired}
            />
          </fieldset>
        ) : user.role === 'ADMIN' && path === '#/admin/catalogo' ? (
          <fieldset disabled={demoEnabled} className="contents">
            <Catalog user={user} onExpired={profileExpired} />
          </fieldset>
        ) : (user.role === 'ADMIN' && path === '#/admin/chamados') ||
          (user.role === 'TECHNICIAN' &&
            technicianTriageQueue(path) === 'ALL') ? (
          <TicketOverview
            user={user}
            demoEnabled={demoEnabled}
            admin={user.role === 'ADMIN'}
            onExpired={profileExpired}
          />
        ) : user.role === 'ADMIN' &&
          /^#\/admin\/chamado\/[a-f0-9-]{36}$/i.test(path) ? (
          <RequesterTicketDetail
            key={path}
            id={path.split('/').at(-1)!}
            user={user}
            onExpired={profileExpired}
          />
        ) : user.role === 'TECHNICIAN' && technicianTriageQueue(path) ? (
          <TechnicianTriage
            queue={technicianTriageQueue(path)!}
            onExpired={profileExpired}
          />
        ) : assignedPage?.page === 'triage' && assignedPage.id ? (
          <TriageTicketPage id={assignedPage.id} onExpired={profileExpired} />
        ) : assignedPage?.page === 'list' ? (
          <RequesterTickets technician={user} onExpired={profileExpired} />
        ) : assignedPage?.page === 'detail' && assignedPage.id ? (
          <RequesterTicketDetail
            key={assignedPage.id}
            technician
            id={assignedPage.id}
            user={user}
            onExpired={profileExpired}
          />
        ) : ticketPage?.page === 'new' ? (
          <RequesterNewTicket
            onExpired={profileExpired}
            onCreated={(id) => {
              setCreatedTicket(id);
              window.location.hash = '#/requester/chamado/' + id;
            }}
          />
        ) : ticketPage?.page === 'list' ? (
          <RequesterTickets onExpired={profileExpired} />
        ) : ticketPage?.page === 'detail' && ticketPage.id ? (
          <RequesterTicketDetail
            key={ticketPage.id}
            id={ticketPage.id}
            user={user}
            created={createdTicket === ticketPage.id}
            onExpired={profileExpired}
          />
        ) : undefined}
      </Account>
    );
  return (
    <RealLogin
      key={path}
      demoEnabled={demoEnabled}
      register={!demoEnabled && path === '#/register'}
      message={message}
      notice={notice}
      onRegistered={() => {
        setMessage('');
        setNotice('Conta de solicitante criada. Entre com seu e-mail e senha.');
        window.location.hash = '#/login';
      }}
      onLogin={(value) => {
        epoch.current++;
        setUser(value);
        setMessage('');
        setNotice('');
        window.location.hash = value.mustChangePassword
          ? '#/change-password'
          : authenticatedHome(value);
      }}
    />
  );
}
