"""Shared test setup."""

import subprocess

import pytest

from kinlan_agent import installer


@pytest.fixture(autouse=True)
def no_real_icacls(monkeypatch):
    """Never change real folder permissions from a test (an elevated run would lock the test's
    temporary folder). Tests that check the call read ``.calls``."""

    class FakeIcacls:
        def __init__(self):
            self.calls = []
            self.returncode = 0

        def __call__(self, args):
            self.calls.append(args)
            return subprocess.CompletedProcess(args, self.returncode, "", "")

    fake = FakeIcacls()
    monkeypatch.setattr(installer, "_icacls", fake)
    return fake
