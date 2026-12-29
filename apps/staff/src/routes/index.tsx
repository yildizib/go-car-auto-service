import { createRoute } from '@tanstack/react-router';
import { rootRoute } from './root.js';

function Home() {
  return <section className="rounded-lg bg-surface p-4 shadow-card" aria-label="home" />;
}

export const indexRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: '/',
  component: Home,
});
