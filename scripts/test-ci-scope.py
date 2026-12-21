import runpy
import unittest
from pathlib import Path

class ScopeTests(unittest.TestCase):
    def test_scope(self):
        classify = runpy.run_path(str(Path(__file__).with_name('ci-scope.py')))['classify']
        for paths in [['src/styles.css'], ['admin-app/app/globals.css'], ['docs-app/app/global.css']]:
            self.assertEqual(classify(paths), (False, False))
        for paths in [[], ['migrations/0033.sql'], ['worker/auth.ts'], ['src/components/Button.tsx'], ['package.json'], ['src/styles.css', 'seed.sql'], ['.github/workflows/ci.yml']]:
            self.assertEqual(classify(paths), (True, True))

if __name__ == '__main__':
    unittest.main()
