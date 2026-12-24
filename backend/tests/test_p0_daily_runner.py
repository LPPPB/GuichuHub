import importlib.util
from pathlib import Path

import pytest

spec = importlib.util.spec_from_file_location('p0_host', Path(__file__).resolve().parents[2] / 'ops/p0_daily/run.py')
runner = importlib.util.module_from_spec(spec)
spec.loader.exec_module(runner)


def test_idempotent_and_separate_preview(tmp_path):
    day = '2026-12-23'
    def bundle(offset):
        return {'markdown': '演练', 'report': dict(date=day, preview=offset == 0, alerts=[])}
    assert runner.publish(tmp_path, day, 0, generate_report=bundle)
    assert runner.publish(tmp_path, day, 1, generate_report=bundle)
    assert not runner.publish(tmp_path, day, 2, generate_report=lambda _: pytest.fail('overwritten'))
    assert (tmp_path/day/'report.md').read_text(encoding='utf-8') == '演练'
    assert (tmp_path/('preview-'+day)/'report.json').is_file()
    with pytest.raises(ValueError):
        runner.publish(tmp_path, '2026-12-24', 1, generate_report=bundle)
    assert not (tmp_path/'2026-12-24').exists()


def test_no_partial_artifacts_on_failure(tmp_path):
    with pytest.raises(TypeError):
        runner.publish(tmp_path, '2026-12-23', 1, generate_report=lambda _: {
            'markdown': 'text', 'report': dict(date='2026-12-23', preview=False, bad=object())})
    assert not list(tmp_path.iterdir())
