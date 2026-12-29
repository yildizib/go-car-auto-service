import js from '@eslint/js';
import tseslint from 'typescript-eslint';
import reactHooks from 'eslint-plugin-react-hooks';
import globals from 'globals';

/** @param {{ react?: boolean, tsconfigRootDir: string }} opts */
export function config({ react = false, tsconfigRootDir }) {
  return tseslint.config(
    { ignores: ['dist/**', 'coverage/**', 'src/generated/**', 'dev-dist/**', '*.config.*'] },
    js.configs.recommended,
    ...tseslint.configs.recommendedTypeChecked,
    {
      languageOptions: {
        globals: react ? globals.browser : globals.node,
        parserOptions: { projectService: true, tsconfigRootDir },
      },
    },
    ...(react ? [reactHooks.configs['recommended-latest'] ?? reactHooks.configs.recommended] : []),
  );
}
