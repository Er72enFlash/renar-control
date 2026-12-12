import { StrictMode, lazy, Suspense } from 'react';
import { createRoot } from 'react-dom/client';
import { QueryClientProvider } from '@tanstack/react-query';
import { Route, Switch } from 'wouter';
import './styles/app.css';
import { queryClient } from './lib/api';
import { I18nProvider } from './i18n';
import { PrefsProvider } from './lib/prefs';
import { ToastProvider } from './components/ui';
import { Shell } from './components/Shell';
import Today from './pages/Today';
const Automations = lazy(() => import('./pages/Automations'));
import Placeholder from './pages/Placeholder';

const ScenarioDetail = lazy(() => import('./pages/ScenarioDetail'));
const Settings = lazy(() => import('./pages/Settings'));
const Leads = lazy(() => import('./pages/Leads'));
const LeadDetail = lazy(() => import('./pages/LeadDetail'));
const Website = lazy(() => import('./pages/Website'));
const Clients = lazy(() => import('./pages/Clients'));
const Content = lazy(() => import('./pages/Content'));
const ClientDetail = lazy(() => import('./pages/ClientDetail'));
const ProjectDetail = lazy(() => import('./pages/ProjectDetail'));
const Quotes = lazy(() => import('./pages/Quotes'));
const QuoteDetail = lazy(() => import('./pages/QuoteDetail'));
const Payments = lazy(() => import('./pages/Payments'));
const Reports = lazy(() => import('./pages/Reports'));
const Inbox = lazy(() => import('./pages/Inbox'));

function App() {
  return (
    <Shell>
      <Suspense fallback={null}>
        <Switch>
          <Route path="/" component={Today} />
          <Route path="/automations" component={Automations} />
          <Route path="/automations/:id">{(p) => <ScenarioDetail id={p.id} />}</Route>
          <Route path="/settings" component={Settings} />
          <Route path="/leads" component={Leads} />
          <Route path="/leads/:id">{(p) => <LeadDetail key={p.id} id={p.id} />}</Route>
          <Route path="/clients" component={Clients} />
          <Route path="/clients/:id">{(p) => <ClientDetail key={p.id} id={p.id} />}</Route>
          <Route path="/projects/:id">{(p) => <ProjectDetail key={p.id} id={p.id} />}</Route>
          <Route path="/quotes" component={Quotes} />
          <Route path="/quotes/:id">{(p) => <QuoteDetail key={p.id} id={p.id} />}</Route>
          <Route path="/payments" component={Payments} />
          <Route path="/reports" component={Reports} />
          <Route path="/website" component={Website} />
          <Route path="/content" component={Content} />
          <Route path="/inbox">{() => <Inbox />}</Route>
          <Route path="/inbox/:id">{(p) => <Inbox id={p.id} />}</Route>
          <Route>{() => <Placeholder title="nav.today" empty="k.empty" body="k.empty" settings={false} />}</Route>
        </Switch>
      </Suspense>
    </Shell>
  );
}

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <QueryClientProvider client={queryClient}>
      <PrefsProvider>
        <I18nProvider>
          <ToastProvider>
            <App />
          </ToastProvider>
        </I18nProvider>
      </PrefsProvider>
    </QueryClientProvider>
  </StrictMode>,
);
