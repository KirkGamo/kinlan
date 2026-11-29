"""Guided setup for a double-clicked KinLAN-Agent.exe, with fakes: nothing is installed."""

import pytest

from kinlan_agent import __version__, config, homenet, installer, logs, main, pairing
from tests.test_installer import FakeScheduler


@pytest.fixture(autouse=True)
def home(tmp_path, monkeypatch):
    monkeypatch.setenv("KINLAN_HOME", str(tmp_path))
    monkeypatch.setattr(logs, "setup_file_logging", lambda *a, **k: None)
    return tmp_path


@pytest.fixture
def frozen(monkeypatch):
    monkeypatch.setattr(installer, "frozen", lambda: True)


class Prompts:
    def __init__(self):
        self.asked = []

    def __call__(self, prompt):
        self.asked.append(prompt)
        return ""


def paired():
    config.save(config.AgentConfig(agent_id="a", site_id="s", site_name="Home",
                                   home_gateway_mac="64:f8:8a:00:00:01",
                                   home_network="192.168.1.0/24"))


def test_setup_survives_an_unexpected_error_and_keeps_the_window_open(
    frozen, monkeypatch, capsys, caplog, home
):
    def broken():
        raise RuntimeError("The disk is full.\nTraceback details")

    monkeypatch.setattr(config, "load", broken)
    ask = Prompts()
    assert main._setup(ask) == 1
    out = capsys.readouterr().out
    assert (
        f"Something went wrong: The disk is full. Nothing else was changed. The details are in "
        f"{home / 'logs'}. Run KinLAN-Agent.exe again, or send that file to whoever set up "
        "KinLAN." in out
    )
    assert "Traceback" not in out
    assert ask.asked == ["Press Enter to close this window."]
    assert "setup failed" in caplog.text and "The disk is full" in caplog.text


def test_setup_pairs_installs_and_ends_with_the_done_message(frozen, monkeypatch, capsys):
    def fake_pair(api_url, code):
        pairing.last_site = "Home"
        return 0

    monkeypatch.setattr(pairing, "pair", fake_pair)
    monkeypatch.setattr(installer, "task_state", lambda *a: None)
    monkeypatch.setattr(installer, "install", lambda *a, **k: 0)
    ask = Prompts()
    assert main._setup(ask) == 0
    out = capsys.readouterr().out.strip().splitlines()
    assert out[-1] == pairing.done_message("Home")
    assert ask.asked == ["Press Enter to close this window."]


def test_a_newer_exe_updates_the_installed_agent(frozen, monkeypatch, capsys):
    paired()
    monkeypatch.setattr(homenet, "confirm", lambda *a, **k: True)
    monkeypatch.setattr(main, "_offer_another_site", lambda ask: 0)
    monkeypatch.setattr(installer, "task_state", lambda *a: "Running")
    monkeypatch.setattr(installer, "needs_update", lambda *a, **k: True)
    monkeypatch.setattr(installer, "installed_version", lambda *a: "1.2.2")
    installs = []
    monkeypatch.setattr(installer, "install", lambda say=print, **k: installs.append(1) or 0)
    statuses = []
    monkeypatch.setattr(pairing, "status", lambda *a: statuses.append(1) or 0)
    assert main._setup(Prompts()) == 0
    out = capsys.readouterr().out
    assert installs == [1] and statuses == [1]
    if __version__ != "1.2.2":
        assert f"Updated the KinLAN Agent from 1.2.2 to {__version__}. It's running now." in out


def test_an_update_from_an_unknown_version_says_only_the_new_one(frozen, monkeypatch, capsys):
    paired()
    monkeypatch.setattr(homenet, "confirm", lambda *a, **k: True)
    monkeypatch.setattr(main, "_offer_another_site", lambda ask: 0)
    monkeypatch.setattr(installer, "task_state", lambda *a: "Running")
    monkeypatch.setattr(installer, "needs_update", lambda *a, **k: True)
    monkeypatch.setattr(installer, "install", lambda say=print, **k: 0)
    monkeypatch.setattr(pairing, "status", lambda *a: 0)
    assert main._setup(Prompts()) == 0
    out = capsys.readouterr().out
    assert f"Updated the KinLAN Agent to {__version__}. It's running now." in out


def test_the_same_exe_installs_nothing(frozen, monkeypatch, capsys):
    paired()
    monkeypatch.setattr(homenet, "confirm", lambda *a, **k: True)
    monkeypatch.setattr(main, "_offer_another_site", lambda ask: 0)
    monkeypatch.setattr(installer, "task_state", lambda *a: "Running")
    monkeypatch.setattr(installer, "needs_update", lambda *a, **k: False)
    monkeypatch.setattr(installer, "install", lambda *a, **k: pytest.fail("installed again"))
    monkeypatch.setattr(pairing, "status", lambda *a: 0)
    assert main._setup(Prompts()) == 0
    assert "Updated" not in capsys.readouterr().out


def test_needs_update_compares_the_running_exe_with_the_installed_copy(tmp_path):
    installed = tmp_path / installer.EXE_NAME
    download = tmp_path / "Downloads" / installer.EXE_NAME
    download.parent.mkdir()
    download.write_bytes(b"agent 1.3.0")
    assert installer.needs_update(tmp_path, download)  # nothing installed yet
    installed.write_bytes(b"agent 1.2.2")
    assert installer.needs_update(tmp_path, download)
    installed.write_bytes(b"agent 1.3.0")
    assert not installer.needs_update(tmp_path, download)
    assert not installer.needs_update(tmp_path, installed)  # the installed copy itself


def test_needs_update_is_false_outside_the_exe(tmp_path):
    assert not installer.needs_update(tmp_path)


def test_install_records_the_version_it_installed(home):
    paired()
    assert installer.installed_version(home) is None
    assert installer.install(lambda _: None, FakeScheduler(), is_admin=lambda: True, home=home) == 0
    assert installer.installed_version(home) == __version__


def test_hints_show_the_real_command_in_the_exe(frozen, home):
    assert installer.command("uninstall") == (
        f'& "{home / installer.EXE_NAME}" uninstall (open PowerShell as administrator)'
    )


def test_hints_show_the_package_command_from_source():
    assert installer.command("pair") == "kinlan-agent pair"


def test_status_shows_the_version(monkeypatch):
    paired()
    said = []
    monkeypatch.setattr(installer, "task_state", lambda *a: "Running")
    pairing.status(say=said.append)
    assert said[0] == f"Version:      {__version__}"


def test_the_exe_hint_is_used_when_not_paired(frozen, home):
    said = []
    assert pairing.status(say=said.append) == 1
    assert said == [f'Not paired. Run: & "{home / installer.EXE_NAME}" pair (open PowerShell '
                    "as administrator)"]


def test_needs_update_sees_a_same_size_exe_replaced_within_one_second(tmp_path):
    import os

    installed = tmp_path / installer.EXE_NAME
    download = tmp_path / "Downloads" / installer.EXE_NAME
    download.parent.mkdir()
    download.write_bytes(b"agent 1.3.1")
    installed.write_bytes(b"agent 1.3.0")
    os.utime(installed, (1_000_000, 1_000_000))
    assert installer.needs_update(tmp_path, download)
    installed.write_bytes(b"agent 1.3.1")
    os.utime(installed, (1_000_000, 1_000_000))  # same size and time as before
    assert not installer.needs_update(tmp_path, download)
