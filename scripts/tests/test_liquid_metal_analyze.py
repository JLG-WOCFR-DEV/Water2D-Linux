"""Synthetic budget checks, independent of native trace layout and product implementation."""
import importlib.util
import pathlib
import tempfile
import unittest

spec = importlib.util.spec_from_file_location('metal', pathlib.Path(__file__).parents[1] / 'liquid-metal-analyze.py')
metal = importlib.util.module_from_spec(spec)
spec.loader.exec_module(metal)


class BudgetTests(unittest.TestCase):
    def test_overlap_is_charged_once_and_idle_closes_budget(self):
        result = metal.partition([(1, 7, 'solve'), (4, 9, 'render')], 0, 10)
        self.assertEqual(dict(result), {(): 2, ('solve',): 3, ('render', 'solve'): 3, ('render',): 2})

    def test_nested_and_duplicate_intervals_do_not_add_cost(self):
        result = metal.partition([(1, 9, 'solve'), (2, 5, 'solve'), (1, 9, 'solve'), (3, 6, 'other')], 0, 10)
        self.assertEqual(result[('solve',)], 5)
        self.assertEqual(result[('other', 'solve')], 3)
        self.assertEqual(result[()], 2)

    def test_window_clips_both_edges(self):
        result = metal.partition([(-4, 4, 'a'), (4, 20, 'b'), (-8, -2, 'outside')], 0, 10)
        self.assertEqual({k: v for k, v in result.items() if v}, {('a',): 4, ('b',): 6})

    def test_union(self):
        self.assertEqual(metal.union_ns([(0, 10), (2, 3), (7, 15), (18, 20)]), 17)

    def test_xctrace_refs_preserve_ids_and_formatted_process(self):
        xml = '''<trace-query-result><node><schema><col><mnemonic>process</mnemonic></col>
          <col><mnemonic>encoder-id</mnemonic></col></schema>
          <row><process id="1" fmt="GPU (42)"><pid>42</pid></process><id id="2">9007199254740993</id></row>
          <row><process ref="1"/><id ref="2"/></row></node></trace-query-result>'''
        with tempfile.TemporaryDirectory() as directory:
            file = pathlib.Path(directory) / 'trace.xml'
            file.write_text(xml)
            rows = metal.read_table(file)
        self.assertEqual(metal.pid(rows[1]), 42)
        self.assertEqual(metal.value(rows[1], 'encoder-id'), '9007199254740993')


if __name__ == '__main__':
    unittest.main()
