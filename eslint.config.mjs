import firebaseRulesPlugin from '@firebase/eslint-plugin-security-rules';

export default [
  {
    ignores: ['dist/**/*', 'dev-dist/**/*', '.netlify/**/*', '.playwright-cli/**/*', 'node_modules/**/*', 'DRAFT_firestore.rules'],
  },
  firebaseRulesPlugin.configs['flat/recommended'],
];
