import runpy
import unittest
from pathlib import Path

class ScopeTests(unittest.TestCase):
    def test_scope(self):
        classify = runpy.run_path(str(Path(__file__).parents[2] / 'scripts' / 'validation' / 'ci-scope.py'))['classify']
        for paths in [['NEW/booking-app/src/styles.css'], ['NEW/admin-app/app/globals.css'], ['NEW/docs-apps/src/app/global.css']]:
            self.assertEqual(classify(paths), (False, False))
        for paths in [[], ['NEW/database/migrations/0033.sql'], ['NEW/worker/src/auth.ts'], ['NEW/booking-app/src/components/Button.tsx'], ['package.json'], ['NEW/booking-app/src/styles.css', 'seed.sql'], ['.github/workflows/ci.yml']]:
            self.assertEqual(classify(paths), (True, True))

if __name__ == '__main__':
    unittest.main()
