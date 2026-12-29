from agent import AGENT_ID_ENV, build_agent_params, main


def _toolset(params: dict) -> dict:
    (toolset,) = params["tools"]
    return toolset


def test_toolset_disables_web_tools() -> None:
    configs = {c["name"]: c for c in _toolset(build_agent_params())["configs"]}

    assert configs["web_fetch"]["enabled"] is False
    assert configs["web_search"]["enabled"] is False


def test_toolset_uses_auto_permission_policy() -> None:
    default_config = _toolset(build_agent_params())["default_config"]

    assert default_config == {"enabled": True, "permission_policy": {"type": "auto"}}


def test_main_skips_creation_when_agent_id_is_set(capsys) -> None:
    def fail_if_called():
        raise AssertionError("must not create a client when the agent already exists")

    exit_code = main(
        env={AGENT_ID_ENV: "agent_01EXISTING"}, client_factory=fail_if_called
    )

    assert exit_code == 0
    assert "agent_01EXISTING" in capsys.readouterr().out
