# Executed only inside the disposable Python container.
import io
import json
import os
import runpy
import sys
import unittest

payload = json.load(sys.stdin)
for name, data in payload['files']:
    os.makedirs(os.path.dirname(name) or '.', exist_ok=True)
    with open(name, 'x', encoding='utf8') as out:
        out.write(data)

sys.path[:0] = [os.getcwd(), os.path.abspath('src')]
module = type(sys)('crashlab_suite')
module.__dict__.update(runpy.run_path(payload['filename'], run_name=module.__name__))
suite = unittest.defaultTestLoader.loadTestsFromModule(module)

def report(test, status, detail=''):
    print('\nCRASHLAB_RESULT ' + json.dumps(dict(name=test.id(), status=status, detail=detail[-5000:])))

class Results(unittest.TextTestResult):
    def addSuccess(self, test):
        super().addSuccess(test)
        report(test, 'passed')

    def addError(self, test, err):
        super().addError(test, err)
        report(test, 'error', self.errors[-1][1])

    def addFailure(self, test, err):
        super().addFailure(test, err)
        report(test, 'failed', self.failures[-1][1])

    def addSkip(self, test, reason):
        super().addSkip(test, reason)
        report(test, 'skipped', reason)

result = unittest.TextTestRunner(resultclass=Results, stream=io.StringIO()).run(suite)
sys.exit(0 if result.wasSuccessful() else 1)
