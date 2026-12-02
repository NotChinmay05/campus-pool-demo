import { useEffect, useState } from 'react';
import { NavLink, Outlet, useNavigate } from 'react-router-dom';
import { clearSession, getAdmin } from '../lib/api';
import { closeSocket, getSocket } from '../lib/socket';
import { cx } from './ui';

const links = [
  { to: '/', label: 'Live map', end: true },
  { to: '/verification', label: 'Verification' },
  { to: '/incidents', label: 'Incidents & SOS' },
  { to: '/config', label: 'Config', roles: ['SUPER_ADMIN'] },
  { to: '/audit', label: 'Audit log', roles: ['SUPER_ADMIN', 'SUPPORT_AGENT'] },
];

export function Layout() {
  const admin = getAdmin();
  const navigate = useNavigate();
  const [connected, setConnected] = useState(false);

  useEffect(() => {
    const socket = getSocket();
    const onConnect = () => setConnected(true);
    const onDisconnect = () => setConnected(false);
    socket.on('connect', onConnect);
    socket.on('disconnect', onDisconnect);
    setConnected(socket.connected);
    return () => {
      socket.off('connect', onConnect);
      socket.off('disconnect', onDisconnect);
    };
  }, []);

  const logout = () => {
    closeSocket();
    clearSession();
    navigate('/login', { replace: true });
  };

  const visible = links.filter((link) => !link.roles || (admin && link.roles.includes(admin.role)));

  return (
    <div className="min-h-screen bg-slate-50">
      <header className="border-b border-slate-200 bg-white">
        <div className="mx-auto flex max-w-7xl items-center justify-between gap-4 px-4 py-3">
          <div className="flex items-center gap-3">
            <div className="flex h-9 w-9 items-center justify-center rounded-lg bg-brand-600 text-sm font-bold text-white">
              CP
            </div>
            <div>
              <p className="text-sm font-semibold text-slate-800">Campus Pool Admin</p>
              <p className="text-xs text-slate-500">Safety &amp; operations console</p>
            </div>
          </div>
          <div className="flex items-center gap-3">
            <span
              className={cx(
                'inline-flex items-center gap-1.5 rounded-full px-2.5 py-1 text-xs font-medium',
                connected ? 'bg-emerald-50 text-emerald-700' : 'bg-amber-50 text-amber-700',
              )}
            >
              <span className={cx('h-1.5 w-1.5 rounded-full', connected ? 'bg-emerald-500' : 'bg-amber-500')} />
              {connected ? 'Live' : 'Reconnecting'}
            </span>
            <div className="hidden text-right sm:block">
              <p className="text-xs font-medium text-slate-700">{admin?.name}</p>
              <p className="text-[11px] text-slate-400">{admin?.role.replaceAll('_', ' ')}</p>
            </div>
            <button
              onClick={logout}
              className="rounded-lg border border-slate-300 px-3 py-1.5 text-xs font-medium text-slate-600 hover:bg-slate-50"
            >
              Sign out
            </button>
          </div>
        </div>
      </header>
      <div className="mx-auto flex max-w-7xl flex-col gap-4 px-4 py-5 md:flex-row">
        <nav className="flex shrink-0 gap-1 overflow-x-auto md:w-52 md:flex-col">
          {visible.map((link) => (
            <NavLink
              key={link.to}
              to={link.to}
              end={link.end}
              className={({ isActive }) =>
                cx(
                  'whitespace-nowrap rounded-lg px-3 py-2 text-sm font-medium transition',
                  isActive ? 'bg-brand-600 text-white' : 'text-slate-600 hover:bg-slate-100',
                )
              }
            >
              {link.label}
            </NavLink>
          ))}
        </nav>
        <main className="min-w-0 flex-1">
          <Outlet />
        </main>
      </div>
    </div>
  );
}
