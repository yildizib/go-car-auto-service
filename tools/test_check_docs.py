#!/usr/bin/env python3
"""Fixture tests, including invalid Mermaid via the real configured parser."""
from pathlib import Path
import tempfile
import sys
import unittest

sys.dont_write_bytecode = True

from check_docs import check_consistency, check_links, heading_anchors, markdown_content, parse_mermaid

ROOT = Path(__file__).resolve().parents[1]


class DocumentationTests(unittest.TestCase):
    def setUp(self):
        self.temp = tempfile.TemporaryDirectory(prefix='.docs-test-', dir=ROOT)
        self.addCleanup(self.temp.cleanup)
        self.root = Path(self.temp.name)

    def test_links_anchors_fences_and_inline_code(self):
        first = self.root / 'first.md'
        second = self.root / 'second.md'
        second.write_text('# Hello `world`\n# Hello `world`\n')
        first.write_text('[good](second.md#hello-world)\n[repeat](second.md#hello-world-1)\n`[ignored](missing.md)`\n```\n[ignored](missing.md)\n```\n')
        self.assertEqual(check_links(self.root, [first, second]), [])
        (self.root / 'a(b).md').write_text('# Title\n')
        first.write_text('[nested](a(b).md#title)\n[escaped](a\\(b\\).md#title)\n')
        self.assertEqual(check_links(self.root, [first, second]), [])
        first.write_text('[bad](missing.md)\n[bad anchor](second.md#absent)\n')
        errors = check_links(self.root, [first, second])
        self.assertEqual(len(errors), 2)
        self.assertTrue(any('missing target' in error for error in errors))
        self.assertTrue(any('missing anchor' in error for error in errors))
        self.assertIn('hello-world-1', heading_anchors(second.read_text()))

    def test_markdown_symlink_cannot_leave_fixture_root(self):
        with tempfile.TemporaryDirectory(prefix='.docs-target-', dir=ROOT) as outside:
            target = Path(outside) / 'external.md'
            target.write_text('# Not part of the fixture repository')
            link = self.root / 'unsafe.md'
            link.symlink_to(target)
            self.assertTrue(any('source leaves repository' in error for error in check_links(self.root, [link])))
            self.assertTrue(any('source leaves repository' in error for error in parse_mermaid(self.root, [link])))
            (self.root / 'docs').mkdir()
            (self.root / 'docs/PLAN.md').symlink_to(target)
            self.assertTrue(any('normative document leaves repository' in error for error in check_consistency(self.root)))

    def test_unclosed_fence_fails(self):
        with self.assertRaises(ValueError):
            markdown_content('```mermaid\nflowchart LR\n')

    def test_scoped_cross_document_consistency(self):
        docs = self.root / 'docs'
        docs.mkdir()
        (docs / 'PLAN.md').write_text('AUDIT_EVENT [flows](FLOWS.md) [erd](ERD.md) [workflow](WORKFLOW.md) [tasks](TASKS.md)')
        (docs / 'FLOWS.md').write_text('AUDIT_EVENT\n## F1. Sign in\n')
        (docs / 'ERD.md').write_text('AUDIT_EVENT')
        (docs / 'WORKFLOW.md').write_text('workflow')
        (docs / 'TASKS.md').write_text('Flows: F1')
        self.assertEqual(check_consistency(self.root), [])
        (docs / 'TASKS.md').write_text('Flows: F9')
        self.assertTrue(any('F9' in error for error in check_consistency(self.root)))
        (docs / 'ERD.md').write_text('different stream')
        self.assertTrue(any('AUDIT_EVENT' in error for error in check_consistency(self.root)))

    def test_real_mermaid_parser_accepts_valid_and_rejects_invalid(self):
        fixture = self.root / 'diagram.md'
        fixture.write_text('```mermaid\nflowchart LR\n  A --> B\n```\n')
        self.assertEqual(parse_mermaid(self.root, [fixture]), [])
        fixture.write_text('```mermaid\nflowchart LR\n  A -->\n```\n')
        self.assertTrue(parse_mermaid(self.root, [fixture]))
        fixture.write_text('```mermaid\nerDiagram\n  CAR ||--o{ VISIT : has\n```\n')
        self.assertEqual(parse_mermaid(self.root, [fixture]), [])
        fixture.write_text('```mermaid\nerDiagram\n  CAR ||-- invalid\n```\n')
        self.assertTrue(parse_mermaid(self.root, [fixture]))


if __name__ == '__main__':
    unittest.main()
