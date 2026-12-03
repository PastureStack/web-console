import importlib.util
from pathlib import Path
import unittest

s = importlib.util.spec_from_file_location('coverage', Path(__file__).with_name('check-lb-upgrade-test-coverage.py'))
m = importlib.util.module_from_spec(s)
s.loader.exec_module(m)


class CoverageTest(unittest.TestCase):
    def setUp(self):
        self.lines = ['ok %d Chrome - %s' % (n, name) for n, name in enumerate(m.REQUIRED, 1)]

    def test_all_required_cases_are_necessary(self):
        self.assertEqual(m.verify('\n'.join(self.lines)), 11)
        for n in range(len(self.lines)):
            with self.assertRaises(ValueError):
                m.verify('\n'.join(self.lines[:n] + self.lines[n+1:]))

    def test_skipped_todo_and_failed_cases_do_not_count(self):
        for ending in [' # SKIP', ' # TODO']:
            bad = self.lines.copy()
            bad[0] += ending
            with self.assertRaises(ValueError):
                m.verify('\n'.join(bad))
        bad = self.lines.copy()
        bad[0] = bad[0].replace('ok ', 'not ok ', 1)
        with self.assertRaises(ValueError):
            m.verify('\n'.join(bad))

    def test_summary_or_a_test_name_in_a_diagnostic_is_not_execution(self):
        with self.assertRaises(ValueError):
            m.verify('All tests passed\n' + '\n'.join('# ' + name for name in m.REQUIRED))


if __name__ == '__main__':
    unittest.main()
