import type { Violation } from '../types.js';

export function buildSarifReport(violations: Violation[]): string {
  const results = violations.map((v) => ({
    ruleId: 'importwall/boundary-violation',
    level: 'error',
    message: {
      text: `${v.ruleName}: forbidden import "${v.target}".${v.fixHint ? ` Fix hint: ${v.fixHint}` : ''}`,
    },
    locations: [
      {
        physicalLocation: {
          artifactLocation: { uri: v.sourceFile },
          region: { startLine: Math.max(1, v.line) },
        },
      },
    ],
  }));

  const sarif = {
    $schema: 'https://json.schemastore.org/sarif-2.1.0.json',
    version: '2.1.0',
    runs: [
      {
        tool: {
          driver: {
            name: 'importwall',
            version: '0.5.0',
            informationUri: 'https://github.com/moustafarhat/importwall',
            rules: [
              {
                id: 'importwall/boundary-violation',
                shortDescription: { text: 'Architecture boundary violation' },
              },
            ],
          },
        },
        results,
      },
    ],
  };

  return JSON.stringify(sarif, null, 2);
}
