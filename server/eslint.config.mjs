import js from '@eslint/js';
import tseslint from 'typescript-eslint';
export default tseslint.config(js.configs.recommended, ...tseslint.configs.recommended, { ignores: ['dist/**', 'coverage/**'] }, { files: ['test/historical-data-source.cjs'], languageOptions: { globals: { require: 'readonly', process: 'readonly', __dirname: 'readonly', module: 'readonly' } }, rules: { '@typescript-eslint/no-require-imports': 'off' } });
