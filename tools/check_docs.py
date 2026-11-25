#!/usr/bin/env python3
"""Check tracked Markdown links, selected planning invariants and Mermaid syntax.

Run from any directory; paths are resolved relative to the repository root. Mermaid
syntax is parsed by the locked Mermaid JavaScript package.
"""
import argparse
import json
from pathlib import Path
import re
import subprocess
import sys
from urllib.parse import unquote, urlsplit

ROOT = Path(__file__).resolve().parents[1]
FENCE = re.compile(r'^ {0,3}(`{3,}|~{3,})(.*)$')
REFERENCE = re.compile(r'^\s*\[[^]]+\]:\s*(<[^>]+>|\S+)')
HEADING = re.compile(r'^\s{0,3}#{1,6}\s+(.+?)\s*#*\s*$')


def inline_destinations(line):
    """Extract inline Markdown destinations, respecting balanced and escaped parentheses."""
    position = 0
    while True:
        match = re.search(r'!?\[[^\]\n]*\]\(\s*', line[position:])
        if not match:
            return
        i = position + match.end()
        if i < len(line) and line[i] == '<':
            end = line.find('>', i + 1)
            if end < 0:
                return
            yield line[i + 1:end]
            position = end + 1
            continue
        value = []
        depth = 0
        while i < len(line):
            char = line[i]
            if char == '\\' and i + 1 < len(line):
                value.append(line[i + 1])
                i += 2
                continue
            if char == '(':
                depth += 1
            elif char == ')':
                if depth == 0:
                    break
                depth -= 1
            elif char.isspace() and depth == 0:
                break
            value.append(char)
            i += 1
        if value:
            yield ''.join(value)
        position = max(i + 1, position + match.end())


def inside_root(root, file):
    try:
        file.resolve().relative_to(root.resolve())
        return True
    except ValueError:
        return False


def markdown_content(text):
    """Return prose with fenced code removed and Mermaid blocks with line numbers."""
    prose, diagrams = [], []
    marker = None
    mermaid = False
    block = []
    start = 0
    for line_no, line in enumerate(text.splitlines(), 1):
        match = FENCE.match(line)
        if marker is None and match:
            marker = match.group(1)
            mermaid = match.group(2).strip().split(maxsplit=1)[:1] == ['mermaid']
            start = line_no
            block = []
            prose.append('')
        elif marker and match and match.group(1)[0] == marker[0] and len(match.group(1)) >= len(marker) and not match.group(2).strip():
            if mermaid:
                diagrams.append((start, '\n'.join(block)))
            marker = None
            prose.append('')
        elif marker:
            block.append(line)
            prose.append('')
        else:
            prose.append(line)
    if marker:
        raise ValueError(f'unclosed fenced code block at line {start}')
    return '\n'.join(prose), diagrams


def heading_anchors(prose):
    counts = {}
    anchors = set()
    for line in prose.splitlines():
        match = HEADING.match(line)
        if not match:
            continue
        title = re.sub(r'\[([^]]+)\]\([^)]+\)', r'\1', match.group(1)).replace('`', '').lower()
        slug = ''.join(c for c in title if c.isalnum() or c in ' _-').replace(' ', '-')
        count = counts.get(slug, 0)
        counts[slug] = count + 1
        anchors.add(slug if count == 0 else f'{slug}-{count}')
    return anchors


def check_links(root, files):
    errors = []
    contents = {}
    for file in files:
        if not inside_root(root, file):
            errors.append(f'{file.relative_to(root)}: Markdown source leaves repository')
            continue
        try:
            contents[file] = markdown_content(file.read_text(encoding='utf-8'))[0]
        except ValueError as exc:
            errors.append(f'{file.relative_to(root)}: {exc}')
    for file, prose in contents.items():
        prose = re.sub(r'<!--.*?-->', '', prose, flags=re.DOTALL)
        for number, line in enumerate(prose.splitlines(), 1):
            line = re.sub(r'`+[^`]*`+', '', line)
            links = list(inline_destinations(line))
            ref = REFERENCE.match(line)
            if ref:
                links.append(ref.group(1))
            for raw in links:
                target = raw.strip('<>')
                parsed = urlsplit(target)
                if parsed.scheme or parsed.netloc or target.startswith('//'):
                    continue
                path = unquote(parsed.path)
                resolved = (root / path.lstrip('/') if path.startswith('/') else file.parent / path).resolve() if path else file.resolve()
                try:
                    resolved.relative_to(root.resolve())
                except ValueError:
                    errors.append(f'{file.relative_to(root)}:{number}: link leaves repository: {target}')
                    continue
                if not resolved.exists():
                    errors.append(f'{file.relative_to(root)}:{number}: missing target: {target}')
                elif parsed.fragment and resolved.is_file() and resolved.suffix.lower() == '.md':
                    try:
                        target_prose = contents.get(resolved)
                        if target_prose is None:
                            target_prose = markdown_content(resolved.read_text(encoding='utf-8'))[0]
                        if unquote(parsed.fragment) not in heading_anchors(target_prose):
                            errors.append(f'{file.relative_to(root)}:{number}: missing anchor: {target}')
                    except ValueError as exc:
                        errors.append(f'{file.relative_to(root)}:{number}: {exc}')
    return errors


def check_consistency(root):
    """Bounded checks only: linked normative docs, flow inventory, audit vocabulary."""
    docs = root / 'docs'
    errors = []
    names = ['PLAN.md', 'FLOWS.md', 'ERD.md', 'WORKFLOW.md', 'TASKS.md']
    texts = {}
    for name in names:
        file = docs / name
        if not inside_root(root, file):
            errors.append(f'normative document leaves repository: docs/{name}')
        elif not file.is_file():
            errors.append(f'missing normative document: docs/{name}')
        else:
            texts[name] = file.read_text(encoding='utf-8')
    if len(texts) != len(names):
        return errors
    for name in ['FLOWS.md', 'ERD.md', 'WORKFLOW.md', 'TASKS.md']:
        if f']({name})' not in texts['PLAN.md']:
            errors.append(f'docs/PLAN.md: missing normative link to {name}')
    for name in ['PLAN.md', 'FLOWS.md', 'ERD.md']:
        if 'AUDIT_EVENT' not in texts[name]:
            errors.append(f'docs/{name}: missing canonical AUDIT_EVENT reference')
    headings = re.findall(r'^##\s+(F\d+)\.', texts['FLOWS.md'], re.MULTILINE)
    if len(headings) != len(set(headings)):
        errors.append('docs/FLOWS.md: duplicate flow identifiers')
    flow_ids = set(headings)
    for identifier in sorted(set(re.findall(r'\bF\d+\b', texts['TASKS.md'])) - flow_ids):
        errors.append(f'docs/TASKS.md: unknown flow reference {identifier}')
    return errors


def parse_mermaid(root, files):
    """Parse every Mermaid fence with the locked in-process Mermaid JS engine."""
    diagrams = []
    errors = []
    for file in files:
        if not inside_root(root, file):
            errors.append(f'{file.relative_to(root)}: Markdown source leaves repository')
            continue
        try:
            for line, diagram in markdown_content(file.read_text(encoding='utf-8'))[1]:
                diagrams.append({'path': str(file.relative_to(root)), 'line': line, 'text': diagram})
        except ValueError:
            continue  # already reported by check_links
    if errors:
        return errors
    parser = ROOT / 'tools/docs-package/parse.mjs'
    try:
        result = subprocess.run(['node', str(parser)], input=json.dumps(diagrams), capture_output=True, text=True, check=False, timeout=120)
    except (OSError, subprocess.TimeoutExpired) as exc:
        return [f'Mermaid parser could not run: {exc}']
    if result.returncode:
        return [f'Mermaid parser failed:\n{result.stdout}{result.stderr}']
    if result.stdout.strip() != f'Mermaid parsed {len(diagrams)} diagrams.':
        return [f'Mermaid parser returned an unexpected result: {result.stdout}']
    print(result.stdout.strip())
    return []


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.parse_args()
    try:
        raw = subprocess.check_output(['git', 'ls-files', '-z', '--cached', '--others', '--exclude-standard', '--', '*.md'], cwd=ROOT)
        files = sorted({ROOT / path.decode() for path in raw.split(b'\0') if path})
        errors = check_links(ROOT, files) + check_consistency(ROOT) + parse_mermaid(ROOT, files)
    except (OSError, subprocess.CalledProcessError) as exc:
        print(f'Documentation check failed: {exc}', file=sys.stderr)
        return 1
    if errors:
        print('\n'.join(errors), file=sys.stderr)
        return 1
    print(f'Documentation checks passed: {len(files)} Markdown files.')
    return 0


if __name__ == '__main__':
    sys.exit(main())
