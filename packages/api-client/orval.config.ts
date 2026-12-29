import { defineConfig } from 'orval';

export default defineConfig({
  api: {
    input: { target: './openapi.json' },
    output: {
      mode: 'split',
      target: './src/generated/api.ts',
      schemas: './src/generated/model',
      client: 'react-query',
      httpClient: 'fetch',
      baseUrl: '',
      clean: true,
      override: {
        mutator: { path: './src/fetcher.ts', name: 'geFetch' },
        fetch: { includeHttpResponseReturnType: false },
      },
    },
  },
});
