import { JSDOM } from 'jsdom';

const dom = new JSDOM('<!doctype html><html><body></body></html>');
globalThis.window = dom.window;
globalThis.document = dom.window.document;
const { default: mermaid } = await import('mermaid');

let input = '';
for await (const chunk of process.stdin) input += chunk;
const diagrams = JSON.parse(input);
const failures = [];
for (const diagram of diagrams) {
  try {
    const result = await mermaid.parse(diagram.text);
    if (!result || !result.diagramType) throw new Error('No diagram was parsed');
  } catch (error) {
    failures.push(`${diagram.path}:${diagram.line}: ${error.message}`);
  }
}
if (failures.length) {
  console.error(failures.join('\n'));
  process.exitCode = 1;
} else {
  console.log(`Mermaid parsed ${diagrams.length} diagrams.`);
}
