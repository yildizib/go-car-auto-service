import { createRoute } from '@tanstack/react-router';
import { authedRoute } from './authed.js';

function Home() {
  return <section className="rounded-lg bg-surface p-4 shadow-card" aria-label="home" />;
}

export const indexRoute = createRoute({
  getParentRoute: () => authedRoute,
  path: '/',
  component: Home,
});
