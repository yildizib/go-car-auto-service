import { createRouter } from '@tanstack/react-router';
import { indexRoute } from '../routes/index.js';
import { rootRoute } from '../routes/root.js';

const routeTree = rootRoute.addChildren([indexRoute]);

export const router = createRouter({ routeTree, basepath: '/admin' });

declare module '@tanstack/react-router' {
  interface Register {
    router: typeof router;
  }
}
