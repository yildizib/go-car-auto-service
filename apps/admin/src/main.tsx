import { createI18n } from '@ge/i18n';
import { readLocaleCookie } from '@ge/ui';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { RouterProvider } from '@tanstack/react-router';
import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { I18nextProvider } from 'react-i18next';
import { createAppRouter } from './app/router.js';
import { AuthProvider } from './auth/auth-provider.js';
import './app/app.css';

const locale = readLocaleCookie();
document.documentElement.lang = locale;
const i18n = createI18n(locale);
const queryClient = new QueryClient();
const router = createAppRouter();

const root = document.getElementById('root');
if (!root) throw new Error('#root element missing');

createRoot(root).render(
  <StrictMode>
    <I18nextProvider i18n={i18n}>
      <QueryClientProvider client={queryClient}>
        <AuthProvider>
          <RouterProvider router={router} />
        </AuthProvider>
      </QueryClientProvider>
    </I18nextProvider>
  </StrictMode>,
);
