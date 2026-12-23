"""Compile the two public package measurements from a local run, excluding machine paths."""
import json
import sys
from datetime import datetime, timezone
from pathlib import Path
from xml.etree import ElementTree
from importlib.metadata import version
from platform import python_version

file_report = json.loads(Path(sys.argv[1]).read_text())
report = ElementTree.parse(sys.argv[2]).getroot().find("testsuite")
cases = []
for case in report.findall('testcase'):
    cases.append({
        'name': case.get('name'),
        'passed': all(case.find(k) is None for k in ('failure', 'error', 'skipped')),
    })
print(json.dumps({
    'save': file_report,
    'retry': {
        'package': 'backoff',
        'version': version('backoff'),
        'python': python_version(),
        'pytest': version('pytest'),
        'pytestAsyncio': version('pytest-asyncio'),
        'recorded': datetime.fromisoformat(report.get('timestamp')).astimezone(timezone.utc).isoformat(),
        'cases': cases,
    },
}, indent=2))
