import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { Navigate, Route, Routes } from 'react-router-dom';
import { getToken } from './lib/api';
import { Layout } from './components/Layout';
import { LoginPage } from './pages/Login';
import { LiveMapPage } from './pages/LiveMap';
import { VerificationPage } from './pages/Verification';
import { IncidentsPage } from './pages/Incidents';
import { ConfigPage } from './pages/Config';
import { AuditPage } from './pages/Audit';

const queryClient = new QueryClient({
  defaultOptions: {
    queries: {
      staleTime: 5_000,
      retry: 1,
      refetchOnWindowFocus: false,
    },
  },
});

function RequireAuth({ children }: { children: React.ReactNode }) {
  if (!getToken()) return <Navigate to="/login" replace />;
  return <>{children}</>;
}

export function App() {
  return (
    <QueryClientProvider client={queryClient}>
      <Routes>
        <Route
          path="/login"
          element={getToken() ? <Navigate to="/" replace /> : <LoginPage />}
        />
        <Route
          path="/"
          element={
            <RequireAuth>
              <Layout />
            </RequireAuth>
          }
        >
          <Route index element={<LiveMapPage />} />
          <Route path="verification" element={<VerificationPage />} />
          <Route path="incidents" element={<IncidentsPage />} />
          <Route path="config" element={<ConfigPage />} />
          <Route path="audit" element={<AuditPage />} />
        </Route>
        <Route path="*" element={<Navigate to="/" replace />} />
      </Routes>
    </QueryClientProvider>
  );
}
